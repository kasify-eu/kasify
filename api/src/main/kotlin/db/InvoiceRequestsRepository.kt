package eu.kasify.db

import eu.kasify.db.model.BookingInvoiceRequestsTable
import eu.kasify.db.model.InvoiceEmailsTable
import eu.kasify.db.model.InvoiceRequestChoice
import eu.kasify.db.model.NotificationsTable
import eu.kasify.model.InvoiceEmail
import eu.kasify.model.InvoiceRequest
import eu.kasify.model.NotificationChannelType
import eu.kasify.model.api.InvoiceRecipient
import eu.kasify.model.api.TaxId
import org.jetbrains.exposed.v1.core.JoinType
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.insertIgnore
import org.jetbrains.exposed.v1.jdbc.selectAll
import java.time.OffsetDateTime
import java.time.ZoneOffset
import kotlin.uuid.Uuid

/** The guest's invoice details asked at check-in (INV-010) and the invoices emailed (INV-011). */
class InvoiceRequestsRepository {
    suspend fun get(bookingId: Uuid): InvoiceRequest? =
        dbQuery {
            BookingInvoiceRequestsTable
                .selectAll()
                .where { BookingInvoiceRequestsTable.bookingId eq bookingId }
                .singleOrNull()
                ?.let(::toRequest)
        }

    /** Saves the booking's answer. The first one wins: returns false when there was one already. */
    suspend fun saveIfAbsent(
        bookingId: Uuid,
        choice: InvoiceRequestChoice,
        guestId: Uuid?,
        recipient: InvoiceRecipient?,
        email: String?,
    ): Boolean =
        dbQuery {
            BookingInvoiceRequestsTable
                .insertIgnore {
                    it[BookingInvoiceRequestsTable.bookingId] = bookingId
                    it[BookingInvoiceRequestsTable.choice] = choice
                    it[BookingInvoiceRequestsTable.guestId] = guestId
                    it[BookingInvoiceRequestsTable.recipientKind] = recipient?.kind
                    it[BookingInvoiceRequestsTable.recipientName] = recipient?.name
                    it[BookingInvoiceRequestsTable.recipientTaxIdType] = recipient?.taxId?.type
                    it[BookingInvoiceRequestsTable.recipientTaxIdNumber] = recipient?.taxId?.number
                    it[BookingInvoiceRequestsTable.recipientTaxIdCountry] = recipient?.taxId?.country
                    it[BookingInvoiceRequestsTable.recipientAddress] = recipient?.address
                    it[BookingInvoiceRequestsTable.recipientPostalCode] = recipient?.postalCode
                    it[BookingInvoiceRequestsTable.recipientCity] = recipient?.city
                    it[BookingInvoiceRequestsTable.recipientProvince] = recipient?.province
                    it[BookingInvoiceRequestsTable.recipientCountry] = recipient?.country
                    it[BookingInvoiceRequestsTable.email] = email
                    it[BookingInvoiceRequestsTable.createdAt] = OffsetDateTime.now(ZoneOffset.UTC)
                }.insertedCount > 0
        }

    /**
     * Records an invoice emailed to [email] and enqueues its [notification], in one transaction: the
     * email goes out only when it is recorded, and a failure leaves neither behind.
     */
    suspend fun recordEmail(
        invoiceId: Uuid,
        email: String,
        locale: String,
        sentBy: Uuid,
        notification: NewNotification,
    ): Uuid =
        dbQuery {
            val id =
                InvoiceEmailsTable.insert {
                    it[InvoiceEmailsTable.invoiceId] = invoiceId
                    it[InvoiceEmailsTable.email] = email
                    it[InvoiceEmailsTable.locale] = locale
                    it[InvoiceEmailsTable.sentBy] = sentBy
                    it[InvoiceEmailsTable.notificationGroupId] = notification.groupId
                    it[InvoiceEmailsTable.createdAt] = OffsetDateTime.now(ZoneOffset.UTC)
                }[InvoiceEmailsTable.id]
            insertNotifications(listOf(notification))
            id
        }

    /** The emails of [invoiceIds], oldest first, with the status of their email notification. */
    suspend fun listEmails(invoiceIds: Collection<Uuid>): List<InvoiceEmail> {
        if (invoiceIds.isEmpty()) return emptyList()
        return dbQuery {
            InvoiceEmailsTable
                .join(
                    NotificationsTable,
                    JoinType.LEFT,
                    onColumn = InvoiceEmailsTable.notificationGroupId,
                    otherColumn = NotificationsTable.groupId,
                    additionalConstraint = { NotificationsTable.channel eq NotificationChannelType.Email },
                ).selectAll()
                .where { InvoiceEmailsTable.invoiceId inList invoiceIds }
                .orderBy(InvoiceEmailsTable.createdAt to SortOrder.ASC)
                .map { row ->
                    InvoiceEmail(
                        id = row[InvoiceEmailsTable.id],
                        invoiceId = row[InvoiceEmailsTable.invoiceId],
                        email = row[InvoiceEmailsTable.email],
                        locale = row[InvoiceEmailsTable.locale],
                        createdAt = row[InvoiceEmailsTable.createdAt],
                        status = row.getOrNull(NotificationsTable.status),
                        lastError = row.getOrNull(NotificationsTable.lastError),
                    )
                }
        }
    }

    private fun toRecipient(row: ResultRow): InvoiceRecipient? {
        val t = BookingInvoiceRequestsTable
        val kind = row[t.recipientKind] ?: return null
        val taxIdType = row[t.recipientTaxIdType]
        val taxIdNumber = row[t.recipientTaxIdNumber]
        val taxIdCountry = row[t.recipientTaxIdCountry]
        return InvoiceRecipient(
            kind = kind,
            name = row[t.recipientName].orEmpty(),
            taxId =
                if (taxIdType != null && taxIdNumber != null && taxIdCountry != null) {
                    TaxId(taxIdType, taxIdNumber, taxIdCountry)
                } else {
                    null
                },
            address = row[t.recipientAddress],
            postalCode = row[t.recipientPostalCode],
            city = row[t.recipientCity],
            province = row[t.recipientProvince],
            country = row[t.recipientCountry],
        )
    }

    private fun toRequest(row: ResultRow): InvoiceRequest =
        InvoiceRequest(
            bookingId = row[BookingInvoiceRequestsTable.bookingId],
            choice = row[BookingInvoiceRequestsTable.choice],
            guestId = row[BookingInvoiceRequestsTable.guestId],
            recipient = toRecipient(row),
            email = row[BookingInvoiceRequestsTable.email],
            createdAt = row[BookingInvoiceRequestsTable.createdAt],
        )
}
