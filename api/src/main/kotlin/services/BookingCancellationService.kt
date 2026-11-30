package eu.kasify.services

import eu.kasify.db.BookingAccessCodesRepository
import eu.kasify.db.BookingsRepository
import eu.kasify.db.PropertiesRepository
import eu.kasify.db.TasksRepository
import eu.kasify.db.model.BookingStatus
import eu.kasify.model.Booking
import eu.kasify.model.Property
import eu.kasify.routes.Errors
import eu.kasify.routes.exceptions.ConflictException
import io.github.oshai.kotlinlogging.KotlinLogging
import java.time.LocalDate
import java.time.ZoneId
import kotlin.uuid.Uuid

private val logger = KotlinLogging.logger {}

/**
 * Cancels bookings, on the owner's request (BOOK-004) or because their channel dropped them
 * (BOOK-005), along with what hangs off the stay: pending tasks and smart-lock access codes. SES
 * anulaciones need no step here, the submission job discovers them.
 */
class BookingCancellationService(
    private val bookingsRepository: BookingsRepository,
    private val tasksRepository: TasksRepository,
    private val propertiesRepository: PropertiesRepository,
    private val bookingAccessCodesRepository: BookingAccessCodesRepository,
    private val smartlocksService: SmartlocksService,
    private val bookingService: BookingService,
) {
    /** Codes that couldn't be revoked stay on the booking, so the owner can see and delete them. */
    suspend fun cancelByOwner(
        booking: Booking,
        property: Property,
    ) {
        if (booking.status == BookingStatus.Cancelled) {
            throw ConflictException(Errors.ERROR_BOOKING_ALREADY_CANCELLED, code = Errors.CODE_BOOKING_ALREADY_CANCELLED)
        }
        if (bookingService.isSyncedByChannel(booking)) {
            throw ConflictException(Errors.ERROR_BOOKING_MANAGED_BY_CHANNEL, code = Errors.CODE_BOOKING_MANAGED_BY_CHANNEL)
        }
        // The guests did stay: cancelling would withdraw their SES filing.
        if (booking.to.isBefore(LocalDate.now(ZoneId.of(property.tzone)))) {
            throw ConflictException(Errors.ERROR_BOOKING_CANCEL_ALREADY_ENDED, code = Errors.CODE_BOOKING_ALREADY_COMPLETED)
        }

        cancel(booking)
        revokeAccessCodes(booking.id, property.accountId)
    }

    /** Cancels the booking and its pending tasks. Access codes are revoked separately. */
    suspend fun cancel(booking: Booking) {
        bookingsRepository.cancelBooking(booking.id)
        try {
            tasksRepository.cancelTasksForBooking(booking.id)
        } catch (e: Exception) {
            logger.error(e) { "Failed to cancel the tasks of cancelled booking ${booking.id}" }
        }
    }

    /**
     * Revokes every access code left on cancelled bookings. Run periodically, so a lock that can't be
     * reached is retried until the stay ends instead of leaving a working code behind.
     */
    suspend fun revokeLeftoverAccessCodes() {
        try {
            bookingsRepository.getCancelledBookingsWithAccessCodes().forEach { (bookingId, propertyId) ->
                val property = propertiesRepository.getProperty(propertyId) ?: return@forEach
                revokeAccessCodes(bookingId, property.accountId)
            }
        } catch (e: Exception) {
            logger.error(e) { "Failed to revoke access codes of cancelled bookings" }
        }
    }

    private suspend fun revokeAccessCodes(
        bookingId: Uuid,
        accountId: Uuid,
    ) {
        bookingAccessCodesRepository.getByBookingId(bookingId).forEach { accessCode ->
            try {
                smartlocksService.deleteAccessCode(accessCode, accountId)
            } catch (e: Exception) {
                logger.error(e) { "Failed to revoke access code ${accessCode.id} of cancelled booking $bookingId" }
            }
        }
    }
}
