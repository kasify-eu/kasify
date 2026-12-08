package eu.kasify.db.model

import eu.kasify.model.api.InvoiceBookingSnapshot
import eu.kasify.model.api.InvoiceIssuerSnapshot
import eu.kasify.model.api.InvoiceRecipient
import kotlinx.serialization.json.Json
import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.datetime.timestampWithTimeZone
import org.jetbrains.exposed.v1.javatime.date
import org.jetbrains.exposed.v1.json.jsonb

private val invoiceJson = Json { ignoreUnknownKeys = true }

/** Who issues invoices: several per account, at most one default (INV-001). */
object IssuersTable : Table(name = "issuers") {
    val id = uuid("id").autoGenerate()
    val accountId = reference("account_id", AccountsTable.id)
    val type = dbValueEnumeration("type", "issuer_type", IssuerType.entries)
    val legalName = text("legal_name")
    val taxId = text("tax_id")
    val vatNumber = text("vat_number").nullable()
    val address = text("address")
    val postalCode = text("postal_code")
    val city = text("city")
    val province = text("province").nullable()
    val provinceId = reference("province_id", ProvincesTable.id).nullable()
    val cityId = reference("city_id", CitiesTable.id).nullable()
    val countryId = reference("country_id", CountriesTable.id)
    val taxRegime = dbValueEnumeration("tax_regime", "tax_regime", TaxRegime.entries)
    val email = text("email").nullable()
    val phone = text("phone").nullable()
    val footerText = text("footer_text").nullable()
    val isDefault = bool("is_default")
    val archivedAt = timestampWithTimeZone("archived_at").nullable()
    val createdAt = timestampWithTimeZone("created_at")
    val updatedAt = timestampWithTimeZone("updated_at")

    override val primaryKey = PrimaryKey(id)
}

/** One gapless counter per issuer, kind and year (INV-005). */
object InvoiceSeriesTable : Table(name = "invoice_series") {
    val id = uuid("id").autoGenerate()
    val issuerId = reference("issuer_id", IssuersTable.id)
    val kind = dbValueEnumeration("kind", "invoice_kind", InvoiceKind.entries)
    val year = integer("year")
    val prefix = text("prefix")
    val nextNumber = integer("next_number")

    override val primaryKey = PrimaryKey(id)
}

/** An issued invoice. Insert-only: a trigger rejects any change (INV-006). */
object InvoicesTable : Table(name = "invoices") {
    val id = uuid("id").autoGenerate()
    val issuerId = reference("issuer_id", IssuersTable.id)
    val bookingId = reference("booking_id", BookingsTable.id)
    val propertyId = reference("property_id", PropertiesTable.id)
    val seriesId = reference("series_id", InvoiceSeriesTable.id)
    val number = integer("number")
    val fullNumber = text("full_number")
    val kind = dbValueEnumeration("kind", "invoice_kind", InvoiceKind.entries)
    val type = dbValueEnumeration("type", "invoice_type", InvoiceType.entries)
    val rectifiesInvoiceId = uuid("rectifies_invoice_id").nullable()
    val rectificationReason =
        dbValueEnumeration("rectification_reason", "rectification_reason", RectificationReason.entries).nullable()
    val rectificationNote = text("rectification_note").nullable()
    val issueDate = date("issue_date")
    val operationDate = date("operation_date")
    val issuedAt = timestampWithTimeZone("issued_at")
    val issuedBy = reference("issued_by", UsersTable.id)
    val currency = char("currency", length = 3)
    val baseCents = long("base_cents")
    val taxCents = long("tax_cents")
    val totalCents = long("total_cents")
    val issuerSnapshot =
        jsonb<InvoiceIssuerSnapshot>(
            name = "issuer_snapshot",
            serialize = { invoiceJson.encodeToString(InvoiceIssuerSnapshot.serializer(), it) },
            deserialize = { invoiceJson.decodeFromString(InvoiceIssuerSnapshot.serializer(), it) },
        )
    val recipientSnapshot =
        jsonb<InvoiceRecipient>(
            name = "recipient_snapshot",
            serialize = { invoiceJson.encodeToString(InvoiceRecipient.serializer(), it) },
            deserialize = { invoiceJson.decodeFromString(InvoiceRecipient.serializer(), it) },
        ).nullable()
    val bookingSnapshot =
        jsonb<InvoiceBookingSnapshot>(
            name = "booking_snapshot",
            serialize = { invoiceJson.encodeToString(InvoiceBookingSnapshot.serializer(), it) },
            deserialize = { invoiceJson.decodeFromString(InvoiceBookingSnapshot.serializer(), it) },
        )
    val notes = text("notes").nullable()
    val exemptionNote = text("exemption_note").nullable()
    val pdfKey = text("pdf_key")
    val pdfSha256 = char("pdf_sha256", length = 64)
    val pdfSizeBytes = integer("pdf_size_bytes")
    val previousInvoiceId = uuid("previous_invoice_id").nullable()
    val hash = text("hash").nullable()
    val aeatStatus = text("aeat_status").nullable()
    val createdAt = timestampWithTimeZone("created_at")

    override val primaryKey = PrimaryKey(id)
}

/** The lines of an invoice: a copy of the charge lines, or what a rectifying invoice cancels and adds. */
object InvoiceLinesTable : Table(name = "invoice_lines") {
    val id = uuid("id").autoGenerate()
    val invoiceId = reference("invoice_id", InvoicesTable.id)
    val position = integer("position")
    val lineSource = dbValueEnumeration("source", "invoice_line_source", InvoiceLineSource.entries)
    val type = dbValueEnumeration("type", "booking_line_type", BookingLineType.entries)
    val description = text("description").nullable()
    val amountCents = long("amount_cents")
    val quantity = integer("quantity")
    val unitPriceCents = long("unit_price_cents")
    val priceIncludesTax = bool("price_includes_tax")
    val treatment = dbValueEnumeration("treatment", "tax_treatment", TaxTreatment.entries)
    val exemptionReason =
        dbValueEnumeration("exemption_reason", "tax_exemption_reason", TaxExemptionReason.entries).nullable()
    val taxCategory = dbValueEnumeration("tax_category", "tax_category", TaxCategory.entries)
    val taxRegime = dbValueEnumeration("tax_regime", "tax_regime", TaxRegime.entries).nullable()
    val taxRate = decimal("tax_rate", precision = 5, scale = 2)
    val baseCents = long("base_cents")
    val taxCents = long("tax_cents")

    override val primaryKey = PrimaryKey(id)
}
