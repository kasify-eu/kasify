package eu.kasify.services

import eu.kasify.db.BookingsRepository
import eu.kasify.db.UsersRepository
import eu.kasify.model.Property
import eu.kasify.model.SesCommunicationOperation
import eu.kasify.model.SesCommunicationType
import eu.kasify.model.SesFailureNextStep
import eu.kasify.services.notifications.NotificationService
import io.github.oshai.kotlinlogging.KotlinLogging
import io.sentry.Sentry
import kotlin.uuid.Uuid

/**
 * Notifies the account owners of the SES failures not covered by [SesCredentialsGuard],
 * [SesPropertyConfigGuard] or [SesBookingRejectedNotifier]: transport failures, terminal estados
 * 2/3/99, rejected anulaciones, and an RH that can't be filed because booking data is missing.
 * Callers fire it on the transition into the failure, not on every retry.
 *
 * [notifyOwners] never throws; a lost notification is escalated to Sentry.
 */
open class SesCommunicationFailedNotifier(
    private val bookingsRepository: BookingsRepository = BookingsRepository(),
    private val usersRepository: UsersRepository = UsersRepository(),
    private val notificationService: NotificationService = SesCredentialsGuard.defaultNotificationService(),
) {
    private val logger = KotlinLogging.logger {}

    /** [errorMessage] is shown to the owner: pass SES's own text or null, never an internal exception message. */
    open suspend fun notifyOwners(
        bookingId: Uuid,
        property: Property,
        type: SesCommunicationType,
        operation: SesCommunicationOperation,
        errorMessage: String?,
        nextStep: SesFailureNextStep,
    ) {
        try {
            retryDb("notifyCommunicationFailed booking=$bookingId", maxAttempts = 3) {
                val booking = bookingsRepository.getBooking(bookingId) ?: error("booking $bookingId not found")
                val owners =
                    usersRepository.getUsersByIds(usersRepository.getUserIdsByAccountId(property.accountId))
                notificationService.enqueueSesCommunicationFailed(
                    booking,
                    property,
                    type,
                    operation,
                    errorMessage,
                    nextStep,
                    owners,
                )
            }
        } catch (e: Exception) {
            logger.error(e) { "Failed-communication notification for booking $bookingId lost" }
            Sentry.captureException(e) { scope ->
                scope.setTag("kind", "ses_communication_failed_notification_lost")
                scope.setTag("account_id", property.accountId.toString())
                scope.setTag("booking_id", bookingId.toString())
            }
        }
    }
}
