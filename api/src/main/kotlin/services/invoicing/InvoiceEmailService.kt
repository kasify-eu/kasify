package eu.kasify.services.invoicing

import eu.kasify.db.InvoiceRequestsRepository
import eu.kasify.db.model.InvoiceKind
import eu.kasify.model.Invoice
import eu.kasify.model.NotificationAttachment
import eu.kasify.model.NotificationAttachmentKind
import eu.kasify.model.NotificationPayload
import eu.kasify.model.NotificationStatus
import eu.kasify.model.NotificationType
import eu.kasify.model.api.InvoiceEmail
import eu.kasify.model.api.requests.EMAIL_REGEX
import eu.kasify.model.api.requests.SendInvoiceEmailRequest
import eu.kasify.model.email.Locale
import eu.kasify.routes.Errors
import eu.kasify.routes.exceptions.BadParamRequestException
import eu.kasify.services.notifications.NotificationService
import java.math.BigDecimal
import java.text.NumberFormat
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Currency
import kotlin.uuid.Uuid
import java.util.Locale as JavaLocale

private val EMAIL = Regex(EMAIL_REGEX)
private const val MAX_EMAIL_LENGTH = 200

/**
 * Emails an issued invoice to the guest, its stored PDF attached (INV-011). Delivery goes through
 * the notifications outbox; replies go to the issuer's email when it has one.
 */
class InvoiceEmailService(
    private val invoiceRequestsRepository: InvoiceRequestsRepository,
    private val notificationService: NotificationService,
) {
    suspend fun send(
        invoice: Invoice,
        request: SendInvoiceEmailRequest,
        userId: Uuid,
    ): InvoiceEmail {
        val email = request.email.trim()
        if (email.length > MAX_EMAIL_LENGTH || !EMAIL.matches(email)) {
            throw BadParamRequestException(Errors.ERROR_INVOICES_INVALID_EMAIL, code = Errors.CODE_INVOICES_INVALID_EMAIL)
        }
        val notification = notificationService.invoiceEmail(email, payload(invoice, request.locale))
        val id = invoiceRequestsRepository.recordEmail(invoice.id, email, request.locale.tag, userId, notification)
        return InvoiceEmail.from(
            eu.kasify.model.InvoiceEmail(
                id = id,
                invoiceId = invoice.id,
                email = email,
                locale = request.locale.tag,
                createdAt = OffsetDateTime.now(ZoneOffset.UTC),
                status = NotificationStatus.Pending,
                lastError = null,
            ),
        )
    }

    private fun payload(
        invoice: Invoice,
        locale: Locale,
    ): NotificationPayload {
        val javaLocale = if (locale == Locale.ES) JavaLocale.forLanguageTag("es-ES") else JavaLocale.UK
        val dates = DateTimeFormatter.ofPattern(if (locale == Locale.ES) "dd/MM/yyyy" else "d MMM yyyy", javaLocale)
        val label =
            when {
                invoice.kind == InvoiceKind.Rectifying && locale == Locale.ES -> "Factura rectificativa"
                invoice.kind == InvoiceKind.Rectifying -> "Corrective invoice"
                locale == Locale.ES -> "Factura"
                else -> "Invoice"
            }
        return NotificationPayload(
            templateKey = NotificationType.InvoiceToGuest.dbValue,
            locale = locale,
            placeholders =
                mapOf(
                    "document_label" to label,
                    "document_label_lower" to label.lowercase(javaLocale),
                    "invoice_number" to invoice.fullNumber,
                    "issue_date" to invoice.issueDate.format(dates),
                    "issuer_name" to invoice.issuer.legalName,
                    "property_name" to invoice.booking.propertyName,
                    "check_in" to invoice.booking.checkIn.format(dates),
                    "check_out" to invoice.booking.checkOut.format(dates),
                    "total" to money(invoice.totalCents, invoice.currency, javaLocale),
                ),
            tags = mapOf("type" to NotificationType.InvoiceToGuest.dbValue, "invoice_id" to invoice.id.toString()),
            replyTo =
                invoice.issuer.email
                    ?.takeIf { EMAIL.matches(it.trim()) }
                    ?.trim(),
            attachments = listOf(NotificationAttachment(NotificationAttachmentKind.InvoicePdf, invoice.id.toString())),
        )
    }

    private fun money(
        cents: Long,
        currency: String,
        locale: JavaLocale,
    ): String =
        NumberFormat
            .getCurrencyInstance(locale)
            .apply { this.currency = Currency.getInstance(currency) }
            .format(BigDecimal.valueOf(cents, 2))
}
