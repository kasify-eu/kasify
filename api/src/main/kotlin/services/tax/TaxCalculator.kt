package eu.kasify.services.tax

import java.math.BigDecimal
import java.math.RoundingMode

/** Base and tax of an amount entered with tax included. */
data class TaxSplit(
    val baseCents: Long,
    val taxCents: Long,
)

/**
 * Splits tax-included amounts into base and tax (CHG-004). Per line:
 * `tax = round_half_up(amount × rate / (100 + rate))`, `base = amount − tax`, so base + tax always
 * equals the amount to the cent. Headers and summaries are sums of lines, never recomputed.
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
}
