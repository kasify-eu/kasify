package eu.kasify.services.tax

import eu.kasify.db.model.BookingLineType
import eu.kasify.db.model.TaxCategory
import eu.kasify.db.model.TaxExemptionReason
import eu.kasify.db.model.TaxTreatment
import eu.kasify.model.TaxRate
import eu.kasify.model.TaxRateLookup

/** Booking facts the tax decision of a line depends on. */
data class StayFacts(
    val nights: Long,
    val providesHotelServices: Boolean,
)

/** What a line asks for: its type, category and, when the owner chose it, its treatment. */
data class LineTaxInput(
    val type: BookingLineType,
    val category: TaxCategory,
    // Null = Kasify decides. Set = chosen by the owner (the line is "overridden").
    val manualTreatment: TaxTreatment? = null,
    val manualExemptionReason: TaxExemptionReason? = null,
)

sealed interface LineTaxDecision {
    data class Taxable(
        val rate: TaxRate,
    ) : LineTaxDecision

    data class Exempt(
        val reason: TaxExemptionReason,
    ) : LineTaxDecision

    /** There's no rate for the line's category where the property is: the save must fail. */
    data object NoTaxRate : LineTaxDecision

    /**
     * The owner forced the line taxable, but its category isn't taxed yet on the tax point date
     * (accommodation before 2026-12-01): the save must fail.
     */
    data object NotTaxedOnDate : LineTaxDecision
}

/**
 * Decides whether a charge line is taxable and at which rate (CHG-003). Pure: the rate lookup is
 * passed in, so the rules are tested without a database.
 *
 * 1. A treatment chosen by the owner is kept: exempt with their reason, or taxable at the rate in
 *    force for the line's category. Forced taxable when the category isn't taxed yet on that date:
 *    [LineTaxDecision.NotTaxedOnDate].
 * 2. Lines that follow the accommodation (stay, mid-stay cleaning, tourist tax) in the
 *    accommodation_and_services category are exempt for stays of more than 30 nights, unless the
 *    property declares hotel services.
 * 3. Otherwise the line takes the rate in force for its category on the tax point date. With no
 *    rate yet in force but later ones configured, the category wasn't taxed then (accommodation
 *    before 2026-12-01): exempt as before_reform. With no rate at all: [LineTaxDecision.NoTaxRate].
 */
object TaxTreatmentResolver {
    const val LONG_STAY_MIN_NIGHTS = 31L

    fun resolve(
        line: LineTaxInput,
        stay: StayFacts,
        lookup: (TaxCategory) -> TaxRateLookup,
    ): LineTaxDecision {
        when (line.manualTreatment) {
            TaxTreatment.Exempt ->
                return LineTaxDecision.Exempt(
                    requireNotNull(line.manualExemptionReason) { "An exempt line needs an exemption reason" },
                )
            TaxTreatment.Taxable ->
                return when (val found = lookup(line.category)) {
                    is TaxRateLookup.Found -> LineTaxDecision.Taxable(found.rate)
                    TaxRateLookup.NotYetInForce -> LineTaxDecision.NotTaxedOnDate
                    TaxRateLookup.NotConfigured -> LineTaxDecision.NoTaxRate
                }
            null -> Unit
        }

        val followsAccommodation =
            line.type.followsAccommodation && line.category == TaxCategory.AccommodationAndServices
        if (followsAccommodation && !stay.providesHotelServices && stay.nights >= LONG_STAY_MIN_NIGHTS) {
            return LineTaxDecision.Exempt(TaxExemptionReason.LongStay)
        }

        return when (val found = lookup(line.category)) {
            is TaxRateLookup.Found -> LineTaxDecision.Taxable(found.rate)
            TaxRateLookup.NotYetInForce -> LineTaxDecision.Exempt(TaxExemptionReason.BeforeReform)
            TaxRateLookup.NotConfigured -> LineTaxDecision.NoTaxRate
        }
    }
}
