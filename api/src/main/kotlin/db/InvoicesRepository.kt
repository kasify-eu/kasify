package eu.kasify.db

import eu.kasify.db.model.BookingsTable
import eu.kasify.db.model.InvoiceKind
import eu.kasify.db.model.InvoiceLinesTable
import eu.kasify.db.model.InvoiceSeriesTable
import eu.kasify.db.model.InvoicesTable
import eu.kasify.db.model.IssuersTable
import eu.kasify.db.model.PropertiesTable
import eu.kasify.model.BookingCharges
import eu.kasify.model.Invoice
import eu.kasify.model.InvoiceDraft
import eu.kasify.model.InvoiceLine
import eu.kasify.model.StoredDocument
import eu.kasify.model.formatInvoiceNumber
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greaterEq
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.core.innerJoin
import org.jetbrains.exposed.v1.core.lessEq
import org.jetbrains.exposed.v1.core.like
import org.jetbrains.exposed.v1.core.lowerCase
import org.jetbrains.exposed.v1.core.or
import org.jetbrains.exposed.v1.jdbc.batchInsert
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.insertIgnore
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import org.jetbrains.exposed.v1.json.extract
import java.time.LocalDate
import kotlin.uuid.Uuid

/** A PDF rendered for an invoice, before it's stored at [key]. */
class RenderedDocument(
    val key: String,
    val bytes: ByteArray,
    val sha256: String,
)

/** The booking's invoices changed between preparing an invoice and issuing it. */
class StaleInvoiceChainException : RuntimeException("The booking's invoices changed meanwhile")

/** Filters of `GET /v1/invoices`. */
data class InvoiceFilter(
    val accountId: Uuid,
    val issuerId: Uuid? = null,
    val propertyId: Uuid? = null,
    val from: LocalDate? = null,
    val to: LocalDate? = null,
    val kind: InvoiceKind? = null,
    // Matches the number or the recipient's name.
    val query: String? = null,
)

/**
 * Issued invoices (INV-004..007). Insert-only: there is no update nor delete (a trigger also
 * rejects them). The routes check the caller owns the invoice's property.
 */
open class InvoicesRepository(
    private val chargesRepository: BookingChargesRepository = BookingChargesRepository(),
) {
    /**
     * Numbers and inserts [draft] in one transaction (INV-005):
     * - locks the booking and checks its latest invoice is still [basedOn] (null: no invoice yet),
     *   else throws [StaleInvoiceChainException]: another request issued meanwhile;
     * - locks the issuer, which serializes its invoices of every kind, so the chain
     *   (`previous_invoice_id`) follows the order of issue, and its series row;
     * - renders the PDF with [renderPdf], inserts the invoice and its lines, moves the series on,
     *   locks the booking's charges (replaced first by [replaceCharges], when given);
     * - stores the PDF with [uploadPdf] last, so a failed upload rolls everything back and the
     *   number isn't used. The upload holds the issuer's lock: only that issuer's invoices wait.
     */
    open suspend fun issue(
        draft: InvoiceDraft,
        basedOn: Uuid?,
        replaceCharges: BookingCharges? = null,
        renderPdf: suspend (Invoice) -> RenderedDocument,
        uploadPdf: suspend (RenderedDocument) -> Unit,
    ): Invoice =
        dbQuery {
            BookingsTable
                .select(BookingsTable.id)
                .where { BookingsTable.id eq draft.bookingId }
                .forUpdate()
                .single()
            val latest =
                InvoicesTable
                    .select(InvoicesTable.id)
                    .where { InvoicesTable.bookingId eq draft.bookingId }
                    .orderBy(InvoicesTable.issuedAt to SortOrder.DESC)
                    .limit(1)
                    .singleOrNull()
                    ?.get(InvoicesTable.id)
            if (latest != basedOn) throw StaleInvoiceChainException()
            IssuersTable
                .select(IssuersTable.id)
                .where { IssuersTable.id eq draft.issuerId }
                .forUpdate()
                .single()
            val year = draft.issueDate.year
            InvoiceSeriesTable.insertIgnore {
                it[issuerId] = draft.issuerId
                it[kind] = draft.kind
                it[InvoiceSeriesTable.year] = year
                it[prefix] = draft.kind.prefix
                it[nextNumber] = 1
            }
            val series =
                InvoiceSeriesTable
                    .selectAll()
                    .where {
                        (InvoiceSeriesTable.issuerId eq draft.issuerId) and
                            (InvoiceSeriesTable.kind eq draft.kind) and
                            (InvoiceSeriesTable.year eq year)
                    }.forUpdate()
                    .single()
            val seriesId = series[InvoiceSeriesTable.id]
            val number = series[InvoiceSeriesTable.nextNumber]
            val fullNumber = formatInvoiceNumber(draft.kind, year, number)
            // The issuer's lock makes this the issuer's latest invoice (VERI*FACTU chain, later).
            val previousId =
                InvoicesTable
                    .select(InvoicesTable.id)
                    .where { InvoicesTable.issuerId eq draft.issuerId }
                    .orderBy(InvoicesTable.issuedAt to SortOrder.DESC)
                    .limit(1)
                    .singleOrNull()
                    ?.get(InvoicesTable.id)
            val invoiceId = Uuid.random()
            val pending =
                draft.toInvoice(invoiceId, seriesId, number, fullNumber, previousId, StoredDocument("", "", 0))
            val pdf = renderPdf(pending)
            val invoice = pending.copy(pdfKey = pdf.key, pdfSha256 = pdf.sha256, pdfSizeBytes = pdf.bytes.size)

            InvoicesTable.insert {
                it[id] = invoice.id
                it[issuerId] = invoice.issuerId
                it[bookingId] = invoice.bookingId
                it[propertyId] = invoice.propertyId
                it[InvoicesTable.seriesId] = invoice.seriesId
                it[InvoicesTable.number] = invoice.number
                it[InvoicesTable.fullNumber] = invoice.fullNumber
                it[kind] = invoice.kind
                it[type] = invoice.type
                it[rectifiesInvoiceId] = invoice.rectifiesInvoiceId
                it[rectificationReason] = invoice.rectificationReason
                it[rectificationNote] = invoice.rectificationNote
                it[issueDate] = invoice.issueDate
                it[operationDate] = invoice.operationDate
                it[issuedAt] = invoice.issuedAt
                it[issuedBy] = invoice.issuedBy
                it[currency] = invoice.currency
                it[baseCents] = invoice.baseCents
                it[taxCents] = invoice.taxCents
                it[totalCents] = invoice.totalCents
                it[issuerSnapshot] = invoice.issuer
                it[recipientSnapshot] = invoice.recipient
                it[bookingSnapshot] = invoice.booking
                it[notes] = invoice.notes
                it[exemptionNote] = invoice.exemptionNote
                it[pdfKey] = invoice.pdfKey
                it[pdfSha256] = invoice.pdfSha256
                it[pdfSizeBytes] = invoice.pdfSizeBytes
                it[previousInvoiceId] = invoice.previousInvoiceId
                it[createdAt] = invoice.issuedAt
            }
            InvoiceLinesTable.batchInsert(invoice.lines, shouldReturnGeneratedValues = false) { line ->
                this[InvoiceLinesTable.invoiceId] = invoice.id
                this[InvoiceLinesTable.position] = line.position
                this[InvoiceLinesTable.lineSource] = line.source
                this[InvoiceLinesTable.type] = line.type
                this[InvoiceLinesTable.description] = line.description
                this[InvoiceLinesTable.amountCents] = line.amountCents
                this[InvoiceLinesTable.quantity] = line.quantity
                this[InvoiceLinesTable.unitPriceCents] = line.unitPriceCents
                this[InvoiceLinesTable.priceIncludesTax] = line.priceIncludesTax
                this[InvoiceLinesTable.treatment] = line.treatment
                this[InvoiceLinesTable.exemptionReason] = line.exemptionReason
                this[InvoiceLinesTable.taxCategory] = line.taxCategory
                this[InvoiceLinesTable.taxRegime] = line.taxRegime
                this[InvoiceLinesTable.taxRate] = line.taxRate
                this[InvoiceLinesTable.baseCents] = line.baseCents
                this[InvoiceLinesTable.taxCents] = line.taxCents
            }
            InvoiceSeriesTable.update({ InvoiceSeriesTable.id eq seriesId }) {
                it[nextNumber] = number + 1
            }
            replaceCharges?.let { chargesRepository.replaceInTransaction(it.copy(lockedAt = invoice.issuedAt)) }
            check(chargesRepository.lockInTransaction(invoice.bookingId, invoice.issuedAt)) {
                "Booking ${invoice.bookingId} has no charges to lock"
            }
            uploadPdf(pdf)
            invoice
        }

    open suspend fun get(id: Uuid): Invoice? =
        dbQuery {
            InvoicesTable
                .selectAll()
                .where { InvoicesTable.id eq id }
                .singleOrNull()
                ?.let { row -> Invoice.from(row, linesOf(listOf(row[InvoicesTable.id]))[row[InvoicesTable.id]].orEmpty()) }
        }

    /** The booking's original invoice and its rectifying ones, oldest first, with their lines. */
    open suspend fun listForBooking(bookingId: Uuid): List<Invoice> =
        dbQuery {
            val rows =
                InvoicesTable
                    .selectAll()
                    .where { InvoicesTable.bookingId eq bookingId }
                    .orderBy(InvoicesTable.issuedAt to SortOrder.ASC)
                    .toList()
            val lines = linesOf(rows.map { it[InvoicesTable.id] })
            rows.map { Invoice.from(it, lines[it[InvoicesTable.id]].orEmpty()) }
        }

    /** Headers (no lines) of the invoices of several bookings: for booking payloads. */
    open suspend fun listHeadersForBookings(bookingIds: Collection<Uuid>): Map<Uuid, List<Invoice>> {
        if (bookingIds.isEmpty()) return emptyMap()
        return dbQuery {
            InvoicesTable
                .selectAll()
                .where { InvoicesTable.bookingId inList bookingIds }
                .orderBy(InvoicesTable.issuedAt to SortOrder.ASC)
                .map { Invoice.from(it) }
                .groupBy { it.bookingId }
        }
    }

    /** One page of the account's invoices, newest first, and the total count. */
    open suspend fun list(
        filter: InvoiceFilter,
        page: Int,
        size: Int,
    ): Pair<List<Invoice>, Int> =
        dbQuery {
            val condition =
                (PropertiesTable.accountId eq filter.accountId) and
                    (filter.issuerId?.let { InvoicesTable.issuerId eq it } ?: Op.TRUE) and
                    (filter.propertyId?.let { InvoicesTable.propertyId eq it } ?: Op.TRUE) and
                    (filter.from?.let { InvoicesTable.issueDate greaterEq it } ?: Op.TRUE) and
                    (filter.to?.let { InvoicesTable.issueDate lessEq it } ?: Op.TRUE) and
                    (filter.kind?.let { InvoicesTable.kind eq it } ?: Op.TRUE) and
                    (
                        filter.query?.trim()?.lowercase()?.takeIf { it.isNotEmpty() }?.let { q ->
                            val pattern = "%${escapeLike(q)}%"
                            (InvoicesTable.fullNumber.lowerCase() like pattern) or
                                (InvoicesTable.recipientSnapshot.extract<String>("name").lowerCase() like pattern)
                        } ?: Op.TRUE
                    )
            val query =
                InvoicesTable
                    .innerJoin(PropertiesTable, { InvoicesTable.propertyId }, { PropertiesTable.id })
                    .selectAll()
                    .where { condition }
            val total = query.count().toInt()
            val invoices =
                query
                    .orderBy(InvoicesTable.issuedAt to SortOrder.DESC)
                    .limit(size)
                    .offset((page * size).toLong())
                    .map { Invoice.from(it) }
            invoices to total
        }

    /**
     * Every invoice of [issuerId] issued from [from] to [to] (both included), with their lines, in
     * order of issue: the rows of the invoice book (INV-009).
     */
    open suspend fun listForBook(
        issuerId: Uuid,
        from: LocalDate,
        to: LocalDate,
    ): List<Invoice> =
        dbQuery {
            val rows =
                InvoicesTable
                    .selectAll()
                    .where {
                        (InvoicesTable.issuerId eq issuerId) and
                            (InvoicesTable.issueDate greaterEq from) and
                            (InvoicesTable.issueDate lessEq to)
                    }.orderBy(InvoicesTable.issuedAt to SortOrder.ASC)
                    .toList()
            val lines = linesOf(rows.map { it[InvoicesTable.id] })
            rows.map { Invoice.from(it, lines[it[InvoicesTable.id]].orEmpty()) }
        }

    /** Headers (no lines) of the invoices [ids]: the originals that rectifying invoices refer to. */
    open suspend fun headers(ids: Collection<Uuid>): List<Invoice> {
        if (ids.isEmpty()) return emptyList()
        return dbQuery {
            InvoicesTable
                .selectAll()
                .where { InvoicesTable.id inList ids }
                .map { Invoice.from(it) }
        }
    }

    private fun linesOf(invoiceIds: List<Uuid>): Map<Uuid, List<InvoiceLine>> {
        if (invoiceIds.isEmpty()) return emptyMap()
        return InvoiceLinesTable
            .selectAll()
            .where { InvoiceLinesTable.invoiceId inList invoiceIds }
            .orderBy(InvoiceLinesTable.position to SortOrder.ASC)
            .groupBy({ it[InvoiceLinesTable.invoiceId] }, { InvoiceLine.from(it) })
    }
}
