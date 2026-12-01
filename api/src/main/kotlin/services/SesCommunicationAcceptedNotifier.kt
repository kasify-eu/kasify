package eu.kasify.services

import eu.kasify.db.BookingsRepository
import eu.kasify.db.UsersRepository
import eu.kasify.model.Property
import eu.kasify.model.SesCommunication
import eu.kasify.model.SesCommunicationOperation
import eu.kasify.services.notifications.NotificationService
import io.github.oshai.kotlinlogging.KotlinLogging
import io.sentry.Sentry

/**
 * Notifies the account owners that SES accepted (registered) a booking's PV or RH alta. Shared by
 * the scheduled poll job and the manual poll, which call it only when
 * [eu.kasify.db.SesCommunicationsRepository.markPolled] reports the transition into `accepted`, so
 * each registration is announced once. Anulaciones are ignored.
 *
 * [notifyOwners] never throws — a notification failure must not abort the poll — but a lost
 * notification is escalated to Sentry.
 */
open class SesCommunicationAcceptedNotifier(
    private val bookingsRepository: BookingsRepository = BookingsRepository(),
    private val usersRepository: UsersRepository = UsersRepository(),
    private val notificationService: NotificationService = SesCredentialsGuard.defaultNotificationService(),
) {
    private val logger = KotlinLogging.logger {}

    open suspend fun notifyOwners(
        comm: SesCommunication,
        property: Property,
        codigoComunicacion: String?,
    ) {
        if (comm.operation != SesCommunicationOperation.Alta) return
        try {
            retryDb("notifyCommunicationAccepted comm=${comm.id}", maxAttempts = 3) {
                val booking =
                    bookingsRepository.getBooking(comm.bookingId)
                        ?: error("booking ${comm.bookingId} not found")
                val owners =
                    usersRepository.getUsersByIds(usersRepository.getUserIdsByAccountId(property.accountId))
                notificationService.enqueueSesCommunicationAccepted(
                    booking,
                    property,
                    comm.communicationType,
                    codigoComunicacion ?: comm.codigoComunicacion,
                    owners,
                )
            }
        } catch (e: Exception) {
            logger.error(e) { "Accepted notification for SES communication ${comm.id} lost" }
            Sentry.captureException(e) { scope ->
                scope.setTag("kind", "ses_communication_accepted_notification_lost")
                scope.setTag("account_id", property.accountId.toString())
                scope.setTag("booking_id", comm.bookingId.toString())
            }
        }
    }
}
