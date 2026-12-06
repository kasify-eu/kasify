package eu.kasify.model.api

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * Revenue and VAT per month of tax point date (CHG-008). `by_rate` is the base and tax per rate the
 * VAT return (modelo 303) will need. Cancelled bookings are reported apart, not in the months.
 */
@Serializable
data class RevenueReport(
    val currency: String,
    val months: List<RevenueMonth>,
    val totals: RevenueTotals,
    val cancelled: RevenueTotals,
    // Confirmed bookings (owner stays excluded) starting in the period without charges yet.
    @SerialName("missing_charges")
    val missingCharges: Int,
)

@Serializable
data class RevenueMonth(
    // YYYY-MM
    val month: String,
    val bookings: Int,
    @SerialName("total_cents")
    val totalCents: Long,
    @SerialName("base_cents")
    val baseCents: Long,
    @SerialName("tax_cents")
    val taxCents: Long,
    @SerialName("exempt_total_cents")
    val exemptTotalCents: Long,
    @SerialName("extras_total_cents")
    val extrasTotalCents: Long,
    @SerialName("by_rate")
    val byRate: List<TaxSummaryEntry>,
    @SerialName("platform_commission_cents")
    val platformCommissionCents: Long,
)

@Serializable
data class RevenueTotals(
    val bookings: Int,
    @SerialName("total_cents")
    val totalCents: Long,
    @SerialName("base_cents")
    val baseCents: Long,
    @SerialName("tax_cents")
    val taxCents: Long,
)
