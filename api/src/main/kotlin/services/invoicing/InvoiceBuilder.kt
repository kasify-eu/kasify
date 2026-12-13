package eu.kasify.services.invoicing

import eu.kasify.db.model.DocumentType
import eu.kasify.db.model.InvoiceKind
import eu.kasify.db.model.InvoiceLineSource
import eu.kasify.db.model.InvoiceType
import eu.kasify.db.model.IssuerType
import eu.kasify.db.model.RectificationReason
import eu.kasify.db.model.TaxExemptionReason
import eu.kasify.model.Booking
import eu.kasify.model.BookingChargeLine
import eu.kasify.model.Country
import eu.kasify.model.Guest
import eu.kasify.model.Invoice
import eu.kasify.model.InvoiceLine
import eu.kasify.model.Issuer
import eu.kasify.model.Property
import eu.kasify.model.api.InvoiceBookingSnapshot
import eu.kasify.model.api.InvoiceIssuerSnapshot
import eu.kasify.model.api.InvoiceRecipient
import eu.kasify.model.api.InvoiceWarning
import eu.kasify.model.api.IssuerWarning
import eu.kasify.model.api.RecipientKind
import eu.kasify.model.api.TaxId
import eu.kasify.model.api.TaxIdType
import java.time.temporal.ChronoUnit

/** Why a requested invoice can't be issued: mapped to a 4xx by the service. */
enum class InvoiceRuleViolation {
    SimplifiedOverLimit,
    RecipientRequired,
    CompanyTaxIdRequired,
    ExemptionNoteRequired,
}

/**
 * The invoicing rules that need no database (specs/invoicing.md): invoice type, recipient checks,
 * snapshots and the lines of a rectifying invoice. Pure functions, tested on their own.
 */
object InvoiceBuilder {
    /** Simplified invoices are allowed up to 400 € tax included (RD 1619/2012 art. 4.1). */
    const val SIMPLIFIED_LIMIT_CENTS = 40_000L

    /**
     * The invoice type (INV-003): [requested] when given, otherwise complete when the total is over
     * the simplified limit or a recipient was given, else simplified.
     */
    fun chooseType(
        requested: InvoiceType?,
        totalCents: Long,
        recipient: InvoiceRecipient?,
    ): InvoiceType =
        requested
            ?: if (abs(totalCents) > SIMPLIFIED_LIMIT_CENTS || recipient != null) InvoiceType.Complete else InvoiceType.Simplified

    /** The rule [type], [totalCents] and [recipient] break, if any (INV-003). */
    fun violation(
        type: InvoiceType,
        totalCents: Long,
        recipient: InvoiceRecipient?,
        lines: List<InvoiceLine>,
        exemptionNote: String?,
    ): InvoiceRuleViolation? {
        if (type == InvoiceType.Simplified && abs(totalCents) > SIMPLIFIED_LIMIT_CENTS) return InvoiceRuleViolation.SimplifiedOverLimit
        if (type == InvoiceType.Complete) {
            if (recipient == null || !recipient.hasNameAndAddress) return InvoiceRuleViolation.RecipientRequired
            if (recipient.kind == RecipientKind.Company && recipient.taxId == null) return InvoiceRuleViolation.CompanyTaxIdRequired
        }
        if (needsExemptionNote(lines) && exemptionNote.isNullOrBlank()) return InvoiceRuleViolation.ExemptionNoteRequired
        return null
    }

    fun needsExemptionNote(lines: List<InvoiceLine>): Boolean = lines.any { it.source != InvoiceLineSource.Cancelled && it.exemptionReason == TaxExemptionReason.Other }

    /** Non-blocking hints for a proposal (INV-003). */
    fun warnings(
        type: InvoiceType,
        totalCents: Long,
        recipient: InvoiceRecipient?,
        lines: List<InvoiceLine>,
        exemptionNote: String?,
        booking: Booking,
        property: Property,
    ): List<InvoiceWarning> =
        buildList {
            if (type == InvoiceType.Complete && recipient != null && recipient.hasNameAndAddress && recipient.taxId == null) {
                add(InvoiceWarning.RecipientTaxIdMissing)
            }
            if (abs(totalCents) > SIMPLIFIED_LIMIT_CENTS && (recipient == null || !recipient.hasNameAndAddress)) {
                add(InvoiceWarning.RecipientIncomplete)
            }
            if (booking.status == eu.kasify.db.model.BookingStatus.Cancelled) add(InvoiceWarning.BookingCancelled)
            if (property.touristLicenseNumber.isNullOrBlank()) add(InvoiceWarning.TouristLicenseMissing)
            if (needsExemptionNote(lines) && exemptionNote.isNullOrBlank()) add(InvoiceWarning.ExemptionNoteRequired)
        }

    private val spanishCompanyNif = Regex("^[ABCDEFGHJNPQRSUVW]\\d{7}[0-9A-J]$")

    /**
     * Whether [taxId] belongs to a company: an EU VAT number or a Spanish company NIF. The same
     * rule as the dashboard's `inferRecipientKind`.
     */
    fun inferKind(taxId: TaxId?): RecipientKind {
        if (taxId == null || taxId.number.isBlank()) return RecipientKind.Person
        if (taxId.type == TaxIdType.VatNumber) return RecipientKind.Company
        val number = taxId.number.uppercase().replace(Regex("[\\s.-]"), "")
        return if (taxId.type == TaxIdType.Nif && spanishCompanyNif.matches(number)) RecipientKind.Company else RecipientKind.Person
    }

    /** Trims every field, uppercases countries and drops blank optional fields. Null when blank. */
    fun normalize(recipient: InvoiceRecipient?): InvoiceRecipient? {
        if (recipient == null || recipient.isBlank) return null

        fun String?.clean(): String? = this?.trim()?.ifEmpty { null }
        return InvoiceRecipient(
            kind = recipient.kind,
            name = recipient.name.trim(),
            taxId =
                recipient.taxId
                    ?.takeIf { it.number.isNotBlank() }
                    ?.let {
                        TaxId(
                            it.type,
                            it.number
                                .trim()
                                .uppercase()
                                .replace(" ", ""),
                            it.country.trim().uppercase(),
                        )
                    },
            address = recipient.address.clean(),
            postalCode = recipient.postalCode.clean(),
            city = recipient.city.clean(),
            province = recipient.province.clean(),
            country = recipient.country.clean()?.uppercase(),
        )
    }

    /** The recipient proposed from the booking's principal guest (INV-003). */
    fun proposeRecipient(
        booking: Booking,
        guest: Guest?,
        countries: Map<kotlin.uuid.Uuid, Country>,
        cityName: String?,
    ): InvoiceRecipient? {
        if (guest == null) {
            val name = listOfNotNull(booking.guestFirstName, booking.guestLastName).joinToString(" ").trim()
            return if (name.isEmpty()) null else InvoiceRecipient(kind = RecipientKind.Person, name = name)
        }
        val residence = guest.residenceCountryId?.let { countries[it]?.alpha2 }
        val nationality = guest.nationalityCountryId?.let { countries[it]?.alpha2 }
        val taxId =
            guest.documentNumber?.takeIf { it.isNotBlank() }?.let { number ->
                when (guest.documentType) {
                    DocumentType.DNI, DocumentType.NIE -> TaxId(TaxIdType.Nif, number, "ES")
                    DocumentType.Passport -> TaxId(TaxIdType.Passport, number, nationality ?: residence ?: "")
                    DocumentType.Other, null -> TaxId(TaxIdType.NationalId, number, nationality ?: residence ?: "")
                }
            }
        return normalize(
            InvoiceRecipient(
                kind = RecipientKind.Person,
                name = listOfNotNull(guest.firstName, guest.lastName, guest.secondLastName).joinToString(" "),
                taxId = taxId?.takeIf { it.country.isNotBlank() },
                address = guest.residenceAddress,
                postalCode = guest.residencePostalCode,
                city = guest.residenceCity ?: cityName,
                country = residence,
            ),
        )
    }

    fun issuerSnapshot(
        issuer: Issuer,
        country: Country,
    ): InvoiceIssuerSnapshot =
        InvoiceIssuerSnapshot(
            type = issuer.type,
            legalName = issuer.legalName,
            taxId = issuer.taxId,
            vatNumber = issuer.vatNumber,
            address = issuer.address,
            postalCode = issuer.postalCode,
            city = issuer.city,
            province = issuer.province,
            country = country.alpha2,
            countryNameEs = country.nameEs,
            countryNameEn = country.name,
            email = issuer.email,
            phone = issuer.phone,
            footerText = issuer.footerText,
        )

    fun bookingSnapshot(
        booking: Booking,
        property: Property,
    ): InvoiceBookingSnapshot =
        InvoiceBookingSnapshot(
            propertyName = property.name,
            propertyAddress = property.address,
            propertyPostalCode = property.zipcode,
            propertyCity = property.city,
            touristLicenseNumber = property.touristLicenseNumber?.trim()?.ifEmpty { null },
            checkIn = booking.from,
            checkOut = booking.to,
            nights = ChronoUnit.DAYS.between(booking.from, booking.to),
            channel = booking.channel,
            channelReference = booking.channelId,
        )

    /** The charge lines as lines of an original invoice. */
    fun linesFromCharges(
        lines: List<BookingChargeLine>,
        source: InvoiceLineSource = InvoiceLineSource.Original,
        firstPosition: Int = 1,
    ): List<InvoiceLine> =
        lines.mapIndexed { index, line ->
            InvoiceLine(
                position = firstPosition + index,
                source = source,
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
                taxRate = line.taxRate,
                baseCents = line.baseCents,
                taxCents = line.taxCents,
            )
        }

    /**
     * What a booking's invoices currently invoice (INV-007): the lines and recipient of the last
     * document of the chain (the original or its latest rectifying invoice), without the lines
     * that document cancels. Empty once a rectifying invoice cancelled the booking.
     */
    fun currentPosition(chain: List<Invoice>): Pair<List<InvoiceLine>, InvoiceRecipient?> {
        val last = chain.maxByOrNull { it.issuedAt } ?: return emptyList<InvoiceLine>() to null
        if (last.rectificationReason == RectificationReason.BookingCancelled) return emptyList<InvoiceLine>() to last.recipient
        return last.lines.filter { it.source != InvoiceLineSource.Cancelled } to last.recipient
    }

    /**
     * The lines of a rectifying invoice by differences, in detail (INV-007): every [current] line
     * negated (`cancelled`), then the [replacement] lines (`new`). Its total is the difference.
     */
    fun rectificationLines(
        current: List<InvoiceLine>,
        replacement: List<BookingChargeLine>,
    ): List<InvoiceLine> {
        val cancelled =
            current.mapIndexed { index, line ->
                line.copy(
                    position = index + 1,
                    source = InvoiceLineSource.Cancelled,
                    amountCents = -line.amountCents,
                    unitPriceCents = -line.unitPriceCents,
                    baseCents = -line.baseCents,
                    taxCents = -line.taxCents,
                )
            }
        return cancelled + linesFromCharges(replacement, InvoiceLineSource.New, firstPosition = cancelled.size + 1)
    }

    /** True when [replacement] would invoice exactly the [current] lines. */
    fun sameLines(
        current: List<InvoiceLine>,
        replacement: List<BookingChargeLine>,
    ): Boolean =
        current.size == replacement.size &&
            current.zip(replacement).all { (a, b) ->
                a.type == b.type &&
                    a.description == b.description &&
                    a.amountCents == b.amountCents &&
                    a.quantity == b.quantity &&
                    a.unitPriceCents == b.unitPriceCents &&
                    a.priceIncludesTax == b.priceIncludesTax &&
                    a.treatment == b.treatment &&
                    a.exemptionReason == b.exemptionReason &&
                    a.taxCategory == b.taxCategory &&
                    a.taxRegime == b.taxRegime &&
                    a.taxRate.compareTo(b.taxRate) == 0
            }

    /** The current lines as charge lines, to re-issue them unchanged (recipient changes). */
    fun asChargeLines(lines: List<InvoiceLine>): List<BookingChargeLine> =
        lines.mapIndexed { index, line ->
            BookingChargeLine(
                position = index + 1,
                type = line.type,
                description = line.description,
                amountCents = line.amountCents,
                quantity = line.quantity,
                unitPriceCents = line.unitPriceCents,
                priceIncludesTax = line.priceIncludesTax,
                treatment = line.treatment,
                exemptionReason = line.exemptionReason,
                taxCategory = line.taxCategory,
                overridden = false,
                taxRateId = null,
                taxRegime = line.taxRegime,
                taxRate = line.taxRate,
                baseCents = line.baseCents,
                taxCents = line.taxCents,
            )
        }

    /**
     * A rectifying invoice keeps the original's type (simplified ones are R5 in VERI*FACTU), unless
     * the corrected amount goes over the simplified limit (INV-007).
     */
    fun rectifyingType(
        original: Invoice,
        correctedTotalCents: Long,
    ): InvoiceType = if (correctedTotalCents > SIMPLIFIED_LIMIT_CENTS) InvoiceType.Complete else original.type

    /** The kind of a new document in a booking's chain. */
    fun kindFor(isRectification: Boolean): InvoiceKind = if (isRectification) InvoiceKind.Rectifying else InvoiceKind.Invoice

    /** Hints about an issuer (INV-001). */
    fun issuerWarnings(issuer: Issuer): List<IssuerWarning> =
        buildList {
            if (issuer.type == IssuerType.Company) add(IssuerWarning.VerifactuCheck)
        }

    private fun abs(value: Long): Long = kotlin.math.abs(value)
}
