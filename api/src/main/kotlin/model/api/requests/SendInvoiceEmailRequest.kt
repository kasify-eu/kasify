package eu.kasify.model.api.requests

import eu.kasify.model.email.Locale
import kotlinx.serialization.Serializable

/** `POST /v1/invoices/{id}/emails` (INV-011). */
@Serializable
data class SendInvoiceEmailRequest(
    val email: String,
    // Language of the email; the PDF is bilingual either way.
    val locale: Locale = Locale.ES,
)
