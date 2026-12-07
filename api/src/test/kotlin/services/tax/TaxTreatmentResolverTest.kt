package eu.kasify.services.tax

import eu.kasify.db.model.BookingLineType
import eu.kasify.db.model.TaxCategory
import eu.kasify.db.model.TaxExemptionReason
import eu.kasify.db.model.TaxRegime
import eu.kasify.db.model.TaxTreatment
import eu.kasify.model.TaxRate
import eu.kasify.model.TaxRateLookup
import org.junit.Test
import java.math.BigDecimal
import java.time.LocalDate
import kotlin.test.assertEquals
import kotlin.uuid.Uuid

class TaxTreatmentResolverTest {
    private fun rate(
        category: TaxCategory,
        value: String,
    ) = TaxRate(
        id = Uuid.random(),
        countryId = Uuid.random(),
        countryCode = "ES",
        regionCode = null,
        regime = TaxRegime.Iva,
        category = category,
        rate = BigDecimal(value),
        validFrom = LocalDate.of(2012, 9, 1),
        validTo = null,
        legalReference = null,
    )

    private val accommodation = rate(TaxCategory.AccommodationAndServices, "10.00")
    private val standard = rate(TaxCategory.Standard, "21.00")

    // After the reform: every category has a rate in force.
    private val afterReform: (TaxCategory) -> TaxRateLookup = {
        when (it) {
            TaxCategory.AccommodationAndServices -> TaxRateLookup.Found(accommodation)
            TaxCategory.Standard -> TaxRateLookup.Found(standard)
            else -> TaxRateLookup.NotConfigured
        }
    }

    // Before 2026-12-01: the accommodation rate isn't in force yet.
    private val beforeReform: (TaxCategory) -> TaxRateLookup = {
        when (it) {
            TaxCategory.AccommodationAndServices -> TaxRateLookup.NotYetInForce
            TaxCategory.Standard -> TaxRateLookup.Found(standard)
            else -> TaxRateLookup.NotConfigured
        }
    }

    private val shortStay = StayFacts(nights = 3, providesHotelServices = false)

    private fun line(
        type: BookingLineType,
        category: TaxCategory = type.defaultCategory,
        treatment: TaxTreatment? = null,
        reason: TaxExemptionReason? = null,
    ) = LineTaxInput(type, category, treatment, reason)

    @Test
    fun `a short stay takes the accommodation rate`() {
        assertEquals(
            LineTaxDecision.Taxable(accommodation),
            TaxTreatmentResolver.resolve(line(BookingLineType.Stay), shortStay, afterReform),
        )
    }

    @Test
    fun `30 nights is taxable and 31 nights is exempt as a long stay`() {
        val thirty = StayFacts(nights = 30, providesHotelServices = false)
        val thirtyOne = StayFacts(nights = 31, providesHotelServices = false)
        assertEquals(LineTaxDecision.Taxable(accommodation), TaxTreatmentResolver.resolve(line(BookingLineType.Stay), thirty, afterReform))
        assertEquals(
            LineTaxDecision.Exempt(TaxExemptionReason.LongStay),
            TaxTreatmentResolver.resolve(line(BookingLineType.Stay), thirtyOne, afterReform),
        )
    }

    @Test
    fun `lines that follow the accommodation share its long-stay exemption, extras don't`() {
        val longStay = StayFacts(nights = 45, providesHotelServices = false)
        listOf(BookingLineType.StayCleaning, BookingLineType.TouristTax).forEach {
            assertEquals(
                LineTaxDecision.Exempt(TaxExemptionReason.LongStay),
                TaxTreatmentResolver.resolve(line(it), longStay, afterReform),
            )
        }
        assertEquals(LineTaxDecision.Taxable(standard), TaxTreatmentResolver.resolve(line(BookingLineType.Extra), longStay, afterReform))
        // A mid-stay cleaning moved to the standard category is no longer accessory to the stay.
        assertEquals(
            LineTaxDecision.Taxable(standard),
            TaxTreatmentResolver.resolve(line(BookingLineType.StayCleaning, TaxCategory.Standard), longStay, afterReform),
        )
    }

    @Test
    fun `hotel services make a long stay taxable`() {
        val longStayWithServices = StayFacts(nights = 45, providesHotelServices = true)
        assertEquals(
            LineTaxDecision.Taxable(accommodation),
            TaxTreatmentResolver.resolve(line(BookingLineType.Stay), longStayWithServices, afterReform),
        )
    }

    @Test
    fun `before the reform the accommodation is exempt and extras keep their rate`() {
        assertEquals(
            LineTaxDecision.Exempt(TaxExemptionReason.BeforeReform),
            TaxTreatmentResolver.resolve(line(BookingLineType.Stay), shortStay, beforeReform),
        )
        assertEquals(LineTaxDecision.Taxable(standard), TaxTreatmentResolver.resolve(line(BookingLineType.Extra), shortStay, beforeReform))
    }

    @Test
    fun `no rate at all for the category fails`() {
        assertEquals(
            LineTaxDecision.NoTaxRate,
            TaxTreatmentResolver.resolve(line(BookingLineType.Extra, TaxCategory.FoodAndBeverage), shortStay, afterReform),
        )
    }

    @Test
    fun `an owner-chosen treatment wins`() {
        assertEquals(
            LineTaxDecision.Exempt(TaxExemptionReason.HabitualResidence),
            TaxTreatmentResolver.resolve(
                line(BookingLineType.Stay, treatment = TaxTreatment.Exempt, reason = TaxExemptionReason.HabitualResidence),
                shortStay,
                afterReform,
            ),
        )
        // Forced taxable on a long stay without hotel services.
        assertEquals(
            LineTaxDecision.Taxable(accommodation),
            TaxTreatmentResolver.resolve(
                line(BookingLineType.Stay, treatment = TaxTreatment.Taxable),
                StayFacts(nights = 60, providesHotelServices = false),
                afterReform,
            ),
        )
        // Forced taxable before any rate is in force: the category isn't taxed on that date.
        assertEquals(
            LineTaxDecision.NotTaxedOnDate,
            TaxTreatmentResolver.resolve(line(BookingLineType.Stay, treatment = TaxTreatment.Taxable), shortStay, beforeReform),
        )
    }
}
