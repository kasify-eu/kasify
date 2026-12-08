package eu.kasify.services.tax

import org.junit.Test
import java.math.BigDecimal
import kotlin.test.assertEquals

class TaxCalculatorTest {
    private fun split(
        amount: Long,
        rate: String,
    ) = TaxCalculator.split(amount, BigDecimal(rate))

    @Test
    fun `splits tax-included amounts with half-up rounding`() {
        assertEquals(TaxSplit(baseCents = 27273, taxCents = 2727), split(30000, "10.00"))
        assertEquals(TaxSplit(baseCents = 2727, taxCents = 273), split(3000, "10.00"))
        assertEquals(TaxSplit(baseCents = 4959, taxCents = 1041), split(6000, "21.00"))
    }

    @Test
    fun `base plus tax always equals the amount`() {
        for (amount in 0L..5000L) {
            for (rate in listOf("4.00", "10.00", "21.00", "7.00", "8.10")) {
                val s = split(amount, rate)
                assertEquals(amount, s.baseCents + s.taxCents, "amount=$amount rate=$rate")
            }
        }
    }

    @Test
    fun `rounds the half cent up`() {
        // 5 × 10 / 110 = 0.45… → 0; 6 × 10 / 110 = 0.54… → 1
        assertEquals(0, split(5, "10.00").taxCents)
        assertEquals(1, split(6, "10.00").taxCents)
        // 3 × 21 / 121 = 0.52… → 1
        assertEquals(1, split(3, "21.00").taxCents)
    }

    @Test
    fun `zero rate or zero amount has no tax`() {
        assertEquals(TaxSplit(1234, 0), split(1234, "0.00"))
        assertEquals(TaxSplit(0, 0), split(0, "21.00"))
    }

    @Test
    fun `VAT on top keeps the base entered and rounds the tax half up`() {
        assertEquals(TaxSplit(baseCents = 9999, taxCents = 1000), TaxCalculator.addTax(9999, BigDecimal("10.00")))
        // 5 × 10 / 100 = 0.5 → 1; 4 × 10 / 100 = 0.4 → 0
        assertEquals(1, TaxCalculator.addTax(5, BigDecimal("10.00")).taxCents)
        assertEquals(0, TaxCalculator.addTax(4, BigDecimal("10.00")).taxCents)
        assertEquals(TaxSplit(1234, 0), TaxCalculator.addTax(1234, BigDecimal("0.00")))
    }

    @Test
    fun `splitting the amount of a base with VAT on top gives that base back`() {
        // The two ways of entering a price agree when the quantity is 1.
        for (base in 0L..5000L) {
            for (rate in listOf("4.00", "10.00", "21.00", "7.00")) {
                val added = TaxCalculator.addTax(base, BigDecimal(rate))
                assertEquals(added, split(added.baseCents + added.taxCents, rate), "base=$base rate=$rate")
            }
        }
    }
}
