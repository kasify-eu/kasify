package eu.kasify.model

import eu.kasify.db.model.InvoiceRequestChoice
import eu.kasify.model.api.InvoiceRecipient
import java.time.OffsetDateTime
import kotlin.uuid.Uuid

/** The guest's invoice details asked at check-in (INV-010). */
data class InvoiceRequest(
    val bookingId: Uuid,
    val choice: InvoiceRequestChoice,
    // The guest who answered, for [InvoiceRequestChoice.Guest].
    val guestId: Uuid?,
    // Typed by the guest, for [InvoiceRequestChoice.Other].
    val recipient: InvoiceRecipient?,
    val email: String?,
    val createdAt: OffsetDateTime,
)

/** An invoice emailed to someone (INV-011), with the delivery status of its notification. */
data class InvoiceEmail(
    val id: Uuid,
    val invoiceId: Uuid,
    val email: String,
    val locale: String,
    val createdAt: OffsetDateTime,
    // Null when the outbox row is gone (it never is today).
    val status: NotificationStatus?,
    val lastError: String?,
)
