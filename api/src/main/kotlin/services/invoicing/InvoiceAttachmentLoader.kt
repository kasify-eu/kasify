package eu.kasify.services.invoicing

import eu.kasify.db.InvoicesRepository
import eu.kasify.model.NotificationAttachment
import eu.kasify.model.NotificationAttachmentKind
import eu.kasify.model.email.EmailAttachment
import eu.kasify.services.notifications.AttachmentLoader
import eu.kasify.services.notifications.NotificationDeliveryException
import kotlin.uuid.Uuid

/** Attaches the stored PDF of an emailed invoice (INV-011), checked against its SHA-256. */
class InvoiceAttachmentLoader(
    private val invoicesRepository: InvoicesRepository,
    private val invoiceService: InvoiceService,
) : AttachmentLoader {
    override suspend fun load(attachment: NotificationAttachment): EmailAttachment =
        when (attachment.kind) {
            NotificationAttachmentKind.InvoicePdf -> {
                val id =
                    runCatching { Uuid.parse(attachment.id) }.getOrNull()
                        ?: throw NotificationDeliveryException("Invalid invoice id ${attachment.id}", retryable = false)
                val invoice =
                    invoicesRepository.get(id)
                        ?: throw NotificationDeliveryException("Invoice $id not found", retryable = false)
                // A missing or altered file fails here and is retried: storage may be down.
                EmailAttachment("${invoice.fullNumber}.pdf", "application/pdf", invoiceService.pdf(invoice))
            }
        }
}
