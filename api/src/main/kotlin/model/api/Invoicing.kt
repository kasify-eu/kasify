package eu.kasify.model.api

import eu.kasify.db.model.BookingLineType
import eu.kasify.db.model.InvoiceKind
import eu.kasify.db.model.InvoiceLineSource
import eu.kasify.db.model.InvoiceRequestChoice
import eu.kasify.db.model.InvoiceType
import eu.kasify.db.model.IssuerType
import eu.kasify.db.model.RectificationReason
import eu.kasify.db.model.TaxCategory
import eu.kasify.db.model.TaxExemptionReason
import eu.kasify.db.model.TaxRegime
import eu.kasify.db.model.TaxTreatment
import eu.kasify.model.Country
import eu.kasify.model.IssuerWithStats
import eu.kasify.model.NotificationStatus
import eu.kasify.model.api.responses.PaginatedResponse
import eu.kasify.serialization.JavaLocalDateSerializer
import eu.kasify.serialization.JavaOffsetDateTimeSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.math.RoundingMode
import java.time.LocalDate
import java.time.OffsetDateTime
import kotlin.uuid.Uuid

/** An issuer as the API returns it (INV-001). Countries are ISO 3166-1 alpha-2. */
@Serializable
data class Issuer(
    val id: Uuid,
    val type: IssuerType,
    @SerialName("legal_name")
    val legalName: String,
    @SerialName("tax_id")
    val taxId: String,
    @SerialName("vat_number")
    val vatNumber: String? = null,
    val address: String,
    @SerialName("postal_code")
    val postalCode: String,
    val city: String,
    val province: String? = null,
    // Spanish addresses: the province and municipality of the geo tables (`/v1/geo`).
    @SerialName("province_id")
    val provinceId: Uuid? = null,
    @SerialName("city_id")
    val cityId: Uuid? = null,
    val country: String,
    @SerialName("tax_regime")
    val taxRegime: TaxRegime,
    val email: String? = null,
    val phone: String? = null,
    @SerialName("footer_text")
    val footerText: String? = null,
    @SerialName("is_default")
    val isDefault: Boolean,
    val archived: Boolean,
    @SerialName("invoice_count")
    val invoiceCount: Long,
    // True once the issuer has invoices: its tax_id can't change any more.
    @SerialName("tax_id_locked")
    val taxIdLocked: Boolean,
    // Non-blocking hints, computed on every read.
    val warnings: List<IssuerWarning>,
    @Serializable(with = JavaOffsetDateTimeSerializer::class)
    @SerialName("created_at")
    val createdAt: OffsetDateTime,
    @Serializable(with = JavaOffsetDateTimeSerializer::class)
    @SerialName("updated_at")
    val updatedAt: OffsetDateTime,
) {
    companion object {
        fun from(
            stats: IssuerWithStats,
            countries: Map<Uuid, Country>,
            warnings: List<IssuerWarning>,
        ): Issuer {
            val issuer = stats.issuer
            return Issuer(
                id = issuer.id,
                type = issuer.type,
                legalName = issuer.legalName,
                taxId = issuer.taxId,
                vatNumber = issuer.vatNumber,
                address = issuer.address,
                postalCode = issuer.postalCode,
                city = issuer.city,
                province = issuer.province,
                provinceId = issuer.provinceId,
                cityId = issuer.cityId,
                country = countries[issuer.countryId]?.alpha2.orEmpty(),
                taxRegime = issuer.taxRegime,
                email = issuer.email,
                phone = issuer.phone,
                footerText = issuer.footerText,
                isDefault = issuer.isDefault,
                archived = issuer.isArchived,
                invoiceCount = stats.invoiceCount,
                taxIdLocked = stats.invoiceCount > 0,
                warnings = warnings,
                createdAt = issuer.createdAt,
                updatedAt = issuer.updatedAt,
            )
        }
    }
}

/** A non-blocking hint about an issuer (INV-001). */
@Serializable
enum class IssuerWarning {
    // Companies (and self-employed people) may have to use VERI*FACTU from 2027.
    @SerialName("verifactu_check")
    VerifactuCheck,
}

@Serializable
data class IssuersResponse(
    val issuers: List<Issuer>,
)

/** A line of an invoice. Amounts are negative on the lines a rectifying invoice cancels. */
@Serializable
data class InvoiceLine(
    val position: Int,
    val source: InvoiceLineSource,
    val type: BookingLineType,
    val description: String? = null,
    // The line total, tax included.
    @SerialName("amount_cents")
    val amountCents: Long,
    // As entered: quantity × unit_price_cents is amount_cents when price_includes_tax, else base_cents.
    val quantity: Int,
    @SerialName("unit_price_cents")
    val unitPriceCents: Long,
    @SerialName("price_includes_tax")
    val priceIncludesTax: Boolean,
    val treatment: TaxTreatment,
    @SerialName("exemption_reason")
    val exemptionReason: TaxExemptionReason? = null,
    @SerialName("tax_category")
    val taxCategory: TaxCategory,
    @SerialName("tax_regime")
    val taxRegime: TaxRegime? = null,
    @SerialName("tax_rate")
    val taxRate: String,
    @SerialName("base_cents")
    val baseCents: Long,
    @SerialName("tax_cents")
    val taxCents: Long,
) {
    companion object {
        fun from(line: eu.kasify.model.InvoiceLine): InvoiceLine =
            InvoiceLine(
                position = line.position,
                source = line.source,
                type = line.type,
                description = line.description,
                amountCents = line.amountCents,
                quantity = line.quantity,
                unitPriceCents = line.unitPriceCents,
                priceIncludesTax = line.priceIncludesTax,
                treatment = line.treatment,
                exemptionReason = line.exemptionReason,
                taxCategory = line.taxCategory,
                taxRegime = line.taxRegime,
                taxRate = formatRate(line.taxRate),
                baseCents = line.baseCents,
                taxCents = line.taxCents,
            )

        /** Taxable lines grouped by regime and rate, lowest rate first (net of cancelled lines). */
        fun summarize(lines: List<eu.kasify.model.InvoiceLine>): List<TaxSummaryEntry> =
            lines
                .filter { it.treatment == TaxTreatment.Taxable && it.taxRegime != null }
                .groupBy { requireNotNull(it.taxRegime) to it.taxRate.setScale(2, RoundingMode.UNNECESSARY) }
                .toSortedMap(compareBy({ it.first.ordinal }, { it.second }))
                .map { (key, group) ->
                    TaxSummaryEntry(
                        taxRegime = key.first,
                        taxRate = formatRate(key.second),
                        baseCents = group.sumOf { it.baseCents },
                        taxCents = group.sumOf { it.taxCents },
                    )
                }
    }
}

/** Another invoice, by number: the one a rectifying invoice corrects, or the ones correcting this. */
@Serializable
data class InvoiceRef(
    val id: Uuid,
    @SerialName("full_number")
    val fullNumber: String,
    @Serializable(with = JavaLocalDateSerializer::class)
    @SerialName("issue_date")
    val issueDate: LocalDate,
    @SerialName("rectification_reason")
    val rectificationReason: RectificationReason? = null,
)

/** An issued invoice (INV-004). */
@Serializable
data class Invoice(
    val id: Uuid,
    @SerialName("full_number")
    val fullNumber: String,
    val kind: InvoiceKind,
    val type: InvoiceType,
    @Serializable(with = JavaLocalDateSerializer::class)
    @SerialName("issue_date")
    val issueDate: LocalDate,
    @Serializable(with = JavaLocalDateSerializer::class)
    @SerialName("operation_date")
    val operationDate: LocalDate,
    @Serializable(with = JavaOffsetDateTimeSerializer::class)
    @SerialName("issued_at")
    val issuedAt: OffsetDateTime,
    @SerialName("booking_id")
    val bookingId: Uuid,
    @SerialName("property_id")
    val propertyId: Uuid,
    @SerialName("issuer_id")
    val issuerId: Uuid,
    val currency: String,
    @SerialName("base_cents")
    val baseCents: Long,
    @SerialName("tax_cents")
    val taxCents: Long,
    @SerialName("total_cents")
    val totalCents: Long,
    @SerialName("tax_summary")
    val taxSummary: List<TaxSummaryEntry>,
    val issuer: InvoiceIssuerSnapshot,
    val recipient: InvoiceRecipient? = null,
    val booking: InvoiceBookingSnapshot,
    val lines: List<InvoiceLine>,
    val notes: String? = null,
    @SerialName("exemption_note")
    val exemptionNote: String? = null,
    @SerialName("rectification_reason")
    val rectificationReason: RectificationReason? = null,
    @SerialName("rectification_note")
    val rectificationNote: String? = null,
    // The invoice this one rectifies (rectifying invoices only).
    val rectifies: InvoiceRef? = null,
    // Rectifying invoices of this one, oldest first (original invoices only).
    @SerialName("rectified_by")
    val rectifiedBy: List<InvoiceRef> = emptyList(),
    // Every time it was emailed, oldest first (INV-011). No default: the dashboard needs [].
    val emails: List<InvoiceEmail>,
) {
    companion object {
        fun from(
            invoice: eu.kasify.model.Invoice,
            rectifies: InvoiceRef? = null,
            rectifiedBy: List<InvoiceRef> = emptyList(),
            emails: List<InvoiceEmail> = emptyList(),
        ): Invoice =
            Invoice(
                id = invoice.id,
                fullNumber = invoice.fullNumber,
                kind = invoice.kind,
                type = invoice.type,
                issueDate = invoice.issueDate,
                operationDate = invoice.operationDate,
                issuedAt = invoice.issuedAt,
                bookingId = invoice.bookingId,
                propertyId = invoice.propertyId,
                issuerId = invoice.issuerId,
                currency = invoice.currency,
                baseCents = invoice.baseCents,
                taxCents = invoice.taxCents,
                totalCents = invoice.totalCents,
                taxSummary = InvoiceLine.summarize(invoice.lines),
                issuer = invoice.issuer,
                recipient = invoice.recipient,
                booking = invoice.booking,
                lines = invoice.lines.map { InvoiceLine.from(it) },
                notes = invoice.notes,
                exemptionNote = invoice.exemptionNote,
                rectificationReason = invoice.rectificationReason,
                rectificationNote = invoice.rectificationNote,
                rectifies = rectifies,
                rectifiedBy = rectifiedBy,
                emails = emails,
            )

        fun refOf(invoice: eu.kasify.model.Invoice): InvoiceRef = InvoiceRef(invoice.id, invoice.fullNumber, invoice.issueDate, invoice.rectificationReason)
    }
}

/** An invoice in lists (`GET /v1/invoices`, the booking's `invoices`). */
@Serializable
data class InvoiceSummary(
    val id: Uuid,
    @SerialName("full_number")
    val fullNumber: String,
    val kind: InvoiceKind,
    val type: InvoiceType,
    @Serializable(with = JavaLocalDateSerializer::class)
    @SerialName("issue_date")
    val issueDate: LocalDate,
    @SerialName("booking_id")
    val bookingId: Uuid,
    @SerialName("property_id")
    val propertyId: Uuid,
    @SerialName("property_name")
    val propertyName: String,
    @SerialName("issuer_id")
    val issuerId: Uuid,
    @SerialName("issuer_name")
    val issuerName: String,
    @SerialName("recipient_name")
    val recipientName: String? = null,
    val currency: String,
    @SerialName("base_cents")
    val baseCents: Long,
    @SerialName("tax_cents")
    val taxCents: Long,
    @SerialName("total_cents")
    val totalCents: Long,
    @SerialName("rectification_reason")
    val rectificationReason: RectificationReason? = null,
    @SerialName("rectifies_invoice_id")
    val rectifiesInvoiceId: Uuid? = null,
) {
    companion object {
        fun from(invoice: eu.kasify.model.Invoice): InvoiceSummary =
            InvoiceSummary(
                id = invoice.id,
                fullNumber = invoice.fullNumber,
                kind = invoice.kind,
                type = invoice.type,
                issueDate = invoice.issueDate,
                bookingId = invoice.bookingId,
                propertyId = invoice.propertyId,
                propertyName = invoice.booking.propertyName,
                issuerId = invoice.issuerId,
                issuerName = invoice.issuer.legalName,
                recipientName = invoice.recipient?.name,
                currency = invoice.currency,
                baseCents = invoice.baseCents,
                taxCents = invoice.taxCents,
                totalCents = invoice.totalCents,
                rectificationReason = invoice.rectificationReason,
                rectifiesInvoiceId = invoice.rectifiesInvoiceId,
            )
    }
}

@Serializable
data class InvoicesPage(
    val invoices: List<InvoiceSummary>,
    override val page: Int? = null,
    override val size: Int? = null,
    override val total: Int? = null,
) : PaginatedResponse

@Serializable
data class BookingInvoicesResponse(
    val invoices: List<Invoice>,
    // Where to email the invoices (INV-011), as in the proposal.
    @SerialName("suggested_email")
    val suggestedEmail: String? = null,
)

/** Why an invoice can't be issued right now (INV-003). */
@Serializable
enum class InvoiceBlocker {
    @SerialName("no_issuer")
    NoIssuer,

    @SerialName("no_charges")
    NoCharges,

    @SerialName("owner_stay")
    OwnerStay,

    @SerialName("already_issued")
    AlreadyIssued,

    @SerialName("zero_total")
    ZeroTotal,
}

/** A non-blocking hint before issuing (INV-003). */
@Serializable
enum class InvoiceWarning {
    // A complete invoice to a person without their tax ID: allowed, but recommended.
    @SerialName("recipient_tax_id_missing")
    RecipientTaxIdMissing,

    // A complete invoice is required (over 400 €) and the recipient lacks name or address.
    @SerialName("recipient_incomplete")
    RecipientIncomplete,

    // The booking is cancelled: invoice only what the guest kept paying (e.g. a penalty).
    @SerialName("booking_cancelled")
    BookingCancelled,

    @SerialName("tourist_license_missing")
    TouristLicenseMissing,

    // A line is exempt for an `other` reason: exemption_note must give the legal reference.
    @SerialName("exemption_note_required")
    ExemptionNoteRequired,
}

/** What `POST /v1/bookings/{id}/invoices` would issue now, nothing saved (INV-003). */
@Serializable
data class GuestRecipient(
    @SerialName("guest_id")
    val guestId: Uuid,
    val recipient: InvoiceRecipient,
)

@Serializable
data class InvoiceProposal(
    @SerialName("can_issue")
    val canIssue: Boolean,
    val blocking: List<InvoiceBlocker>,
    val warnings: List<InvoiceWarning>,
    val issuer: Issuer? = null,
    // Chosen automatically: complete over 400 € or with recipient data, else simplified.
    val type: InvoiceType,
    // True when the total requires a complete invoice (over 400 €).
    @SerialName("complete_required")
    val completeRequired: Boolean,
    // Proposed from the booking's first registered guest (else its principal guest); the owner reviews it.
    val recipient: InvoiceRecipient? = null,
    // Every registered guest of the booking as a recipient, for the owner to pick from.
    // No default: defaults aren't encoded, and the dashboard needs [] when nobody registered.
    val guests: List<GuestRecipient>,
    @Serializable(with = JavaLocalDateSerializer::class)
    @SerialName("issue_date")
    val issueDate: LocalDate,
    @Serializable(with = JavaLocalDateSerializer::class)
    @SerialName("operation_date")
    val operationDate: LocalDate? = null,
    val currency: String,
    @SerialName("base_cents")
    val baseCents: Long,
    @SerialName("tax_cents")
    val taxCents: Long,
    @SerialName("total_cents")
    val totalCents: Long,
    @SerialName("tax_summary")
    val taxSummary: List<TaxSummaryEntry>,
    val lines: List<InvoiceLine>,
    // The booking's invoices already issued, if any.
    val invoices: List<InvoiceSummary>,
    // What the guest answered at check-in about the invoice (INV-010), if asked.
    @SerialName("checkin_request")
    val checkinRequest: CheckinInvoiceRequest? = null,
    // Where to email the invoice (INV-011): the address given at check-in, else the first
    // registered guest's, else the booking's principal guest's.
    @SerialName("suggested_email")
    val suggestedEmail: String? = null,
)

/** The guest's answer at check-in to "who should the invoice be made out to?" (INV-010). */
@Serializable
data class CheckinInvoiceRequest(
    val choice: InvoiceRequestChoice,
    // The guest who answered, for `guest`.
    @SerialName("guest_id")
    val guestId: Uuid? = null,
    // Typed by the guest, for `person` and `company`.
    val recipient: InvoiceRecipient? = null,
    val email: String? = null,
    @Serializable(with = JavaOffsetDateTimeSerializer::class)
    @SerialName("created_at")
    val createdAt: OffsetDateTime,
) {
    companion object {
        fun from(request: eu.kasify.model.InvoiceRequest): CheckinInvoiceRequest =
            CheckinInvoiceRequest(
                choice = request.choice,
                guestId = request.guestId,
                recipient = request.recipient,
                email = request.email,
                createdAt = request.createdAt,
            )
    }
}

/** Delivery of an emailed invoice (INV-011). */
@Serializable
enum class InvoiceEmailStatus {
    // Queued or being sent.
    @SerialName("sending")
    Sending,

    @SerialName("sent")
    Sent,

    // Every attempt failed.
    @SerialName("failed")
    Failed,
}

/** An invoice emailed to someone (INV-011). */
@Serializable
data class InvoiceEmail(
    val id: Uuid,
    val email: String,
    val locale: String,
    val status: InvoiceEmailStatus,
    @Serializable(with = JavaOffsetDateTimeSerializer::class)
    @SerialName("created_at")
    val createdAt: OffsetDateTime,
) {
    companion object {
        fun from(email: eu.kasify.model.InvoiceEmail): InvoiceEmail =
            InvoiceEmail(
                id = email.id,
                email = email.email,
                locale = email.locale,
                status =
                    when (email.status) {
                        NotificationStatus.Sent -> InvoiceEmailStatus.Sent
                        NotificationStatus.Dead -> InvoiceEmailStatus.Failed
                        else -> InvoiceEmailStatus.Sending
                    },
                createdAt = email.createdAt,
            )
    }
}
