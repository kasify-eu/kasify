package eu.kasify.db.model

import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.datetime.timestampWithTimeZone
import org.jetbrains.exposed.v1.javatime.date

/**
 * Charges header of a booking (at most one). Totals are the sum of [BookingChargeLinesTable].
 * Kept out of `bookings` so saving charges never bumps `bookings.updated_at`, the SES retry
 * watermark.
 */
object BookingChargesTable : Table(name = "booking_charges") {
    val bookingId = reference("booking_id", BookingsTable.id)
    val currency = char("currency", length = 3)
    val totalCents = long("total_cents")
    val baseCents = long("base_cents")
    val taxCents = long("tax_cents")
    val taxPointDate = date("tax_point_date")
    val taxPointDateOverridden = bool("tax_point_date_overridden").default(false)
    val platformCommissionCents = long("platform_commission_cents").nullable()
    val lockedAt = timestampWithTimeZone("locked_at").nullable()
    val updatedBy = reference("updated_by", UsersTable.id)
    val createdAt = timestampWithTimeZone("created_at")
    val updatedAt = timestampWithTimeZone("updated_at")

    override val primaryKey = PrimaryKey(bookingId)
}

/** Charge lines: each with its treatment, category and a snapshot of the rate applied. */
object BookingChargeLinesTable : Table(name = "booking_charge_lines") {
    val id = uuid("id").autoGenerate()
    val bookingId = reference("booking_id", BookingChargesTable.bookingId)
    val position = integer("position")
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
    val overridden = bool("overridden").default(false)
    val taxRateId = reference("tax_rate_id", TaxRatesTable.id).nullable()
    val taxRegime = dbValueEnumeration("tax_regime", "tax_regime", TaxRegime.entries).nullable()
    val taxRate = decimal("tax_rate", precision = 5, scale = 2)
    val baseCents = long("base_cents")
    val taxCents = long("tax_cents")

    override val primaryKey = PrimaryKey(id)
}
