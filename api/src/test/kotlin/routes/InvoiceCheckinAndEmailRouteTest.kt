package eu.kasify.routes

import eu.kasify.TEST_ACCOUNT_1_PROPERTY_1
import eu.kasify.TEST_ACCOUNT_1_USER_1
import eu.kasify.TEST_ACCOUNT_2_USER_3
import eu.kasify.TEST_SPAIN_COUNTRY_ID
import eu.kasify.TestUser
import eu.kasify.config.EmailConfig
import eu.kasify.db.InvoiceRequestsRepository
import eu.kasify.db.NewNotification
import eu.kasify.db.NotificationsRepository
import eu.kasify.db.UserTelegramLinksRepository
import eu.kasify.db.UsersRepository
import eu.kasify.db.dbQuery
import eu.kasify.db.model.NotificationsTable
import eu.kasify.extensions.configureTestModules
import eu.kasify.extensions.createClient
import eu.kasify.helpers.insertBooking
import eu.kasify.jobs.NotificationDispatchJob
import eu.kasify.model.NotificationChannelType
import eu.kasify.model.NotificationPayload
import eu.kasify.model.NotificationType
import eu.kasify.model.email.EmailMessage
import eu.kasify.model.email.Locale
import eu.kasify.plugins.resend.ResendClient
import eu.kasify.services.email.EmailTemplateRenderer
import eu.kasify.services.notifications.AttachmentLoader
import eu.kasify.services.notifications.EmailChannel
import eu.kasify.services.notifications.RecipientResolver
import eu.kasify.services.storage.DocumentStorage
import eu.kasify.services.storage.InMemoryDocumentStorage
import io.ktor.client.HttpClient
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.patch
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.server.testing.testApplication
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.junit.Test
import org.koin.ktor.ext.get
import java.time.LocalDate
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.uuid.Uuid

/** The guest's invoice details asked at check-in (INV-010) and invoices emailed to the guest (INV-011). */
class InvoiceCheckinAndEmailRouteTest : BaseRouteDBTests() {
    private val property = TEST_ACCOUNT_1_PROPERTY_1
    private val owner = TEST_ACCOUNT_1_USER_1
    private val stranger = TEST_ACCOUNT_2_USER_3

    // A stay ahead, so that its check-in is open.
    private val booking = Uuid.parse("40000000-0000-0000-0000-0000000003a1")
    private val code = "invoicecheckincode0000000000001"

    private val malaga = Uuid.parse("40000000-0000-0000-0000-0000000004a1")
    private val rincon = Uuid.parse("40000000-0000-0000-0000-0000000004a2")

    private val issuerBody =
        """
        {"legal_name":"Ana García López","tax_id":"x1234567l","address":"Calle Mayor 1",
         "postal_code":"29730","province_id":"$malaga","city_id":"$rincon","country":"ES",
         "email":"ana@example.com"}
        """.trimIndent()

    // 390 €: simplified unless someone asks for complete.
    private val smallCharges = """{"lines":[{"type":"stay","unit_price_cents":39000,"price_includes_tax":true}]}"""

    private val companyAnswer =
        """
        {"choice":"other","email":"billing@acme.test",
         "recipient":{"kind":"person","name":"Acme Hostelería SL","tax_id":{"type":"nif","number":"b12345674","country":"ES"},
         "address":"Gran Vía 1","postal_code":"28013","city":"Madrid","country":"ES"}}
        """.trimIndent()

    override fun setupData() {
        testDBConnection.executeQuery(
            "INSERT INTO countries (id, name, name_es, alpha_2, alpha_3) VALUES " +
                "('${Uuid.random()}', 'United States', 'Estados Unidos', 'US', 'USA')",
        )
        testDBConnection.executeQuery(
            "INSERT INTO provinces (id, country_id, name, code_iso_3166_2, ine_code_pro) VALUES " +
                "('$malaga', '$TEST_SPAIN_COUNTRY_ID', 'Málaga', 'ES-MA', '29')",
        )
        testDBConnection.executeQuery(
            "INSERT INTO cities (id, country_id, province_id, name, ine_code, ine_code_mun) VALUES " +
                "('$rincon', '$TEST_SPAIN_COUNTRY_ID', '$malaga', 'Rincón de la Victoria', '29082', '082')",
        )
        testDBConnection.executeQuery(
            "INSERT INTO tax_rates (country_id, region_code, regime, category, rate, valid_from, legal_reference) VALUES " +
                "('$TEST_SPAIN_COUNTRY_ID', NULL, 'iva', 'accommodation_and_services', 10.00, '2026-12-01', 'RDL 29/2026')",
        )
        val from = LocalDate.now().plusDays(10)
        testDBConnection.insertBooking(
            bookingId = booking,
            propertyId = property.id,
            from = from.atTime(17, 0),
            to = from.plusDays(3).atTime(11, 0),
            guestEmail = "principal@example.com",
            channelId = "ch-$booking",
            checkinCode = code,
            adultsCount = 2,
        )
    }

    private suspend fun HttpClient.send(
        method: String,
        path: String,
        body: String? = null,
        user: TestUser? = owner,
    ): HttpResponse {
        val build: io.ktor.client.request.HttpRequestBuilder.() -> Unit = {
            if (user != null) header(HttpHeaders.Authorization, "Bearer ${user.token}")
            if (body != null) {
                contentType(ContentType.Application.Json)
                setBody(body)
            }
        }
        return when (method) {
            "GET" -> get(path, build)
            "POST" -> post(path, build)
            "PUT" -> put(path, build)
            "PATCH" -> patch(path, build)
            "DELETE" -> delete(path, build)
            else -> error(method)
        }
    }

    private suspend fun HttpResponse.json(): JsonObject = Json.parseToJsonElement(bodyAsText()).jsonObject

    private fun JsonObject.str(key: String) = this[key]?.jsonPrimitive?.content

    private fun JsonElement?.isNullOrJsonNull() = this == null || this is JsonNull

    private suspend fun HttpClient.createIssuer() {
        val response = send("POST", "/v1/issuers", issuerBody)
        assertEquals(HttpStatusCode.Created, response.status, response.bodyAsText())
    }

    private suspend fun HttpClient.question(): Boolean =
        send("GET", "/v1/checkin/$code", user = null)
            .json()["invoice_question"]!!
            .jsonPrimitive.boolean

    private fun guest(
        firstName: String,
        documentNumber: String,
        email: String,
        invoice: String? = null,
    ) = """
        {"first_name":"$firstName","last_name":"Smith","second_last_name":"Lopez","nationality_country_code":"ESP","date_of_birth":"1990-01-01",
         "sex":"Female","document_type":"DNI","document_number":"$documentNumber","document_support_number":"ABC123456",
         "residence_address":"1 Main Street","residence_country_code":"USA","residence_city":"New York",
         "residence_postal_code":"10001","phone":"612345678","phone_prefix":"+34","email":"$email"
         ${invoice?.let { ""","invoice":$it""" }.orEmpty()}}
        """.trimIndent()

    private suspend fun HttpClient.register(body: String): HttpResponse = send("POST", "/v1/checkin/$code/guests", body, user = null)

    @Test
    fun `the first guest says who the invoice is for and the proposal follows it`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()

            // No issuer yet: nothing to ask.
            assertFalse(client.question())
            client.createIssuer()
            assertTrue(client.question())

            val first = client.register(guest("Ana", "12345678Z", "ana.smith@example.com", companyAnswer))
            assertEquals(HttpStatusCode.Created, first.status, first.bodyAsText())
            // Asked of the first guest only.
            assertFalse(first.json()["invoice_question"]!!.jsonPrimitive.boolean)
            assertFalse(client.question())

            // A later answer is ignored: the first one stays.
            val second =
                client.register(guest("Bea", "87654321X", "bea@example.com", """{"choice":"guest"}"""))
            assertEquals(HttpStatusCode.Created, second.status, second.bodyAsText())

            assertEquals(HttpStatusCode.OK, client.send("PUT", "/v1/bookings/$booking/charges", smallCharges).status)
            val proposal = client.send("GET", "/v1/bookings/$booking/invoices/proposal").json()

            // Under 400 €, but the guest asked for a company invoice: complete, to the company.
            assertEquals("complete", proposal.str("type"))
            val recipient = proposal["recipient"]!!.jsonObject
            assertEquals("company", recipient.str("kind"))
            assertEquals("Acme Hostelería SL", recipient.str("name"))
            assertEquals("B12345674", recipient["tax_id"]!!.jsonObject.str("number"))
            val request = proposal["checkin_request"]!!.jsonObject
            assertEquals("other", request.str("choice"))
            assertEquals("billing@acme.test", request.str("email"))
            assertEquals("billing@acme.test", proposal.str("suggested_email"))
        }

    @Test
    fun `a guest who wants the invoice in their own name gets a complete one`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()

            val response = client.register(guest("Ana", "12345678Z", "ana.smith@example.com", """{"choice":"guest"}"""))
            assertEquals(HttpStatusCode.Created, response.status, response.bodyAsText())
            client.send("PUT", "/v1/bookings/$booking/charges", smallCharges)

            val proposal = client.send("GET", "/v1/bookings/$booking/invoices/proposal").json()
            assertEquals("complete", proposal.str("type"))
            assertEquals("Ana Smith Lopez", proposal["recipient"]!!.jsonObject.str("name"))
            val request = proposal["checkin_request"]!!.jsonObject
            assertEquals("guest", request.str("choice"))
            assertEquals(
                proposal["guests"]!!
                    .jsonArray
                    .single()
                    .jsonObject
                    .str("guest_id"),
                request.str("guest_id"),
            )
            // The guest's own email, as none was given.
            assertEquals("ana.smith@example.com", proposal.str("suggested_email"))
        }

    @Test
    fun `another person without a company tax ID is billed as a person`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()

            // Sent as a company, but the tax ID is a passport: a person.
            val answer =
                """{"choice":"other","recipient":{"kind":"company","name":"John Smith",
                   "tax_id":{"type":"passport","number":"X1234567","country":"GB"},
                   "address":"1 High St","postal_code":"SW1A 1AA","city":"London","country":"GB"}}"""
            val response = client.register(guest("Ana", "12345678Z", "ana.smith@example.com", answer))
            assertEquals(HttpStatusCode.Created, response.status, response.bodyAsText())
            client.send("PUT", "/v1/bookings/$booking/charges", smallCharges)

            val proposal = client.send("GET", "/v1/bookings/$booking/invoices/proposal").json()
            assertEquals("complete", proposal.str("type"))
            val recipient = proposal["recipient"]!!.jsonObject
            assertEquals("person", recipient.str("kind"))
            assertEquals("John Smith", recipient.str("name"))
            // No address given for the invoice: the guest's own.
            assertEquals("ana.smith@example.com", proposal.str("suggested_email"))
        }

    @Test
    fun `a typed recipient needs what a complete invoice needs`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()

            // "other" covers people and companies: the old choices aren't accepted.
            val oldChoice =
                """{"choice":"company","recipient":{"kind":"company","name":"Acme SL","address":"Gran Vía 1","postal_code":"28013","city":"Madrid","country":"ES"}}"""
            assertEquals(HttpStatusCode.BadRequest, client.register(guest("Ana", "12345678Z", "a@example.com", oldChoice)).status)
            val noAddress = """{"choice":"other","recipient":{"kind":"person","name":"John Smith"}}"""
            assertEquals(HttpStatusCode.BadRequest, client.register(guest("Ana", "12345678Z", "a@example.com", noAddress)).status)
            val badEmail = """{"choice":"guest","email":"not-an-email"}"""
            assertEquals(HttpStatusCode.BadRequest, client.register(guest("Ana", "12345678Z", "a@example.com", badEmail)).status)
            // Countries are ISO 3166-1 alpha-2 codes: two letters.
            val oneLetterCountry =
                """{"choice":"other","recipient":{"kind":"person","name":"John Smith","address":"1 High St","postal_code":"1","city":"London","country":"g"}}"""
            assertEquals(HttpStatusCode.BadRequest, client.register(guest("Ana", "12345678Z", "a@example.com", oneLetterCountry)).status)
            val taxIdWithoutCountry =
                """{"choice":"other","recipient":{"kind":"person","name":"John Smith","tax_id":{"type":"passport","number":"X1","country":""},
                   "address":"1 High St","postal_code":"1","city":"London","country":"GB"}}"""
            assertEquals(HttpStatusCode.BadRequest, client.register(guest("Ana", "12345678Z", "a@example.com", taxIdWithoutCountry)).status)
            // Every stay is invoiced: "no invoice" isn't an answer.
            val noInvoice = """{"choice":"none"}"""
            assertEquals(HttpStatusCode.BadRequest, client.register(guest("Ana", "12345678Z", "a@example.com", noInvoice)).status)
            // Nothing was saved: the question is still open.
            assertTrue(client.question())
        }

    @Test
    fun `a guest email too long for the invoice is not used, and the guest is registered once`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()

            // 210 characters: a valid guest email, longer than an invoice email may be (200).
            val longEmail = "a".repeat(198) + "@example.com"
            val response = client.register(guest("Ana", "12345678Z", longEmail, """{"choice":"guest"}"""))
            assertEquals(HttpStatusCode.Created, response.status, response.bodyAsText())
            assertEquals(1, response.json()["guests"]!!.jsonArray.size)

            val proposal = client.send("GET", "/v1/bookings/$booking/invoices/proposal").json()
            val request = proposal["checkin_request"]!!.jsonObject
            assertEquals("guest", request.str("choice"))
            assertTrue(request["email"].isNullOrJsonNull())
        }

    @Test
    fun `a "for me" answer of a guest deleted since counts as no answer`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()

            client.register(guest("Ana", "12345678Z", "ana.smith@example.com", """{"choice":"guest"}"""))
            client.register(guest("Bea", "87654321X", "bea@example.com"))
            client.send("PUT", "/v1/bookings/$booking/charges", smallCharges)
            val ana =
                client
                    .send("GET", "/v1/bookings/$booking/invoices/proposal")
                    .json()["checkin_request"]!!
                    .jsonObject
                    .str("guest_id")
            assertEquals(HttpStatusCode.NoContent, client.send("DELETE", "/v1/guests/$ana").status)

            val proposal = client.send("GET", "/v1/bookings/$booking/invoices/proposal").json()
            // Neither Bea billed as if she had asked, nor a complete invoice nobody asked for.
            assertTrue(proposal["checkin_request"].isNullOrJsonNull())
            assertEquals("simplified", proposal.str("type"))
        }

    @Test
    fun `an invoice email is enqueued only when its record is saved`() =
        testApplication {
            application { configureTestModules() }
            startApplication()

            val notification =
                NewNotification(
                    groupId = Uuid.random(),
                    userId = null,
                    emailOverride = "guest@example.com",
                    eventType = NotificationType.InvoiceToGuest,
                    channel = NotificationChannelType.Email,
                    payload = NotificationPayload(NotificationType.InvoiceToGuest.dbValue, Locale.ES, emptyMap()),
                )
            // No such invoice: the record fails, and the email must not go out either.
            assertFailsWith<Exception> {
                InvoiceRequestsRepository().recordEmail(Uuid.random(), "guest@example.com", "es", owner.id, notification)
            }
            val enqueued =
                dbQuery {
                    NotificationsTable.selectAll().where { NotificationsTable.groupId eq notification.groupId }.count()
                }
            assertEquals(0L, enqueued)
        }

    @Test
    fun `the owner can turn the question off for a property`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()

            val patched = client.send("PATCH", "/v1/properties/${property.id}", """{"checkin_asks_invoice":false}""")
            assertEquals(HttpStatusCode.OK, patched.status, patched.bodyAsText())
            assertFalse(
                client
                    .send("GET", "/v1/properties/${property.id}")
                    .json()["checkin_asks_invoice"]!!
                    .jsonPrimitive.boolean,
            )
            assertFalse(client.question())

            // An answer sent anyway is ignored.
            client.register(guest("Ana", "12345678Z", "ana.smith@example.com", companyAnswer))
            client.send("PUT", "/v1/bookings/$booking/charges", smallCharges)
            val proposal = client.send("GET", "/v1/bookings/$booking/invoices/proposal").json()
            assertNull(proposal["checkin_request"])
            assertEquals("simplified", proposal.str("type"))
        }

    private class CapturingResend : ResendClient {
        val sent = mutableListOf<EmailMessage>()

        override suspend fun send(message: EmailMessage): String {
            sent += message
            return "test-${sent.size}"
        }
    }

    @Test
    fun `emails an invoice with its stored PDF attached`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            var storage: DocumentStorage? = null
            var loader: AttachmentLoader? = null
            application {
                storage = get<DocumentStorage>()
                loader = get<AttachmentLoader>()
            }
            startApplication()
            client.createIssuer()
            client.send("PUT", "/v1/bookings/$booking/charges", smallCharges)
            val issued = client.send("POST", "/v1/bookings/$booking/invoices", "{}")
            assertEquals(HttpStatusCode.Created, issued.status, issued.bodyAsText())
            val invoiceId = issued.json().str("id")!!
            val number = issued.json().str("full_number")!!
            assertEquals(0, issued.json()["emails"]!!.jsonArray.size)

            // The booking's invoices suggest where to send them.
            assertEquals(
                "principal@example.com",
                client.send("GET", "/v1/bookings/$booking/invoices").json().str("suggested_email"),
            )

            val bad = client.send("POST", "/v1/invoices/$invoiceId/emails", """{"email":"nope"}""")
            assertEquals(HttpStatusCode.BadRequest, bad.status)
            assertEquals("invoices.invalid_email", bad.json().str("code"))
            val other = client.send("POST", "/v1/invoices/$invoiceId/emails", """{"email":"a@example.com"}""", user = stranger)
            assertEquals(HttpStatusCode.NotFound, other.status)

            val sent = client.send("POST", "/v1/invoices/$invoiceId/emails", """{"email":" guest@example.com ","locale":"en"}""")
            assertEquals(HttpStatusCode.Created, sent.status, sent.bodyAsText())
            assertEquals("guest@example.com", sent.json().str("email"))
            assertEquals("sending", sent.json().str("status"))

            // Delivered by the outbox worker, the stored PDF attached and replies to the issuer.
            val resend = CapturingResend()
            val channel =
                EmailChannel(resend, EmailTemplateRenderer(), EmailConfig(true, "Kasify <noreply@kasify.eu>", "key", "http://localhost"), loader)
            NotificationDispatchJob(
                NotificationsRepository(),
                RecipientResolver(UsersRepository(), UserTelegramLinksRepository()),
                mapOf(NotificationChannelType.Email to channel),
            ).runOnce()

            val message = resend.sent.single()
            assertEquals("guest@example.com", message.to)
            assertEquals("ana@example.com", message.replyTo)
            assertTrue(message.subject.contains(number), message.subject)
            assertTrue(message.text.contains("Ana García López"), message.text)
            val attachment = message.attachments.single()
            assertEquals("$number.pdf", attachment.fileName)
            assertTrue(attachment.bytes.contentEquals((storage as InMemoryDocumentStorage).documents.values.single()))

            val invoice = client.send("GET", "/v1/invoices/$invoiceId").json()
            val email = invoice["emails"]!!.jsonArray.single().jsonObject
            assertEquals("guest@example.com", email.str("email"))
            assertEquals("en", email.str("locale"))
            assertEquals("sent", email.str("status"))
            assertNotNull(email.str("created_at"))
        }
}
