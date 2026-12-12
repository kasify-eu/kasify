package eu.kasify.model

import eu.kasify.db.model.TaxTreatment
import eu.kasify.model.api.InvoiceLine.Companion.summarize
import java.math.BigDecimal
import java.time.LocalDate
import kotlin.uuid.Uuid

/**
 * The invoice book of one issuer over a period (INV-009): the "libro registro de facturas
 * expedidas" a gestoría asks for each quarter. One row per invoice and VAT rate.
 */
data class InvoiceBook(
    val issuer: Issuer,
    val from: LocalDate,
    val to: LocalDate,
    val invoices: List<Invoice>,
    // Number of the invoice each rectifying invoice corrects, by its id.
    val rectifiedNumbers: Map<Uuid, String>,
) {
    val rows: List<InvoiceBookRow> by lazy { invoices.flatMap { rowsOf(it) } }

    /** Base and VAT per rate over the whole period, exempt last. */
    val totals: List<InvoiceBookTotal> by lazy {
        rows
            .groupBy { it.rate }
            .toSortedMap(nullsLast(compareBy { it }))
            .map { (rate, group) -> InvoiceBookTotal(rate, group.sumOf { it.baseCents }, group.sumOf { it.taxCents }) }
    }

    val baseCents: Long get() = invoices.sumOf { it.baseCents }
    val taxCents: Long get() = invoices.sumOf { it.taxCents }
    val totalCents: Long get() = invoices.sumOf { it.totalCents }

    private fun rowsOf(invoice: Invoice): List<InvoiceBookRow> {
        val rectifies = invoice.rectifiesInvoiceId?.let { rectifiedNumbers[it] }
        val taxed =
            summarize(invoice.lines).map {
                Triple<BigDecimal?, Long, Long>(BigDecimal(it.taxRate).stripTrailingZeros(), it.baseCents, it.taxCents)
            }
        val exemptLines = invoice.lines.filter { it.treatment == TaxTreatment.Exempt }
        val exempt =
            if (exemptLines.isEmpty()) emptyList() else listOf(Triple<BigDecimal?, Long, Long>(null, exemptLines.sumOf { it.baseCents }, 0L))
        // An invoice always has a row, even one whose lines cancel out.
        val parts = (taxed + exempt).ifEmpty { listOf(Triple<BigDecimal?, Long, Long>(null, 0L, 0L)) }
        return parts.mapIndexed { index, (rate, base, tax) ->
            InvoiceBookRow(invoice, rectifies, rate, base, tax, first = index == 0)
        }
    }
}

/** One line of the book: the part of [invoice] taxed at [rate] (null: exempt). */
data class InvoiceBookRow(
    val invoice: Invoice,
    // The number of the invoice a rectifying invoice corrects.
    val rectifies: String?,
    val rate: BigDecimal?,
    val baseCents: Long,
    val taxCents: Long,
    // The invoice's first row: the one that carries its total.
    val first: Boolean,
)

/** Base and VAT at [rate] (null: exempt) over the period. */
data class InvoiceBookTotal(
    val rate: BigDecimal?,
    val baseCents: Long,
    val taxCents: Long,
)
