package eu.kasify.model

import eu.kasify.db.model.BookingLineType
import eu.kasify.db.model.InvoiceKind
import eu.kasify.db.model.InvoiceLineSource
import eu.kasify.db.model.InvoiceLinesTable
import eu.kasify.db.model.InvoiceType
import eu.kasify.db.model.InvoicesTable
import eu.kasify.db.model.IssuerType
import eu.kasify.db.model.IssuersTable
import eu.kasify.db.model.RectificationReason
import eu.kasify.db.model.TaxCategory
import eu.kasify.db.model.TaxExemptionReason
import eu.kasify.db.model.TaxRegime
import eu.kasify.db.model.TaxTreatment
import eu.kasify.model.api.InvoiceBookingSnapshot
import eu.kasify.model.api.InvoiceIssuerSnapshot
import eu.kasify.model.api.InvoiceRecipient
import org.jetbrains.exposed.v1.core.ResultRow
import java.math.BigDecimal
import java.time.LocalDate
import java.time.OffsetDateTime
import kotlin.uuid.Uuid

/** Who issues invoices (INV-001). */
data class Issuer(
    val id: Uuid,
    val accountId: Uuid,
    val type: IssuerType,
    val legalName: String,
    val taxId: String,
    val vatNumber: String?,
    val address: String,
    val postalCode: String,
    val city: String,
    val province: String?,
    // Set for Spanish addresses only (geo tables).
    val provinceId: Uuid?,
    val cityId: Uuid?,
    val countryId: Uuid,
    val taxRegime: TaxRegime,
    val email: String?,
    val phone: String?,
    val footerText: String?,
    val isDefault: Boolean,
    val archivedAt: OffsetDateTime?,
    val createdAt: OffsetDateTime,
    val updatedAt: OffsetDateTime,
) {
    val isArchived: Boolean get() = archivedAt != null

    companion object {
        fun from(row: ResultRow): Issuer =
            Issuer(
                id = row[IssuersTable.id],
                accountId = row[IssuersTable.accountId],
                type = row[IssuersTable.type],
                legalName = row[IssuersTable.legalName],
                taxId = row[IssuersTable.taxId],
                vatNumber = row[IssuersTable.vatNumber],
                address = row[IssuersTable.address],
                postalCode = row[IssuersTable.postalCode],
                city = row[IssuersTable.city],
                province = row[IssuersTable.province],
                provinceId = row[IssuersTable.provinceId],
                cityId = row[IssuersTable.cityId],
                countryId = row[IssuersTable.countryId],
                taxRegime = row[IssuersTable.taxRegime],
                email = row[IssuersTable.email],
                phone = row[IssuersTable.phone],
                footerText = row[IssuersTable.footerText],
                isDefault = row[IssuersTable.isDefault],
                archivedAt = row[IssuersTable.archivedAt],
                createdAt = row[IssuersTable.createdAt],
                updatedAt = row[IssuersTable.updatedAt],
            )
    }
}

/** An issuer with how many invoices it has issued (its NIF is locked when there are any). */
data class IssuerWithStats(
    val issuer: Issuer,
    val invoiceCount: Long,
)

/** An issued invoice (INV-004). */
data class Invoice(
    val id: Uuid,
    val issuerId: Uuid,
    val bookingId: Uuid,
    val propertyId: Uuid,
    val seriesId: Uuid,
    val number: Int,
    val fullNumber: String,
    val kind: InvoiceKind,
    val type: InvoiceType,
    val rectifiesInvoiceId: Uuid?,
    val rectificationReason: RectificationReason?,
    val rectificationNote: String?,
    val issueDate: LocalDate,
    val operationDate: LocalDate,
    val issuedAt: OffsetDateTime,
    val issuedBy: Uuid,
    val currency: String,
    val baseCents: Long,
    val taxCents: Long,
    val totalCents: Long,
    val issuer: InvoiceIssuerSnapshot,
    val recipient: InvoiceRecipient?,
    val booking: InvoiceBookingSnapshot,
    val notes: String?,
    val exemptionNote: String?,
    val pdfKey: String,
    val pdfSha256: String,
    val pdfSizeBytes: Int,
    val previousInvoiceId: Uuid?,
    val lines: List<InvoiceLine> = emptyList(),
) {
    companion object {
        fun from(
            row: ResultRow,
            lines: List<InvoiceLine> = emptyList(),
        ): Invoice =
            Invoice(
                id = row[InvoicesTable.id],
                issuerId = row[InvoicesTable.issuerId],
                bookingId = row[InvoicesTable.bookingId],
                propertyId = row[InvoicesTable.propertyId],
                seriesId = row[InvoicesTable.seriesId],
                number = row[InvoicesTable.number],
                fullNumber = row[InvoicesTable.fullNumber],
                kind = row[InvoicesTable.kind],
                type = row[InvoicesTable.type],
                rectifiesInvoiceId = row[InvoicesTable.rectifiesInvoiceId],
                rectificationReason = row[InvoicesTable.rectificationReason],
                rectificationNote = row[InvoicesTable.rectificationNote],
                issueDate = row[InvoicesTable.issueDate],
                operationDate = row[InvoicesTable.operationDate],
                issuedAt = row[InvoicesTable.issuedAt],
                issuedBy = row[InvoicesTable.issuedBy],
                currency = row[InvoicesTable.currency],
                baseCents = row[InvoicesTable.baseCents],
                taxCents = row[InvoicesTable.taxCents],
                totalCents = row[InvoicesTable.totalCents],
                issuer = row[InvoicesTable.issuerSnapshot],
                recipient = row[InvoicesTable.recipientSnapshot],
                booking = row[InvoicesTable.bookingSnapshot],
                notes = row[InvoicesTable.notes],
                exemptionNote = row[InvoicesTable.exemptionNote],
                pdfKey = row[InvoicesTable.pdfKey],
                pdfSha256 = row[InvoicesTable.pdfSha256],
                pdfSizeBytes = row[InvoicesTable.pdfSizeBytes],
                previousInvoiceId = row[InvoicesTable.previousInvoiceId],
                lines = lines,
            )
    }
}

/** An invoice line: a charge line copied when issuing, possibly negated by a rectifying invoice. */
data class InvoiceLine(
    val position: Int,
    val source: InvoiceLineSource,
    val type: BookingLineType,
    val description: String?,
    // The line total, tax included.
    val amountCents: Long,
    // As entered on the charge line: quantity × unitPriceCents is the amount (VAT included) or the
    // base (VAT on top). Negative unit price on the lines a rectifying invoice cancels.
    val quantity: Int,
    val unitPriceCents: Long,
    val priceIncludesTax: Boolean,
    val treatment: TaxTreatment,
    val exemptionReason: TaxExemptionReason?,
    val taxCategory: TaxCategory,
    val taxRegime: TaxRegime?,
    val taxRate: BigDecimal,
    val baseCents: Long,
    val taxCents: Long,
) {
    companion object {
        fun from(row: ResultRow): InvoiceLine =
            InvoiceLine(
                position = row[InvoiceLinesTable.position],
                source = row[InvoiceLinesTable.lineSource],
                type = row[InvoiceLinesTable.type],
                description = row[InvoiceLinesTable.description],
                amountCents = row[InvoiceLinesTable.amountCents],
                quantity = row[InvoiceLinesTable.quantity],
                unitPriceCents = row[InvoiceLinesTable.unitPriceCents],
                priceIncludesTax = row[InvoiceLinesTable.priceIncludesTax],
                treatment = row[InvoiceLinesTable.treatment],
                exemptionReason = row[InvoiceLinesTable.exemptionReason],
                taxCategory = row[InvoiceLinesTable.taxCategory],
                taxRegime = row[InvoiceLinesTable.taxRegime],
                taxRate = row[InvoiceLinesTable.taxRate],
                baseCents = row[InvoiceLinesTable.baseCents],
                taxCents = row[InvoiceLinesTable.taxCents],
            )
    }
}

/** The PDF of an invoice once stored in the private bucket. */
data class StoredDocument(
    val key: String,
    val sha256: String,
    val sizeBytes: Int,
)

/**
 * Everything an invoice needs before it gets its number (INV-005): built by the service, numbered
 * and inserted by [eu.kasify.db.InvoicesRepository.issue] in one transaction.
 */
data class InvoiceDraft(
    val issuerId: Uuid,
    val bookingId: Uuid,
    val propertyId: Uuid,
    val kind: InvoiceKind,
    val type: InvoiceType,
    val rectifiesInvoiceId: Uuid?,
    val rectificationReason: RectificationReason?,
    val rectificationNote: String?,
    val issueDate: LocalDate,
    val operationDate: LocalDate,
    val issuedAt: OffsetDateTime,
    val issuedBy: Uuid,
    val currency: String,
    val issuer: InvoiceIssuerSnapshot,
    val recipient: InvoiceRecipient?,
    val booking: InvoiceBookingSnapshot,
    val notes: String?,
    val exemptionNote: String?,
    val lines: List<InvoiceLine>,
) {
    val baseCents: Long get() = lines.sumOf { it.baseCents }
    val taxCents: Long get() = lines.sumOf { it.taxCents }
    val totalCents: Long get() = lines.sumOf { it.amountCents }

    /** The invoice this draft becomes once numbered and its PDF stored. */
    fun toInvoice(
        id: Uuid,
        seriesId: Uuid,
        number: Int,
        fullNumber: String,
        previousInvoiceId: Uuid?,
        pdf: StoredDocument,
    ): Invoice =
        Invoice(
            id = id,
            issuerId = issuerId,
            bookingId = bookingId,
            propertyId = propertyId,
            seriesId = seriesId,
            number = number,
            fullNumber = fullNumber,
            kind = kind,
            type = type,
            rectifiesInvoiceId = rectifiesInvoiceId,
            rectificationReason = rectificationReason,
            rectificationNote = rectificationNote,
            issueDate = issueDate,
            operationDate = operationDate,
            issuedAt = issuedAt,
            issuedBy = issuedBy,
            currency = currency,
            baseCents = baseCents,
            taxCents = taxCents,
            totalCents = totalCents,
            issuer = issuer,
            recipient = recipient,
            booking = booking,
            notes = notes,
            exemptionNote = exemptionNote,
            pdfKey = pdf.key,
            pdfSha256 = pdf.sha256,
            pdfSizeBytes = pdf.sizeBytes,
            previousInvoiceId = previousInvoiceId,
            lines = lines,
        )
}

/** "2026-0007", "R2026-0001", "2026-10000". */
fun formatInvoiceNumber(
    kind: InvoiceKind,
    year: Int,
    number: Int,
): String = "${kind.prefix}$year-${number.toString().padStart(4, '0')}"
