package eu.kasify.services.invoicing

import com.openhtmltopdf.outputdevice.helper.BaseRendererBuilder
import com.openhtmltopdf.pdfboxout.PdfRendererBuilder
import eu.kasify.db.model.BookingLineType
import eu.kasify.db.model.InvoiceKind
import eu.kasify.db.model.InvoiceLineSource
import eu.kasify.db.model.InvoiceType
import eu.kasify.db.model.RectificationReason
import eu.kasify.db.model.TaxExemptionReason
import eu.kasify.db.model.TaxTreatment
import eu.kasify.model.Invoice
import eu.kasify.model.InvoiceLine
import eu.kasify.model.api.InvoiceLine.Companion.summarize
import eu.kasify.model.api.RecipientKind
import eu.kasify.model.api.TaxIdType
import java.io.ByteArrayOutputStream
import java.math.BigDecimal
import java.math.RoundingMode
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Renders an invoice as a Spanish PDF (INV-008): HTML + CSS turned into PDF by
 * OpenHTMLtoPDF, with DejaVu Sans embedded so any guest name prints. Every value is escaped.
 * Issued invoices are rendered once, when issued, and the bytes are stored; a preview is the same
 * template with a BORRADOR watermark and no number.
 */
class InvoicePdfRenderer {
    fun render(
        invoice: Invoice,
        draft: Boolean = false,
        rectified: Invoice? = null,
    ): ByteArray {
        val html = html(invoice, draft, rectified)
        val out = ByteArrayOutputStream()
        PdfRendererBuilder()
            .useFastMode()
            .useFont({ font("DejaVuSans.ttf") }, FONT, 400, BaseRendererBuilder.FontStyle.NORMAL, true)
            .useFont({ font("DejaVuSans-Bold.ttf") }, FONT, 700, BaseRendererBuilder.FontStyle.NORMAL, true)
            .withHtmlContent(html, null)
            .toStream(out)
            .run()
        return out.toByteArray()
    }

    private fun font(name: String) = checkNotNull(InvoicePdfRenderer::class.java.getResourceAsStream("/invoice/fonts/$name")) { "Missing font $name" }

    /** The invoice as XHTML. Internal for tests. */
    internal fun html(
        invoice: Invoice,
        draft: Boolean,
        rectified: Invoice?,
    ): String {
        val simplified = invoice.type == InvoiceType.Simplified
        val title =
            when {
                invoice.kind == InvoiceKind.Rectifying && simplified -> "Factura simplificada rectificativa"
                invoice.kind == InvoiceKind.Rectifying -> "Factura rectificativa"
                simplified -> "Factura simplificada"
                else -> "Factura"
            }
        val issuer = invoice.issuer
        val booking = invoice.booking
        // The VAT column only tells lines apart when they don't all share one rate.
        val severalRates =
            invoice.lines
                .map { if (it.treatment == TaxTreatment.Exempt) null else it.taxRate.stripTrailingZeros() }
                .distinct()
                .size > 1
        return buildString {
            append("<!DOCTYPE html><html><head><meta charset=\"utf-8\"/><style>").append(CSS).append("</style></head><body>")
            if (draft) append("<div class=\"watermark\">BORRADOR</div>")

            // Footer on every page: the issuer's text on the left, its name and NIF on the right.
            append("<div class=\"footer\"><table><tr><td>")
            issuer.footerText?.let { esc(it) }
            append("</td><td class=\"right\">").esc("${issuer.legalName} · NIF ${issuer.taxId}").append("</td></tr></table></div>")

            // Header: issuer on the left, invoice number and date on the right.
            append("<table class=\"head\"><tr><td class=\"issuer\">")
            append("<div class=\"issuer-name\">").esc(issuer.legalName).append("</div>")
            append("<div>NIF ").esc(issuer.taxId).append("</div>")
            issuer.vatNumber?.let { append("<div>NIF-IVA ").esc(it).append("</div>") }
            append("<div>").esc(listOf(issuer.address, listOfNotNull(issuer.postalCode, issuer.city).joinToString(" ")).filter { it.isNotBlank() }.joinToString(", ")).append("</div>")
            append("<div>").esc(listOfNotNull(issuer.province, issuer.countryNameEs).joinToString(", ")).append("</div>")
            listOfNotNull(issuer.email, issuer.phone).takeIf { it.isNotEmpty() }?.let {
                append("<div class=\"muted\">").esc(it.joinToString(" · ")).append("</div>")
            }
            append("</td><td class=\"meta\">")
            append("<div class=\"title\">").esc(title.uppercase(SPANISH)).append("</div>")
            append("<table class=\"kv\">")
            row("Nº", if (draft) "—" else invoice.fullNumber, valueClass = "strong")
            // The issue date also carries its English name, so a foreign guest can read it.
            append("<tr><td class=\"k\">Fecha de expedición<div class=\"translation\">Issue date</div></td><td>")
            esc(date(invoice.issueDate)).append("</td></tr>")
            append("</table></td></tr></table>")

            // Customer and stay, side by side.
            append("<table class=\"cards\"><tr>")
            invoice.recipient?.let { recipient ->
                append("<td class=\"card\"><div class=\"label\">")
                append(if (recipient.kind == RecipientKind.Company) "Cliente (empresa)" else "Cliente")
                append("</div><div class=\"card-name\">").esc(recipient.name).append("</div>")
                recipient.taxId?.let { id ->
                    val origin = id.country.takeIf { it.isNotBlank() && it != "ES" }?.let { " (${country(it)})" } ?: ""
                    append("<div>").esc("${taxIdLabel(id.type)}$origin: ${id.number}").append("</div>")
                }
                recipient.address?.let { append("<div>").esc(it).append("</div>") }
                listOfNotNull(
                    listOfNotNull(recipient.postalCode, recipient.city).joinToString(" ").ifBlank { null },
                    recipient.province,
                    recipient.country?.let { country(it) },
                ).takeIf { it.isNotEmpty() }?.let { append("<div>").esc(it.joinToString(", ")).append("</div>") }
                append("</td><td class=\"cards-gap\">&#160;</td>")
            }
            append("<td class=\"card\"><div class=\"label\">Estancia</div>")
            append("<div class=\"card-name\">").esc(booking.propertyName).append("</div>")
            booking.touristLicenseNumber?.let { append("<div class=\"muted\">").esc(it).append("</div>") }
            append("<div>").esc("${booking.propertyAddress}, ${booking.propertyPostalCode} ${booking.propertyCity}").append("</div>")
            append("<div>").esc("${date(booking.checkIn)} → ${date(booking.checkOut)} · ${booking.nights} ${if (booking.nights == 1L) "noche" else "noches"}").append("</div>")
            append("<div class=\"muted\">Ref: ").esc(booking.channelReference).append("</div>")
            append("</td></tr></table>")

            if (invoice.kind == InvoiceKind.Rectifying) {
                append("<div class=\"rect\"><table class=\"kv\">")
                row("Rectifica a", rectified?.let { "${it.fullNumber} (${date(it.issueDate)})" } ?: "—")
                row("Motivo", reason(invoice.rectificationReason) + (invoice.rectificationNote?.let { " — $it" } ?: ""))
                append("</table></div>")
            }

            // Lines. A complete invoice shows the unit price before tax (RD 1619/2012 art. 6.1.f).
            // Each heading carries its English name under it, as the issue date does.
            append("<table class=\"lines\"><thead><tr>")
            heading("Concepto", "Description", "desc")
            heading("Cant.", "Qty")
            if (simplified) heading("Precio", "Unit price") else heading("Precio s/IVA", "Unit price excl. VAT")
            if (severalRates) heading("IVA", "VAT")
            if (simplified) heading("Importe", "Amount") else heading("Base", "Tax base")
            append("</tr></thead><tbody>")
            invoice.lines.forEach { line ->
                append("<tr").append(if (line.source == InvoiceLineSource.Cancelled) " class=\"cancelled\"" else "").append("><td class=\"desc\">")
                if (line.source == InvoiceLineSource.Cancelled) append("<span class=\"tag\">ANULADO</span> ")
                if (line.source == InvoiceLineSource.New) append("<span class=\"tag\">NUEVO</span> ")
                esc(lineTitle(line.type, line.description))
                if (line.treatment == TaxTreatment.Exempt) append(" <span class=\"muted\">*</span>")
                lineDetail(line.type, line.description, booking.propertyName)?.let { append("<div class=\"muted\">").esc(it).append("</div>") }
                append("</td>")
                append("<td>").append(line.quantity).append("</td>")
                append("<td>").esc(money(unitPriceShown(line, simplified))).append("</td>")
                if (severalRates) append("<td>").esc(rateLabel(line.treatment, line.taxRate)).append("</td>")
                append("<td>").esc(money(if (simplified) line.amountCents else line.baseCents)).append("</td></tr>")
            }
            append("</tbody></table>")

            // Totals per rate.
            append("<div class=\"totals-box\"><table class=\"totals\">")
            summarize(invoice.lines).forEach { entry ->
                val rate = rate(BigDecimal(entry.taxRate))
                if (simplified) {
                    totalRow("IVA $rate incluido", "VAT $rate included", money(entry.taxCents))
                } else {
                    totalRow("Base imponible $rate", "Tax base $rate", money(entry.baseCents))
                    totalRow("IVA $rate", "VAT $rate", money(entry.taxCents))
                }
            }
            if (invoice.lines.any { it.treatment == TaxTreatment.Exempt }) {
                totalRow("Exento", "Exempt", money(invoice.lines.filter { it.treatment == TaxTreatment.Exempt }.sumOf { it.amountCents }))
            }
            append("</table><div class=\"grand\"><table><tr><td>TOTAL</td><td class=\"amount\">").esc(money(invoice.totalCents)).append("</td></tr></table></div></div>")

            // Notes: the exemption's legal mention and the owner's notes.
            val reasons =
                invoice.lines
                    .filter { it.treatment == TaxTreatment.Exempt && it.source != InvoiceLineSource.Cancelled }
                    .mapNotNull { it.exemptionReason }
                    .toSet()
            val exemption =
                if (reasons.isEmpty()) {
                    null
                } else {
                    listOfNotNull(
                        "* Operación exenta de IVA, art. 20.Uno.23º Ley 37/1992.".takeIf { reasons.any { it != TaxExemptionReason.Other } },
                        invoice.exemptionNote.takeIf { TaxExemptionReason.Other in reasons }?.let { "* $it" },
                    ).joinToString(" ").ifBlank { null }
                }
            if (exemption != null || invoice.notes != null) {
                append("<div class=\"notes\"><div class=\"label accent\">Notas</div>")
                exemption?.let { append("<div>").esc(it).append("</div>") }
                invoice.notes?.let { append("<div class=\"note-text\">").esc(it).append("</div>") }
                append("</div>")
            }
            append("</body></html>")
        }
    }

    private fun StringBuilder.esc(value: String): StringBuilder {
        value.forEach { c ->
            when (c) {
                '&' -> append("&amp;")
                '<' -> append("&lt;")
                '>' -> append("&gt;")
                '"' -> append("&quot;")
                '\'' -> append("&#39;")
                else -> if (c.code < 0x20 && c != '\n' && c != '\t') append(' ') else append(c)
            }
        }
        return this
    }

    private fun StringBuilder.row(
        key: String,
        value: String,
        valueClass: String? = null,
    ) {
        append("<tr><td class=\"k\">")
            .esc(key)
            .append(valueClass?.let { "</td><td class=\"$it\">" } ?: "</td><td>")
            .esc(value)
            .append("</td></tr>")
    }

    private fun StringBuilder.heading(
        spanish: String,
        english: String,
        cssClass: String? = null,
    ) {
        append(cssClass?.let { "<th class=\"$it\">" } ?: "<th>")
            .esc(spanish)
            .append("<div class=\"translation\">")
            .esc(english)
            .append("</div></th>")
    }

    private fun StringBuilder.totalRow(
        key: String,
        english: String,
        value: String,
    ) {
        append("<tr><td>")
            .esc(key)
            .append("<div class=\"translation\">")
            .esc(english)
            .append("</div></td><td class=\"amount\">")
            .esc(value)
            .append("</td></tr>")
    }

    companion object {
        private const val FONT = "DejaVu Sans"
        private val DATE = DateTimeFormatter.ofPattern("dd/MM/yyyy")
        private val SPANISH = Locale.forLanguageTag("es")

        fun date(value: LocalDate): String = value.format(DATE)

        /**
         * The unit price a line shows: VAT included on a simplified invoice, before VAT on a complete
         * one. The price as entered when it is of that kind; otherwise the amount (or base) divided by
         * the quantity, rounded half up to the cent.
         */
        fun unitPriceShown(
            line: InvoiceLine,
            simplified: Boolean,
        ): Long =
            when {
                line.priceIncludesTax == simplified -> line.unitPriceCents
                line.treatment == TaxTreatment.Exempt -> line.unitPriceCents
                else -> perUnit(if (simplified) line.amountCents else line.baseCents, line.quantity)
            }

        private fun perUnit(
            cents: Long,
            quantity: Int,
        ): Long =
            BigDecimal
                .valueOf(cents)
                .divide(BigDecimal.valueOf(quantity.toLong()), 0, RoundingMode.HALF_UP)
                .toLong()

        /** Spanish format: 1.234,56 € and -45,00 €. */
        fun money(cents: Long): String {
            val sign = if (cents < 0) "-" else ""
            val abs = kotlin.math.abs(cents)
            val euros =
                (abs / 100)
                    .toString()
                    .reversed()
                    .chunked(3)
                    .joinToString(".")
                    .reversed()
            return "$sign$euros,${(abs % 100).toString().padStart(2, '0')} €"
        }

        /** 10 %, 5,5 %. */
        fun rate(value: BigDecimal): String = value.stripTrailingZeros().toPlainString().replace('.', ',') + " %"

        fun rateLabel(
            treatment: TaxTreatment,
            value: BigDecimal,
        ): String = if (treatment == TaxTreatment.Exempt) "Exento" else rate(value)

        fun lineTitle(
            type: BookingLineType,
            description: String?,
        ): String =
            when (type) {
                BookingLineType.Stay -> "Alojamiento"
                BookingLineType.StayCleaning -> "Limpieza durante la estancia"
                BookingLineType.TouristTax -> "Tasa turística"
                BookingLineType.Extra -> description ?: "Extra"
            }

        /** The muted line under a concept: the property for the stay, and the description of a fixed type. */
        fun lineDetail(
            type: BookingLineType,
            description: String?,
            propertyName: String,
        ): String? =
            listOfNotNull(
                propertyName.takeIf { type == BookingLineType.Stay },
                description?.takeIf { type != BookingLineType.Extra && it.isNotBlank() },
            ).joinToString(" · ").ifBlank { null }

        fun taxIdLabel(type: TaxIdType): String =
            when (type) {
                TaxIdType.Nif -> "NIF"
                TaxIdType.VatNumber -> "NIF-IVA"
                TaxIdType.Passport -> "Pasaporte"
                TaxIdType.NationalId -> "Documento de identidad"
                TaxIdType.ResidenceCertificate -> "Certificado de residencia"
                TaxIdType.Other -> "Documento"
            }

        fun country(alpha2: String): String =
            Locale
                .Builder()
                .setRegion(alpha2)
                .build()
                .getDisplayCountry(SPANISH)
                .takeUnless { it.isBlank() || it == alpha2 } ?: alpha2

        fun reason(reason: RectificationReason?): String =
            when (reason) {
                RectificationReason.BookingCancelled -> "Reserva cancelada"
                RectificationReason.AmountsChanged -> "Cambio de importes"
                RectificationReason.RecipientChanged -> "Corrección de los datos del cliente"
                RectificationReason.Other, null -> "Otro"
            }

        private const val ACCENT = "#0f766e"

        private val CSS =
            """
            @page { size: A4; margin: 14mm 15mm 20mm 15mm;
                @bottom-center { content: element(footer); vertical-align: top; padding-top: 4mm; } }
            body { font-family: 'DejaVu Sans'; font-size: 9pt; line-height: 1.4; color: #1e293b; }
            table { border-collapse: collapse; width: 100%; }
            td, th { vertical-align: top; padding: 0; }
            .muted { color: #475569; }
            .accent { color: $ACCENT; }
            .label { font-size: 7.5pt; font-weight: bold; letter-spacing: 0.6pt; text-transform: uppercase; color: #475569; margin-bottom: 3pt; }
            .head .issuer { width: 55%; }
            .issuer-name { font-size: 12.5pt; font-weight: bold; color: #0f172a; margin-bottom: 2pt; }
            .meta { text-align: right; }
            .title { font-size: 16pt; font-weight: bold; letter-spacing: 0.6pt; color: $ACCENT; margin-bottom: 6pt; }
            .kv { width: auto; margin-left: auto; }
            .kv td { padding: 1pt 0; text-align: right; }
            .kv .k { color: #475569; padding-right: 10pt; white-space: nowrap; }
            .kv .strong { font-weight: bold; }
            .translation { font-size: 7pt; color: #64748b; }
            .cards { margin-top: 16pt; }
            .card { width: 50%; background: #f1f5f9; border-radius: 4pt; padding: 10pt 12pt; }
            .cards-gap { width: 10pt; background: #ffffff; }
            .card-name { font-size: 10pt; font-weight: bold; color: #0f172a; margin-bottom: 1pt; }
            .rect { margin-top: 10pt; border: 0.8pt solid #f0b429; background: #fff7e6; border-radius: 4pt; padding: 6pt 10pt; }
            .rect .kv { margin-left: 0; }
            .rect .kv td { text-align: left; }
            .lines { margin-top: 30pt; }
            .lines th { background: #0f172a; color: #ffffff; font-size: 8pt; font-weight: bold; text-align: right; padding: 6pt 8pt; white-space: nowrap; }
            .lines td { text-align: right; padding: 7pt 8pt; border-bottom: 0.75pt solid #e2e8f0; white-space: nowrap; }
            .lines .desc { text-align: left; white-space: normal; width: 60%; }
            .lines th .translation { color: #cbd5e1; font-weight: normal; }
            .lines tr.cancelled td { color: #8a5a00; }
            .tag { font-size: 7pt; font-weight: bold; color: #475569; }
            .totals-box { width: 42%; margin-left: 58%; margin-top: 14pt; }
            .totals td { padding: 2pt 9pt; text-align: right; }
            .totals td:first-child { color: #475569; text-align: left; }
            .grand { margin-top: 5pt; background: $ACCENT; border-radius: 4pt; padding: 7pt 9pt; color: #ffffff; }
            .grand td { font-weight: bold; vertical-align: middle; }
            .grand .amount { text-align: right; font-size: 13pt; }
            .notes { margin-top: 44pt; background: #f8fafc; border: 0.75pt solid #e2e8f0; border-radius: 4pt; padding: 10pt 12pt; color: #334155; }
            .notes div { margin-top: 2pt; }
            .notes .label { margin-top: 0; }
            .note-text { white-space: pre-line; }
            .footer { position: running(footer); font-size: 7.5pt; color: #475569; border-top: 0.75pt solid #e2e8f0; padding-top: 6pt; }
            .footer .right { text-align: right; }
            .watermark { position: fixed; top: 115mm; left: 0; width: 180mm; text-align: center; font-size: 76pt;
                font-weight: bold; color: #e5e7eb; transform: rotate(-30deg); z-index: -1; }
            """.trimIndent()
    }
}
