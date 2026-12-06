package eu.kasify.services

import eu.kasify.db.BookingsRepository
import eu.kasify.db.PropertiesRepository
import eu.kasify.db.TasksRepository
import eu.kasify.db.model.BookingStatus
import eu.kasify.model.Booking
import eu.kasify.model.ChannelBookingUpdate
import eu.kasify.utils.createLocalTimeUtc
import io.github.oshai.kotlinlogging.KotlinLogging
import java.time.temporal.ChronoUnit

private val logger = KotlinLogging.logger {}

/**
 * Applies a channel's changes to an imported booking (BOOK-005) and carries moved dates and
 * reconfirmations over to what hangs off the stay: smart-lock access codes, the cleaning task and
 * the booking's charges (CHG-007).
 *
 * The carry-over is best-effort: the booking is already saved, so a failure is logged and never
 * aborts the sync.
 */
class ChannelBookingService(
    private val bookingsRepository: BookingsRepository,
    private val tasksRepository: TasksRepository,
    private val propertiesRepository: PropertiesRepository,
    private val smartlocksService: SmartlocksService,
    private val chargesService: BookingChargesService = BookingChargesService(bookingsRepository = bookingsRepository),
) {
    suspend fun applyUpdate(
        existing: Booking,
        update: ChannelBookingUpdate,
    ) {
        // Before the update: it clears the cancelled_at the restore relies on.
        if (existing.status == BookingStatus.Cancelled && update.status == BookingStatus.Confirmed) restoreTasks(existing)
        bookingsRepository.applyChannelUpdate(existing.id, update)

        if (existing.to != update.to) moveCleaningTasks(existing, update)
        if (existing.from != update.from || existing.to != update.to) {
            moveAccessCodes(existing, update)
            // Best-effort inside the service: a failure is logged, never thrown.
            chargesService.recalculateAfterDateChange(existing.id)
        }
    }

    private suspend fun restoreTasks(booking: Booking) {
        try {
            tasksRepository.restoreTasksCancelledWithBooking(booking.id)
        } catch (e: Exception) {
            logger.error(e) { "Failed to restore the tasks of reconfirmed booking ${booking.id}" }
        }
    }

    /**
     * Shifts cleanings by as many days as the check-out moved, so a time or an extra day the owner
     * chose is kept. Left alone: cleanings already started or done, and those before the check-out
     * (mid-stay cleanings don't depend on it).
     */
    private suspend fun moveCleaningTasks(
        existing: Booking,
        update: ChannelBookingUpdate,
    ) {
        val days = ChronoUnit.DAYS.between(existing.to, update.to)
        try {
            tasksRepository
                .getPendingCleaningTasksByBookingId(existing.id)
                .filter { !it.from.toLocalDate().isBefore(existing.to) }
                .forEach { tasksRepository.updateSchedule(it.id, it.from.plusDays(days), it.to.plusDays(days)) }
        } catch (e: Exception) {
            logger.error(e) { "Failed to move the cleaning tasks of booking ${existing.id} after a channel date change" }
        }
    }

    private suspend fun moveAccessCodes(
        existing: Booking,
        update: ChannelBookingUpdate,
    ) {
        try {
            val property = propertiesRepository.getProperty(existing.propertyId) ?: return
            smartlocksService.updateAccessCodeDatesForBooking(
                bookingId = existing.id,
                accountId = property.accountId,
                // The stay keeps its local times: see BookingsRepository.applyChannelUpdate.
                fromUtc = createLocalTimeUtc(update.from, existing.checkinTime, property.tzone),
                toUtc = createLocalTimeUtc(update.to, existing.checkoutTime, property.tzone),
            )
        } catch (e: Exception) {
            logger.error(e) { "Failed to move the access codes of booking ${existing.id} after a channel date change" }
        }
    }
}
