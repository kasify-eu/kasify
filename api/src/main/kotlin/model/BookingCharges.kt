package eu.kasify.model

import eu.kasify.db.model.BookingChargeLinesTable
import eu.kasify.db.model.BookingChargesTable
import eu.kasify.db.model.BookingLineType
import eu.kasify.db.model.TaxCategory
import eu.kasify.db.model.TaxExemptionReason
import eu.kasify.db.model.TaxRegime
import eu.kasify.db.model.TaxTreatment
import org.jetbrains.exposed.v1.core.ResultRow
import java.math.BigDecimal
import java.time.LocalDate
import java.time.OffsetDateTime
import kotlin.uuid.Uuid

/** What a guest was charged for a booking: header with totals plus the lines (see CHG-001). */
data class BookingCharges(
    val bookingId: Uuid,
    val currency: String,
    val totalCents: Long,
    val baseCents: Long,
    val taxCents: Long,
    val taxPointDate: LocalDate,
    val taxPointDateOverridden: Boolean,
    val platformCommissionCents: Long?,
    val lockedAt: OffsetDateTime?,
    val updatedBy: Uuid?,
    val createdAt: OffsetDateTime?,
    val updatedAt: OffsetDateTime?,
    // Empty when only the header was loaded (booking lists).
    val lines: List<BookingChargeLine> = emptyList(),
) {
    val isLocked: Boolean get() = lockedAt != null

    companion object {
        fun from(
            row: ResultRow,
            lines: List<BookingChargeLine> = emptyList(),
        ): BookingCharges =
            BookingCharges(
                bookingId = row[BookingChargesTable.bookingId],
                currency = row[BookingChargesTable.currency],
                totalCents = row[BookingChargesTable.totalCents],
                baseCents = row[BookingChargesTable.baseCents],
                taxCents = row[BookingChargesTable.taxCents],
                taxPointDate = row[BookingChargesTable.taxPointDate],
                taxPointDateOverridden = row[BookingChargesTable.taxPointDateOverridden],
                platformCommissionCents = row[BookingChargesTable.platformCommissionCents],
                lockedAt = row[BookingChargesTable.lockedAt],
                updatedBy = row[BookingChargesTable.updatedBy],
                createdAt = row[BookingChargesTable.createdAt],
                updatedAt = row[BookingChargesTable.updatedAt],
                lines = lines,
            )
    }
}

/** A charge line with the tax decision and a snapshot of the rate applied. */
data class BookingChargeLine(
    val position: Int,
    val type: BookingLineType,
    val description: String?,
    // The line total, tax included.
    val amountCents: Long,
    // As entered: quantity × unitPriceCents is the amount (VAT included) or the base (VAT on top).
    val quantity: Int,
    val unitPriceCents: Long,
    val priceIncludesTax: Boolean,
    val treatment: TaxTreatment,
    val exemptionReason: TaxExemptionReason?,
    val taxCategory: TaxCategory,
    // The owner chose the treatment by hand; recalculation keeps it.
    val overridden: Boolean,
    val taxRateId: Uuid?,
    val taxRegime: TaxRegime?,
    val taxRate: BigDecimal,
    val baseCents: Long,
    val taxCents: Long,
) {
    companion object {
        fun from(row: ResultRow): BookingChargeLine =
            BookingChargeLine(
                position = row[BookingChargeLinesTable.position],
                type = row[BookingChargeLinesTable.type],
                description = row[BookingChargeLinesTable.description],
                amountCents = row[BookingChargeLinesTable.amountCents],
                quantity = row[BookingChargeLinesTable.quantity],
                unitPriceCents = row[BookingChargeLinesTable.unitPriceCents],
                priceIncludesTax = row[BookingChargeLinesTable.priceIncludesTax],
                treatment = row[BookingChargeLinesTable.treatment],
                exemptionReason = row[BookingChargeLinesTable.exemptionReason],
                taxCategory = row[BookingChargeLinesTable.taxCategory],
                overridden = row[BookingChargeLinesTable.overridden],
                taxRateId = row[BookingChargeLinesTable.taxRateId],
                taxRegime = row[BookingChargeLinesTable.taxRegime],
                taxRate = row[BookingChargeLinesTable.taxRate],
                baseCents = row[BookingChargeLinesTable.baseCents],
                taxCents = row[BookingChargeLinesTable.taxCents],
            )
    }
}

/** Charges of a booking with its status, for the revenue report. */
data class RevenueBooking(
    val status: eu.kasify.db.model.BookingStatus,
    val charges: BookingCharges,
)

/** A booking that may need charges, for the revenue report's `missing_charges` count. */
data class RevenueBookingCandidate(
    val bookingId: Uuid,
    val channel: eu.kasify.db.model.BookingChannel,
    val status: eu.kasify.db.model.BookingStatus,
    val checkIn: LocalDate,
    val hasCharges: Boolean,
)
