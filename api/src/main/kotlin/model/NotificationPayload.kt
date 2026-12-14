package eu.kasify.model

import eu.kasify.model.email.Locale
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * Channel-agnostic rendering inputs for a notification, serialized into the `notifications.payload`
 * JSONB column. Stores the data needed to render the message (not the rendered text) so templates
 * can change without re-enqueueing, and so each channel can render the same inputs differently
 * (HTML email vs plain-text Telegram).
 *
 * [templateKey] selects the template family (e.g. `invitation`, `member_joined`) under
 * `resources/email/` and `resources/telegram/`; [placeholders] fill the `{{token}}` slots.
 * [tags] are optional channel-side categorization hints (e.g. Resend tags).
 */
@Serializable
data class NotificationPayload(
    val templateKey: String,
    val locale: Locale,
    val placeholders: Map<String, String>,
    val tags: Map<String, String> = emptyMap(),
    // Email only: where replies go (e.g. the issuer of an emailed invoice).
    val replyTo: String? = null,
    // Email only: files loaded when the email is sent (never stored in the payload).
    val attachments: List<NotificationAttachment> = emptyList(),
)

/** A file to attach, by reference: the channel loads it when sending. */
@Serializable
data class NotificationAttachment(
    val kind: NotificationAttachmentKind,
    val id: String,
)

@Serializable
enum class NotificationAttachmentKind {
    // The stored PDF of an invoice; `id` is the invoice id.
    @SerialName("invoice_pdf")
    InvoicePdf,
}
