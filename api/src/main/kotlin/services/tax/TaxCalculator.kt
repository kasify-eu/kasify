package eu.kasify.services.tax

import java.math.BigDecimal
import java.math.RoundingMode

/** Base and tax of a line. */
data class TaxSplit(
    val baseCents: Long,
    val taxCents: Long,
)

/**
 * Base and tax of a line (CHG-004), from what the owner entered:
 * - VAT included ([split]): `tax = round_half_up(amount × rate / (100 + rate))`, `base = amount − tax`,
 *   so base + tax always equals the amount entered.
 * - VAT on top ([addTax]): `tax = round_half_up(base × rate / 100)`, so the base is the one entered.
 * Headers and summaries are sums of lines, never recomputed.
 */
object TaxCalculator {
    private val HUNDRED = BigDecimal(100)

    fun split(
        amountCents: Long,
        rate: BigDecimal,
    ): TaxSplit {
        require(amountCents >= 0) { "amountCents must not be negative" }
        require(rate.signum() >= 0) { "rate must not be negative" }
        if (rate.signum() == 0 || amountCents == 0L) return TaxSplit(baseCents = amountCents, taxCents = 0)
        val tax =
            BigDecimal(amountCents)
                .multiply(rate)
                .divide(HUNDRED.add(rate), 0, RoundingMode.HALF_UP)
                .longValueExact()
        return TaxSplit(baseCents = amountCents - tax, taxCents = tax)
    }

    /** Adds the tax to a base entered without it. The amount is base + tax. */
    fun addTax(
        baseCents: Long,
        rate: BigDecimal,
    ): TaxSplit {
        require(baseCents >= 0) { "baseCents must not be negative" }
        require(rate.signum() >= 0) { "rate must not be negative" }
        if (rate.signum() == 0 || baseCents == 0L) return TaxSplit(baseCents = baseCents, taxCents = 0)
        val tax =
            BigDecimal(baseCents)
                .multiply(rate)
                .divide(HUNDRED, 0, RoundingMode.HALF_UP)
                .longValueExact()
        return TaxSplit(baseCents = baseCents, taxCents = tax)
    }
}
