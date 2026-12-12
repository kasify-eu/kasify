package eu.kasify.services.invoicing

import eu.kasify.db.InvoicesRepository
import eu.kasify.db.IssuersRepository
import eu.kasify.model.InvoiceBook
import eu.kasify.routes.Errors
import eu.kasify.routes.exceptions.BadParamRequestException
import eu.kasify.routes.exceptions.NotFoundException
import java.io.ByteArrayOutputStream
import java.time.Clock
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import kotlin.uuid.Uuid

/** The export of an invoice book: a ZIP and its file name. */
class InvoiceBookExport(
    val fileName: String,
    val bytes: ByteArray,
)

/**
 * Exports the invoice book of an issuer over a period (INV-009): a ZIP with the book as PDF and
 * CSV and the stored PDF of every invoice issued in it. Owner-only, like the rest of invoicing.
 */
class InvoiceBookService(
    private val invoicesRepository: InvoicesRepository,
    private val issuersRepository: IssuersRepository,
    private val invoiceService: InvoiceService,
    private val renderer: InvoiceBookRenderer = InvoiceBookRenderer(),
    private val clock: Clock = Clock.systemUTC(),
) {
    suspend fun export(
        accountId: Uuid,
        issuerId: Uuid,
        from: LocalDate,
        to: LocalDate,
    ): InvoiceBookExport {
        if (to < from || ChronoUnit.DAYS.between(from, to) >= MAX_DAYS) {
            throw BadParamRequestException(Errors.ERROR_INVOICES_BOOK_INVALID_PERIOD, code = Errors.CODE_INVOICES_BOOK_INVALID_PERIOD)
        }
        val issuer =
            issuersRepository.get(issuerId)?.issuer?.takeIf { it.accountId == accountId }
                ?: throw NotFoundException(Errors.ERROR_ISSUERS_NOT_FOUND, code = Errors.CODE_ISSUERS_NOT_FOUND)
        val invoices = invoicesRepository.listForBook(issuer.id, from, to)
        val rectifiedIds = invoices.mapNotNull { it.rectifiesInvoiceId }.toSet()
        val inPeriod = invoices.associate { it.id to it.fullNumber }
        val rectifiedNumbers =
            inPeriod.filterKeys { it in rectifiedIds } +
                invoicesRepository.headers(rectifiedIds - inPeriod.keys).associate { it.id to it.fullNumber }
        val book = InvoiceBook(issuer, from, to, invoices, rectifiedNumbers)

        val name = "libro-facturas-emitidas-${issuer.taxId}-${periodSlug(from, to)}"
        val generatedAt = OffsetDateTime.now(clock.withZone(ZoneId.of(MADRID)))
        val out = ByteArrayOutputStream()
        ZipOutputStream(out).use { zip ->
            zip.add("$name.pdf", renderer.pdf(book, generatedAt))
            zip.add("$name.csv", renderer.csv(book))
            // The stored PDFs, checked against their checksum: a missing one fails the export.
            invoices.forEach { zip.add("facturas/${it.fullNumber}.pdf", invoiceService.pdf(it)) }
        }
        return InvoiceBookExport("facturas-${issuer.taxId}-${periodSlug(from, to)}.zip", out.toByteArray())
    }

    private fun ZipOutputStream.add(
        name: String,
        bytes: ByteArray,
    ) {
        putNextEntry(ZipEntry(name))
        write(bytes)
        closeEntry()
    }

    companion object {
        // A year at most (a leap year included): the book a gestoría asks for is a quarter or a year.
        const val MAX_DAYS = 366L
        private const val MADRID = "Europe/Madrid"

        /** "2026-T4", "2026" or "2026-10-01_2026-11-15". */
        fun periodSlug(
            from: LocalDate,
            to: LocalDate,
        ): String {
            val sameYear = from.year == to.year
            return when {
                sameYear && from.dayOfYear == 1 && to == from.withDayOfYear(from.lengthOfYear()) -> "${from.year}"
                sameYear && from.dayOfMonth == 1 && (from.monthValue - 1) % 3 == 0 && to == from.plusMonths(3).minusDays(1) ->
                    "${from.year}-T${(from.monthValue - 1) / 3 + 1}"
                else -> "${from}_$to"
            }
        }
    }
}
