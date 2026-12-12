package eu.kasify.services.invoicing

import com.openhtmltopdf.outputdevice.helper.BaseRendererBuilder
import com.openhtmltopdf.pdfboxout.PdfRendererBuilder
import eu.kasify.db.model.InvoiceKind
import eu.kasify.db.model.InvoiceType
import eu.kasify.model.InvoiceBook
import eu.kasify.model.InvoiceBookRow
import eu.kasify.services.invoicing.InvoicePdfRenderer.Companion.country
import eu.kasify.services.invoicing.InvoicePdfRenderer.Companion.date
import eu.kasify.services.invoicing.InvoicePdfRenderer.Companion.money
import eu.kasify.services.invoicing.InvoicePdfRenderer.Companion.rate
import eu.kasify.services.invoicing.InvoicePdfRenderer.Companion.taxIdLabel
import java.io.ByteArrayOutputStream
import java.math.BigDecimal
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter

/**
 * The invoice book (INV-009) as a readable PDF (A4 landscape) and as CSV for Excel, in Spanish:
 * one row per invoice and VAT rate, then the totals per rate.
 */
class InvoiceBookRenderer {
    fun pdf(
        book: InvoiceBook,
        generatedAt: OffsetDateTime,
    ): ByteArray {
        val out = ByteArrayOutputStream()
        PdfRendererBuilder()
            .useFastMode()
            .useFont({ font("DejaVuSans.ttf") }, FONT, 400, BaseRendererBuilder.FontStyle.NORMAL, true)
            .useFont({ font("DejaVuSans-Bold.ttf") }, FONT, 700, BaseRendererBuilder.FontStyle.NORMAL, true)
            .withHtmlContent(html(book, generatedAt), null)
            .toStream(out)
            .run()
        return out.toByteArray()
    }

    /**
     * CSV as Spanish Excel opens it: UTF-8 with BOM, `;` between fields, decimal comma, dates
     * dd/mm/yyyy, CRLF. The invoice total goes on its first row only, so a column sum is right.
     */
    fun csv(book: InvoiceBook): ByteArray {
        val text =
            buildString {
                append(BOM)
                line(CSV_HEADER)
                book.rows.forEach { row ->
                    val invoice = row.invoice
                    val recipient = invoice.recipient
                    line(
                        listOf(
                            invoice.fullNumber,
                            date(invoice.issueDate),
                            date(invoice.operationDate),
                            typeLabel(invoice.kind, invoice.type),
                            row.rectifies.orEmpty(),
                            recipient?.name.orEmpty(),
                            recipient?.taxId?.let { taxIdLabel(it.type) }.orEmpty(),
                            recipient?.taxId?.number.orEmpty(),
                            recipient?.taxId?.country ?: recipient?.country.orEmpty(),
                            invoice.booking.propertyName,
                            invoice.booking.channelReference,
                            amount(row.baseCents),
                            row.rate?.let { it.toPlainString().replace('.', ',') } ?: "Exento",
                            amount(row.taxCents),
                            if (row.first) amount(invoice.totalCents) else "",
                        ),
                    )
                }
            }
        return text.toByteArray(Charsets.UTF_8)
    }

    /** The book as XHTML. Internal for tests. */
    internal fun html(
        book: InvoiceBook,
        generatedAt: OffsetDateTime,
    ): String =
        buildString {
            val issuer = book.issuer
            append("<!DOCTYPE html><html><head><meta charset=\"utf-8\"/><style>").append(CSS).append("</style></head><body>")
            append("<div class=\"footer\"><table><tr><td>")
            esc("${issuer.legalName} · NIF ${issuer.taxId}")
            append("</td><td class=\"right\">Generado el ").esc(generatedAt.format(GENERATED)).append(" · Página <span class=\"page\"></span></td></tr></table></div>")

            append("<div class=\"title\">LIBRO REGISTRO DE FACTURAS EXPEDIDAS</div>")
            append("<table class=\"head\"><tr><td>")
            append("<div class=\"name\">").esc(issuer.legalName).append("</div>")
            append("<div>NIF ").esc(issuer.taxId).append("</div>")
            append("</td><td class=\"right\">")
            append("<div class=\"label\">Periodo</div><div class=\"name\">").esc(periodLabel(book)).append("</div>")
            append("<div class=\"muted\">").esc("${date(book.from)} – ${date(book.to)}").append("</div>")
            append("</td></tr></table>")

            if (book.invoices.isEmpty()) {
                append("<div class=\"empty\">No hay facturas expedidas en este periodo.</div>")
            } else {
                append("<table class=\"rows\"><thead><tr>")
                listOf("Nº", "Fecha exp.", "Fecha op.", "Tipo", "Destinatario", "NIF / Documento")
                    .forEach { append("<th class=\"left\">").esc(it).append("</th>") }
                listOf("Base imponible", "IVA", "Cuota", "Total").forEach { append("<th>").esc(it).append("</th>") }
                append("</tr></thead><tbody>")
                book.rows.forEach { row(it) }
                append("</tbody></table>")

                append("<table class=\"totals\"><thead><tr><th class=\"left\">Resumen por tipo</th><th>Base imponible</th><th>Cuota</th></tr></thead><tbody>")
                book.totals.forEach { total ->
                    append("<tr><td class=\"left\">").esc(total.rate?.let { "IVA ${rate(it)}" } ?: "Exento").append("</td>")
                    append("<td>")
                        .esc(money(total.baseCents))
                        .append("</td><td>")
                        .esc(money(total.taxCents))
                        .append("</td></tr>")
                }
                append("<tr class=\"sum\"><td class=\"left\">Total (").append(book.invoices.size).append(if (book.invoices.size == 1) " factura" else " facturas").append(")</td>")
                append("<td>")
                    .esc(money(book.baseCents))
                    .append("</td><td>")
                    .esc(money(book.taxCents))
                    .append("</td></tr>")
                append("<tr class=\"grand\"><td class=\"left\">Total facturado</td><td></td><td>").esc(money(book.totalCents)).append("</td></tr>")
                append("</tbody></table>")
            }
            append("</body></html>")
        }

    private fun StringBuilder.row(row: InvoiceBookRow) {
        val invoice = row.invoice
        val recipient = invoice.recipient
        append(if (row.first) "<tr class=\"first\">" else "<tr>")
        if (row.first) {
            cell(invoice.fullNumber, "left strong")
            cell(date(invoice.issueDate), "left")
            cell(if (invoice.operationDate != invoice.issueDate) date(invoice.operationDate) else "", "left")
            append("<td class=\"left\">").esc(typeLabel(invoice.kind, invoice.type))
            row.rectifies?.let { append("<div class=\"muted\">Rectifica ").esc(it).append("</div>") }
            append("</td>")
            cell(recipient?.name ?: "—", "left wrap")
            cell(
                recipient?.taxId?.let { id ->
                    val origin = id.country.takeIf { it.isNotBlank() && it != "ES" }?.let { " (${country(it)})" } ?: ""
                    "${taxIdLabel(id.type)}$origin ${id.number}"
                } ?: "",
                "left wrap",
            )
        } else {
            repeat(6) { append("<td></td>") }
        }
        cell(money(row.baseCents))
        cell(row.rate?.let { rate(it) } ?: "Exento")
        cell(money(row.taxCents))
        cell(if (row.first) money(invoice.totalCents) else "", "strong")
        append("</tr>")
    }

    private fun StringBuilder.cell(
        value: String,
        cssClass: String? = null,
    ) {
        append(cssClass?.let { "<td class=\"$it\">" } ?: "<td>").esc(value).append("</td>")
    }

    private fun StringBuilder.esc(value: String): StringBuilder {
        value.forEach { c ->
            when (c) {
                '&' -> append("&amp;")
                '<' -> append("&lt;")
                '>' -> append("&gt;")
                '"' -> append("&quot;")
                '\'' -> append("&#39;")
                else -> if (c.code < 0x20) append(' ') else append(c)
            }
        }
        return this
    }

    private fun StringBuilder.line(fields: List<String>) {
        append(fields.joinToString(";") { csvField(it) }).append("\r\n")
    }

    private fun font(name: String) = checkNotNull(InvoiceBookRenderer::class.java.getResourceAsStream("/invoice/fonts/$name")) { "Missing font $name" }

    companion object {
        private const val FONT = "DejaVu Sans"
        private const val BOM = '\uFEFF'
        private val GENERATED = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm")

        private val CSV_HEADER =
            listOf(
                "Número",
                "Fecha de expedición",
                "Fecha de operación",
                "Tipo de factura",
                "Factura rectificada",
                "Destinatario",
                "Tipo de documento",
                "NIF / Documento",
                "País",
                "Inmueble",
                "Referencia de la reserva",
                "Base imponible",
                "Tipo de IVA (%)",
                "Cuota de IVA",
                "Total factura",
            )

        fun typeLabel(
            kind: InvoiceKind,
            type: InvoiceType,
        ): String =
            when {
                kind == InvoiceKind.Rectifying && type == InvoiceType.Simplified -> "Rectificativa (simplificada)"
                kind == InvoiceKind.Rectifying -> "Rectificativa"
                type == InvoiceType.Simplified -> "Simplificada"
                else -> "Completa"
            }

        /** "4º trimestre 2026", "Año 2026" or "01/10/2026 – 15/11/2026". */
        fun periodLabel(book: InvoiceBook): String {
            val from = book.from
            val to = book.to
            val quarter = (from.monthValue - 1) / 3 + 1
            val sameYear = from.year == to.year
            return when {
                sameYear && from.dayOfYear == 1 && to == from.withDayOfYear(from.lengthOfYear()) -> "Año ${from.year}"
                sameYear &&
                    from.dayOfMonth == 1 &&
                    (from.monthValue - 1) % 3 == 0 &&
                    to == from.plusMonths(3).minusDays(1) -> "${quarter}º trimestre ${from.year}"
                else -> "${date(from)} – ${date(to)}"
            }
        }

        /** 1234,56 or -45,00: no thousands separator, so Excel reads it as a number. */
        fun amount(cents: Long): String {
            val value = BigDecimal.valueOf(cents, 2)
            return value.toPlainString().replace('.', ',')
        }

        private fun csvField(value: String): String {
            val clean = value.replace("\r", " ").replace("\n", " ")
            // A leading =, +, -, @ or tab would run as a formula in Excel (CSV injection). Our
            // negative amounts start with - too: only text that isn't a number gets the guard.
            val formula =
                clean.isNotEmpty() &&
                    (clean[0] in "=+@\t" || (clean[0] == '-' && clean.replace(',', '.').toBigDecimalOrNull() == null))
            val safe = if (formula) "'$clean" else clean
            return if (safe.any { it == ';' || it == '"' }) "\"${safe.replace("\"", "\"\"")}\"" else safe
        }

        private const val ACCENT = "#0f766e"

        private val CSS =
            """
            @page { size: A4 landscape; margin: 12mm 12mm 16mm 12mm;
                @bottom-center { content: element(footer); vertical-align: top; padding-top: 3mm; } }
            body { font-family: 'DejaVu Sans'; font-size: 7.5pt; line-height: 1.35; color: #1e293b; }
            table { border-collapse: collapse; width: 100%; }
            td, th { vertical-align: top; padding: 0; }
            .muted { color: #475569; }
            .right { text-align: right; }
            .title { font-size: 13pt; font-weight: bold; letter-spacing: 0.5pt; color: $ACCENT; margin-bottom: 8pt; }
            .label { font-size: 7pt; font-weight: bold; letter-spacing: 0.5pt; text-transform: uppercase; color: #475569; }
            .name { font-size: 10pt; font-weight: bold; color: #0f172a; }
            .head { margin-bottom: 12pt; }
            .empty { margin-top: 30pt; padding: 14pt; background: #f1f5f9; border-radius: 4pt; text-align: center; font-size: 9pt; }
            .rows { -fs-table-paginate: paginate; }
            .rows th { background: #0f172a; color: #ffffff; font-weight: bold; text-align: right; padding: 5pt 6pt; white-space: nowrap; }
            .rows th.left { text-align: left; }
            .rows td { text-align: right; padding: 4pt 6pt; white-space: nowrap; }
            .rows tr.first td { border-top: 0.6pt solid #e2e8f0; }
            .rows td.left { text-align: left; }
            .rows td.wrap { white-space: normal; }
            .strong { font-weight: bold; }
            .totals { width: 45%; margin-left: 55%; margin-top: 16pt; page-break-inside: avoid; }
            .totals th { text-align: right; padding: 4pt 6pt; border-bottom: 0.8pt solid #0f172a; }
            .totals .left { text-align: left; }
            .totals td { text-align: right; padding: 3pt 6pt; }
            .totals tr.sum td { border-top: 0.6pt solid #e2e8f0; font-weight: bold; }
            .totals tr.grand td { background: $ACCENT; color: #ffffff; font-weight: bold; font-size: 9pt; padding: 5pt 6pt; }
            .footer { position: running(footer); font-size: 7pt; color: #475569; border-top: 0.6pt solid #e2e8f0; padding-top: 4pt; }
            .page::after { content: counter(page) " / " counter(pages); }
            """.trimIndent()
    }
}
