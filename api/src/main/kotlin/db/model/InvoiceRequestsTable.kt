package eu.kasify.db.model

import eu.kasify.model.api.RecipientKind
import eu.kasify.model.api.TaxIdType
import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.datetime.timestampWithTimeZone

/** The guest's invoice details asked at check-in, one per booking (INV-010). */
object BookingInvoiceRequestsTable : Table(name = "booking_invoice_requests") {
    val bookingId = reference("booking_id", BookingsTable.id)
    val choice = dbValueEnumeration("choice", "invoice_request_choice", InvoiceRequestChoice.entries)
    val guestId = uuid("guest_id").nullable()

    // The recipient typed by the guest, for `other`.
    val recipientKind = dbValueEnumeration("recipient_kind", "recipient_kind", RecipientKind.entries).nullable()
    val recipientName = text("recipient_name").nullable()
    val recipientTaxIdType = dbValueEnumeration("recipient_tax_id_type", "tax_id_type", TaxIdType.entries).nullable()
    val recipientTaxIdNumber = text("recipient_tax_id_number").nullable()
    val recipientTaxIdCountry = char("recipient_tax_id_country", 2).nullable()
    val recipientAddress = text("recipient_address").nullable()
    val recipientPostalCode = text("recipient_postal_code").nullable()
    val recipientCity = text("recipient_city").nullable()
    val recipientProvince = text("recipient_province").nullable()
    val recipientCountry = char("recipient_country", 2).nullable()

    val email = text("email").nullable()
    val createdAt = timestampWithTimeZone("created_at")

    override val primaryKey = PrimaryKey(bookingId)
}

/** Each time an invoice is emailed (INV-011). Delivery status lives in `notifications`. */
object InvoiceEmailsTable : Table(name = "invoice_emails") {
    val id = uuid("id").autoGenerate()
    val invoiceId = reference("invoice_id", InvoicesTable.id)
    val email = text("email")
    val locale = varchar("locale", length = 5)
    val sentBy = uuid("sent_by").nullable()
    val notificationGroupId = uuid("notification_group_id")
    val createdAt = timestampWithTimeZone("created_at")

    override val primaryKey = PrimaryKey(id)
}
