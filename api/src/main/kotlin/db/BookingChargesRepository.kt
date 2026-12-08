package eu.kasify.db

import eu.kasify.db.model.BookingChargeLinesTable
import eu.kasify.db.model.BookingChargesTable
import eu.kasify.db.model.BookingsTable
import eu.kasify.db.model.CalendarEventsTable
import eu.kasify.db.model.PropertiesTable
import eu.kasify.model.BookingChargeLine
import eu.kasify.model.BookingCharges
import eu.kasify.model.RevenueBooking
import eu.kasify.model.RevenueBookingCandidate
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.between
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.core.innerJoin
import org.jetbrains.exposed.v1.core.isNull
import org.jetbrains.exposed.v1.jdbc.batchInsert
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import org.jetbrains.exposed.v1.jdbc.upsert
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import kotlin.uuid.Uuid

/**
 * Booking charges: header (`booking_charges`) + lines (`booking_charge_lines`). Never touches
 * `bookings.updated_at`, the SES retry watermark (CHG-001).
 */
open class BookingChargesRepository {
    private companion object {
        // Keeps `IN (...)` lists well under Postgres' bind-parameter limit.
        const val IN_LIST_CHUNK = 1000
    }

    /** Header and lines of a booking, or null when it has no charges. */
    open suspend fun get(bookingId: Uuid): BookingCharges? = dbQuery { load(bookingId) }

    /** Headers only (no lines) of several bookings, in one query: for booking lists. */
    open suspend fun getHeaders(bookingIds: Collection<Uuid>): Map<Uuid, BookingCharges> {
        if (bookingIds.isEmpty()) return emptyMap()
        return dbQuery {
            BookingChargesTable
                .selectAll()
                .where { BookingChargesTable.bookingId inList bookingIds }
                .associate { it[BookingChargesTable.bookingId] to BookingCharges.from(it) }
        }
    }

    /**
     * Creates or replaces the header and all the lines of a booking in one transaction. Line ids
     * aren't kept across saves. `created_at` is kept on replace.
     */
    open suspend fun replace(charges: BookingCharges): BookingCharges = dbQuery { replaceInTransaction(charges) }

    /** [replace] inside the caller's transaction (issuing a rectifying invoice, INV-007). */
    fun replaceInTransaction(charges: BookingCharges): BookingCharges {
        run {
            val now = OffsetDateTime.now(ZoneOffset.UTC)
            BookingChargesTable.upsert(
                BookingChargesTable.bookingId,
                onUpdateExclude = listOf(BookingChargesTable.createdAt),
            ) {
                it[bookingId] = charges.bookingId
                it[currency] = charges.currency
                it[totalCents] = charges.totalCents
                it[baseCents] = charges.baseCents
                it[taxCents] = charges.taxCents
                it[taxPointDate] = charges.taxPointDate
                it[taxPointDateOverridden] = charges.taxPointDateOverridden
                it[platformCommissionCents] = charges.platformCommissionCents
                it[lockedAt] = charges.lockedAt
                it[updatedBy] = requireNotNull(charges.updatedBy) { "updatedBy is required" }
                it[createdAt] = now
                it[updatedAt] = now
            }
            BookingChargeLinesTable.deleteWhere { BookingChargeLinesTable.bookingId eq charges.bookingId }
            BookingChargeLinesTable.batchInsert(charges.lines, shouldReturnGeneratedValues = false) { line ->
                this[BookingChargeLinesTable.bookingId] = charges.bookingId
                this[BookingChargeLinesTable.position] = line.position
                this[BookingChargeLinesTable.type] = line.type
                this[BookingChargeLinesTable.description] = line.description
                this[BookingChargeLinesTable.amountCents] = line.amountCents
                this[BookingChargeLinesTable.quantity] = line.quantity
                this[BookingChargeLinesTable.unitPriceCents] = line.unitPriceCents
                this[BookingChargeLinesTable.priceIncludesTax] = line.priceIncludesTax
                this[BookingChargeLinesTable.treatment] = line.treatment
                this[BookingChargeLinesTable.exemptionReason] = line.exemptionReason
                this[BookingChargeLinesTable.taxCategory] = line.taxCategory
                this[BookingChargeLinesTable.overridden] = line.overridden
                this[BookingChargeLinesTable.taxRateId] = line.taxRateId
                this[BookingChargeLinesTable.taxRegime] = line.taxRegime
                this[BookingChargeLinesTable.taxRate] = line.taxRate
                this[BookingChargeLinesTable.baseCents] = line.baseCents
                this[BookingChargeLinesTable.taxCents] = line.taxCents
            }
        }
        return checkNotNull(load(charges.bookingId))
    }

    /**
     * Locks a booking's charges inside the caller's transaction, when an invoice is issued
     * (INV-006). Returns false when the booking has no charges.
     */
    fun lockInTransaction(
        bookingId: Uuid,
        at: OffsetDateTime,
    ): Boolean =
        BookingChargesTable.update({ BookingChargesTable.bookingId eq bookingId }) {
            it[lockedAt] = at
        } > 0

    /** The charges of a booking, read inside the caller's transaction. */
    fun getInTransaction(bookingId: Uuid): BookingCharges? = load(bookingId)

    /** Deletes the header and, by cascade, the lines. False when the booking had no charges. */
    open suspend fun delete(bookingId: Uuid): Boolean = dbQuery { BookingChargesTable.deleteWhere { BookingChargesTable.bookingId eq bookingId } > 0 }

    /**
     * Charges with a tax point date in [from, to] of the properties of [accountId] (optionally one
     * property), with their lines and booking status: input of the revenue report. Deleted
     * properties are included: what was charged in a period is declared even if the property is
     * gone by the time of the report.
     */
    open suspend fun listForRevenue(
        accountId: Uuid,
        propertyId: Uuid?,
        from: LocalDate,
        to: LocalDate,
    ): List<RevenueBooking> =
        dbQuery {
            val headers =
                BookingChargesTable
                    .innerJoin(BookingsTable, { BookingChargesTable.bookingId }, { BookingsTable.id })
                    .innerJoin(PropertiesTable, { BookingsTable.propertyId }, { PropertiesTable.id })
                    .selectAll()
                    .where {
                        ownedProperties(accountId, propertyId, includeDeleted = true) and
                            (BookingChargesTable.taxPointDate.between(from, to))
                    }.map { row -> row[BookingsTable.status] to BookingCharges.from(row) }
            val linesByBooking = linesOf(headers.map { it.second.bookingId })
            headers.map { (status, header) ->
                RevenueBooking(status = status, charges = header.copy(lines = linesByBooking[header.bookingId].orEmpty()))
            }
        }

    /**
     * Bookings of [accountId]'s properties whose stay may start in [from, to] (a day of margin on
     * each side for time zones; the caller filters on the local date), with whether they have
     * charges: to count the bookings still missing them.
     */
    open suspend fun listRevenueCandidates(
        accountId: Uuid,
        propertyId: Uuid?,
        from: LocalDate,
        to: LocalDate,
    ): List<RevenueBookingCandidate> =
        dbQuery {
            val rows =
                BookingsTable
                    .innerJoin(CalendarEventsTable, { BookingsTable.calendarEventId }, { CalendarEventsTable.id })
                    .innerJoin(PropertiesTable, { BookingsTable.propertyId }, { PropertiesTable.id })
                    .selectAll()
                    .where {
                        ownedProperties(accountId, propertyId) and
                            CalendarEventsTable.from.between(
                                from.minusDays(1).atStartOfDay().atOffset(ZoneOffset.UTC),
                                to.plusDays(2).atStartOfDay().atOffset(ZoneOffset.UTC),
                            )
                    }.toList()
            // Only the candidates' charges, not every charged booking of the account.
            val charged =
                rows.map { it[BookingsTable.id] }.chunked(IN_LIST_CHUNK).flatMapTo(mutableSetOf()) { ids ->
                    BookingChargesTable
                        .select(BookingChargesTable.bookingId)
                        .where { BookingChargesTable.bookingId inList ids }
                        .map { it[BookingChargesTable.bookingId] }
                }
            rows.map { row ->
                RevenueBookingCandidate(
                    bookingId = row[BookingsTable.id],
                    channel = row[BookingsTable.channel],
                    status = row[BookingsTable.status],
                    checkIn =
                        row[CalendarEventsTable.from]
                            .atZoneSameInstant(ZoneId.of(row[PropertiesTable.tzone]))
                            .toLocalDate(),
                    hasCharges = row[BookingsTable.id] in charged,
                )
            }
        }

    private fun ownedProperties(
        accountId: Uuid,
        propertyId: Uuid?,
        includeDeleted: Boolean = false,
    ): Op<Boolean> =
        (PropertiesTable.accountId eq accountId) and
            (if (includeDeleted) Op.TRUE else PropertiesTable.deletedAt.isNull()) and
            (propertyId?.let { PropertiesTable.id eq it } ?: Op.TRUE)

    private fun load(bookingId: Uuid): BookingCharges? {
        val header =
            BookingChargesTable
                .selectAll()
                .where { BookingChargesTable.bookingId eq bookingId }
                .singleOrNull() ?: return null
        return BookingCharges.from(header, linesOf(listOf(bookingId))[bookingId].orEmpty())
    }

    private fun linesOf(bookingIds: List<Uuid>): Map<Uuid, List<BookingChargeLine>> {
        if (bookingIds.isEmpty()) return emptyMap()
        return BookingChargeLinesTable
            .selectAll()
            .where { BookingChargeLinesTable.bookingId inList bookingIds }
            .orderBy(BookingChargeLinesTable.position to SortOrder.ASC)
            .groupBy({ it[BookingChargeLinesTable.bookingId] }, { BookingChargeLine.from(it) })
    }
}
