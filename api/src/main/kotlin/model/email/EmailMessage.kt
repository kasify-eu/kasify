package eu.kasify.model.email

data class EmailMessage(
    val to: String,
    val from: String,
    val subject: String,
    val html: String,
    val text: String,
    val tags: Map<String, String> = emptyMap(),
    // Where replies go (e.g. the issuer of an emailed invoice); null: the sender.
    val replyTo: String? = null,
    val attachments: List<EmailAttachment> = emptyList(),
)

/** A file attached to an email. */
class EmailAttachment(
    val fileName: String,
    val contentType: String,
    val bytes: ByteArray,
)
