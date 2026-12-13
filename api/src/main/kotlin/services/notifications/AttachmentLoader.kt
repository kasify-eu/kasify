package eu.kasify.services.notifications

import eu.kasify.model.NotificationAttachment
import eu.kasify.model.email.EmailAttachment
import org.koin.core.context.GlobalContext

/** Loads the files a notification references, when the email is sent. */
fun interface AttachmentLoader {
    suspend fun load(attachment: NotificationAttachment): EmailAttachment
}

/**
 * The [AttachmentLoader] registered in Koin, looked up on each use: the dispatch job builds its
 * channels outside Koin, before or after the application starts.
 */
object KoinAttachmentLoader : AttachmentLoader {
    override suspend fun load(attachment: NotificationAttachment): EmailAttachment {
        val loader =
            GlobalContext.getOrNull()?.getOrNull<AttachmentLoader>()
                ?: throw NotificationDeliveryException("No attachment loader available")
        return loader.load(attachment)
    }
}
