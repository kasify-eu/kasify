package eu.kasify.db.model

import kotlinx.serialization.Serializable

/** Who issues invoices (`issuer_type`), deduced from the tax ID ([fromTaxId]). */
@Serializable(with = IssuerTypeSerializer::class)
enum class IssuerType(
    override val dbValue: String,
) : DbValueEnum {
    /** A natural person (persona física). */
    Individual("individual"),

    /** A company or other entity (SL, SA, association…). */
    Company("company"),

    /** A community of property (comunidad de bienes), e.g. co-owners with their own NIF. */
    Community("community"),
    ;

    companion object {
        private val PERSON_PREFIX = Regex("^[0-9XYZKLM]")

        /**
         * The type a normalized Spanish tax ID stands for: a DNI or NIE (digits, X/Y/Z, K/L/M) is a
         * person, a CIF starting with E a community of property, any other CIF letter an entity.
         */
        fun fromTaxId(taxId: String): IssuerType =
            when {
                PERSON_PREFIX.containsMatchIn(taxId) -> Individual
                taxId.startsWith("E") -> Community
                else -> Company
            }
    }
}

object IssuerTypeSerializer : DbValueEnumSerializer<IssuerType>("IssuerType", IssuerType.entries)

/** An ordinary or a rectifying invoice (`invoice_kind`). Each kind has its own series. */
@Serializable(with = InvoiceKindSerializer::class)
enum class InvoiceKind(
    override val dbValue: String,
    /** Prefix of the series' numbers: "2026-0007", "R2026-0001". */
    val prefix: String,
) : DbValueEnum {
    Invoice("invoice", ""),
    Rectifying("rectifying", "R"),
}

object InvoiceKindSerializer : DbValueEnumSerializer<InvoiceKind>("InvoiceKind", InvoiceKind.entries)

/** Complete (with the recipient's details) or simplified (`invoice_type`). */
@Serializable(with = InvoiceTypeSerializer::class)
enum class InvoiceType(
    override val dbValue: String,
) : DbValueEnum {
    Complete("complete"),

    /** Up to 400 € (RD 1619/2012 art. 4), recipient optional. */
    Simplified("simplified"),
}

object InvoiceTypeSerializer : DbValueEnumSerializer<InvoiceType>("InvoiceType", InvoiceType.entries)

/** Why a rectifying invoice is issued (`rectification_reason`). */
@Serializable(with = RectificationReasonSerializer::class)
enum class RectificationReason(
    override val dbValue: String,
) : DbValueEnum {
    /** The booking was cancelled and everything refunded: cancels every line. */
    BookingCancelled("booking_cancelled"),

    /** What the guest paid changed (penalty, discount, forgotten extra, mistake). */
    AmountsChanged("amounts_changed"),

    /** The recipient's details were wrong or the guest wants the invoice in another name. */
    RecipientChanged("recipient_changed"),

    /** Anything else; needs a note, may change amounts and recipient. */
    Other("other"),
}

object RectificationReasonSerializer :
    DbValueEnumSerializer<RectificationReason>("RectificationReason", RectificationReason.entries)

/** Where an invoice line comes from (`invoice_line_source`). */
@Serializable(with = InvoiceLineSourceSerializer::class)
enum class InvoiceLineSource(
    override val dbValue: String,
) : DbValueEnum {
    /** A line of the original invoice. */
    Original("original"),

    /** A line a rectifying invoice cancels: the previous line with negative amounts. */
    Cancelled("cancelled"),

    /** A line a rectifying invoice adds. */
    New("new"),
}

object InvoiceLineSourceSerializer : DbValueEnumSerializer<InvoiceLineSource>("InvoiceLineSource", InvoiceLineSource.entries)

/** The guest's answer at check-in to "who should the invoice be made out to?" (INV-010). */
@Serializable(with = InvoiceRequestChoiceSerializer::class)
enum class InvoiceRequestChoice(
    override val dbValue: String,
) : DbValueEnum {
    /** The guest who answered, with their check-in data. */
    Guest("guest"),

    /** Another person or a company, typed by the guest. */
    Other("other"),
    ;

    /** True when the guest typed the recipient. */
    val typesRecipient: Boolean get() = this == Other
}

object InvoiceRequestChoiceSerializer :
    DbValueEnumSerializer<InvoiceRequestChoice>("InvoiceRequestChoice", InvoiceRequestChoice.entries)
