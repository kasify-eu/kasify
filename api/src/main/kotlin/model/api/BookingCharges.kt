package eu.kasify.model.api

import eu.kasify.db.model.BookingLineType
import eu.kasify.db.model.TaxCategory
import eu.kasify.db.model.TaxExemptionReason
import eu.kasify.db.model.TaxRegime
import eu.kasify.db.model.TaxTreatment
import eu.kasify.serialization.JavaLocalDateSerializer
import eu.kasify.serialization.JavaOffsetDateTimeSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.math.BigDecimal
import java.math.RoundingMode
import java.time.LocalDate
import java.time.OffsetDateTime

/**
 * What the guest was charged for a booking, with the VAT of each line (CHG-001). Amounts are in
 * cents; rates are strings ("10.00") so JSON never loses precision. In booking lists only the
 * header is sent: `lines`, `tax_summary` and `warnings` are omitted.
 */
@Serializable
data class BookingCharges(
    val currency: String,
    @SerialName("total_cents")
    val totalCents: Long,
    @SerialName("base_cents")
    val baseCents: Long,
    @SerialName("tax_cents")
    val taxCents: Long,
    val lines: List<BookingChargeLine>? = null,
    // Base and tax grouped by regime and rate (taxable lines only), as an invoice shows them.
    @SerialName("tax_summary")
    val taxSummary: List<TaxSummaryEntry>? = null,
    @Serializable(with = JavaLocalDateSerializer::class)
    @SerialName("tax_point_date")
    val taxPointDate: LocalDate,
    // True when the owner chose tax_point_date; false when it follows the check-in date.
    @SerialName("tax_point_date_overridden")
    val taxPointDateOverridden: Boolean,
    @SerialName("platform_commission_cents")
    val platformCommissionCents: Long? = null,
    // total − platform commission, when the commission is known.
    @SerialName("net_payout_cents")
    val netPayoutCents: Long? = null,
    // Invoiced (phase 2): no longer editable nor recalculated.
    val locked: Boolean,
    // Non-blocking hints (CHG-006); never stored.
    val warnings: List<BookingChargesWarning>? = null,
    @Serializable(with = JavaOffsetDateTimeSerializer::class)
    @SerialName("updated_at")
    val updatedAt: OffsetDateTime? = null,
) {
    companion object {
        fun from(
            charges: eu.kasify.model.BookingCharges,
            warnings: List<BookingChargesWarning>? = null,
            includeLines: Boolean = true,
        ): BookingCharges =
            BookingCharges(
                currency = charges.currency,
                totalCents = charges.totalCents,
                baseCents = charges.baseCents,
                taxCents = charges.taxCents,
                lines = if (includeLines) charges.lines.map { BookingChargeLine.from(it) } else null,
                taxSummary = if (includeLines) TaxSummaryEntry.summarize(charges.lines) else null,
                taxPointDate = charges.taxPointDate,
                taxPointDateOverridden = charges.taxPointDateOverridden,
                platformCommissionCents = charges.platformCommissionCents,
                netPayoutCents = charges.platformCommissionCents?.let { charges.totalCents - it },
                locked = charges.isLocked,
                warnings = if (includeLines) warnings.orEmpty() else null,
                updatedAt = charges.updatedAt,
            )
    }
}

@Serializable
data class BookingChargeLine(
    val position: Int,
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
    // True when the owner chose the treatment; recalculations keep it.
    val overridden: Boolean,
    @SerialName("tax_category")
    val taxCategory: TaxCategory,
    // Null when exempt.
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
        fun from(line: eu.kasify.model.BookingChargeLine): BookingChargeLine =
            BookingChargeLine(
                position = line.position,
                type = line.type,
                description = line.description,
                amountCents = line.amountCents,
                quantity = line.quantity,
                unitPriceCents = line.unitPriceCents,
                priceIncludesTax = line.priceIncludesTax,
                treatment = line.treatment,
                exemptionReason = line.exemptionReason,
                overridden = line.overridden,
                taxCategory = line.taxCategory,
                taxRegime = line.taxRegime,
                taxRate = formatRate(line.taxRate),
                baseCents = line.baseCents,
                taxCents = line.taxCents,
            )
    }
}

@Serializable
data class TaxSummaryEntry(
    @SerialName("tax_regime")
    val taxRegime: TaxRegime,
    @SerialName("tax_rate")
    val taxRate: String,
    @SerialName("base_cents")
    val baseCents: Long,
    @SerialName("tax_cents")
    val taxCents: Long,
) {
    companion object {
        /** Taxable lines grouped by regime and rate, lowest rate first. */
        fun summarize(lines: List<eu.kasify.model.BookingChargeLine>): List<TaxSummaryEntry> =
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

/** A non-blocking hint about the charges' tax treatment (CHG-006). */
@Serializable
enum class BookingChargesWarning {
    // Mid-stay cleanings, property without hotel services and the stay exempt as a long stay:
    // the cleanings may count as hotel services, which would make the stay taxable.
    @SerialName("hotel_services_suggested")
    HotelServicesSuggested,

    // Mid-stay cleanings on a property without hotel services (stay of 30 nights or fewer):
    // informative only, the VAT doesn't change.
    @SerialName("stay_cleaning_without_hotel_services")
    StayCleaningWithoutHotelServices,
}

/** A rate as sent over JSON: two decimals, never in scientific notation ("10.00"). */
fun formatRate(rate: BigDecimal): String = rate.setScale(2, RoundingMode.HALF_UP).toPlainString()
