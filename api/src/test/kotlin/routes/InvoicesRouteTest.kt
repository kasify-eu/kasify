package eu.kasify.routes

import eu.kasify.TEST_ACCOUNT_1_PROPERTY_1
import eu.kasify.TEST_ACCOUNT_1_USER_1
import eu.kasify.TEST_ACCOUNT_2_USER_3
import eu.kasify.TEST_SPAIN_COUNTRY_ID
import eu.kasify.TestUser
import eu.kasify.extensions.configureTestModules
import eu.kasify.extensions.createClient
import eu.kasify.helpers.grantCrewAccess
import eu.kasify.helpers.insertBooking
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
import io.ktor.client.statement.bodyAsBytes
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.server.testing.ApplicationTestBuilder
import io.ktor.server.testing.testApplication
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Test
import org.koin.ktor.ext.get
import java.sql.SQLException
import java.time.LocalDateTime
import java.time.Year
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.uuid.Uuid

class InvoicesRouteTest : BaseRouteDBTests() {
    private val property = TEST_ACCOUNT_1_PROPERTY_1
    private val owner = TEST_ACCOUNT_1_USER_1
    private val stranger = TEST_ACCOUNT_2_USER_3

    private val booking = Uuid.parse("40000000-0000-0000-0000-0000000001a1")
    private val bigBooking = Uuid.parse("40000000-0000-0000-0000-0000000001a2")
    private val ownerStay = Uuid.parse("40000000-0000-0000-0000-0000000001a3")
    private val year = Year.now().value

    private val malaga = Uuid.parse("40000000-0000-0000-0000-0000000002a1")
    private val rincon = Uuid.parse("40000000-0000-0000-0000-0000000002a2")
    private val madrid = Uuid.parse("40000000-0000-0000-0000-0000000002a3")

    // A Spanish address picks the province and municipality (INV-001).
    private val issuerBody =
        """
        {"legal_name":"Ana García López","tax_id":"x1234567l","address":"Calle Mayor 1",
         "postal_code":"29730","province_id":"$malaga","city_id":"$rincon","country":"ES",
         "email":"ana@example.com"}
        """.trimIndent()

    // 390 €: simplified unless the owner asks for complete.
    private val smallCharges = """{"lines":[{"type":"stay","unit_price_cents":33000,"price_includes_tax":true},{"type":"extra","description":"Bicis","unit_price_cents":6000,"price_includes_tax":true}]}"""
    private val bigCharges = """{"lines":[{"type":"stay","unit_price_cents":60000,"price_includes_tax":true}]}"""

    private val recipient =
        """
        {"kind":"person","name":"John Smith","tax_id":{"type":"passport","number":"P123456","country":"GB"},
         "address":"1 High Street","postal_code":"SW1A 1AA","city":"London","country":"GB"}
        """.trimIndent()

    override fun setupData() {
        testDBConnection.executeQuery(
            "INSERT INTO countries (id, name, name_es, alpha_2, alpha_3) VALUES " +
                "('${Uuid.random()}', 'Switzerland', 'Suiza', 'CH', 'CHE'), ('${Uuid.random()}', 'United Kingdom', 'Reino Unido', 'GB', 'GBR')",
        )
        testDBConnection.executeQuery(
            "INSERT INTO provinces (id, country_id, name, code_iso_3166_2, ine_code_pro) VALUES " +
                "('$malaga', '$TEST_SPAIN_COUNTRY_ID', 'Málaga', 'ES-MA', '29'), ('$madrid', '$TEST_SPAIN_COUNTRY_ID', 'Madrid', 'ES-M', '28')",
        )
        testDBConnection.executeQuery(
            "INSERT INTO cities (id, country_id, province_id, name, ine_code, ine_code_mun) VALUES " +
                "('$rincon', '$TEST_SPAIN_COUNTRY_ID', '$malaga', 'Rincón de la Victoria', '29082', '082')",
        )
        testDBConnection.executeQuery(
            "INSERT INTO tax_rates (country_id, region_code, regime, category, rate, valid_from, legal_reference) VALUES " +
                "('$TEST_SPAIN_COUNTRY_ID', NULL, 'iva', 'accommodation_and_services', 10.00, '2026-12-01', 'RDL 29/2026')," +
                "('$TEST_SPAIN_COUNTRY_ID', NULL, 'iva', 'standard', 21.00, '2012-09-01', 'Ley 37/1992 art. 90')," +
                "('$TEST_SPAIN_COUNTRY_ID', NULL, 'iva', 'food_and_beverage', 10.00, '2012-09-01', 'Ley 37/1992 art. 91')",
        )
        stay(booking, "2026-12-05", "2026-12-08")
        stay(bigBooking, "2026-12-10", "2026-12-15")
        stay(ownerStay, "2026-12-20", "2026-12-22")
        testDBConnection.executeQuery("UPDATE bookings SET channel = 'owner', payment_type = 'none' WHERE id = '$ownerStay'")
    }

    private fun stay(
        id: Uuid,
        from: String,
        to: String,
    ) = testDBConnection.insertBooking(
        bookingId = id,
        propertyId = property.id,
        from = LocalDateTime.parse("${from}T17:00:00"),
        to = LocalDateTime.parse("${to}T11:00:00"),
        channelId = "ch-$id",
    )

    private suspend fun HttpClient.send(
        method: String,
        path: String,
        body: String? = null,
        user: TestUser = owner,
    ): HttpResponse {
        val build: io.ktor.client.request.HttpRequestBuilder.() -> Unit = {
            header(HttpHeaders.Authorization, "Bearer ${user.token}")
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

    private fun JsonObject.num(key: String) = this[key]!!.jsonPrimitive.long

    private suspend fun assertError(
        response: HttpResponse,
        status: HttpStatusCode,
        code: String,
    ) {
        assertEquals(status, response.status, response.bodyAsText())
        assertEquals(code, response.json().str("code"))
    }

    private suspend fun HttpClient.createIssuer(body: String = issuerBody): JsonObject {
        val response = send("POST", "/v1/issuers", body)
        assertEquals(HttpStatusCode.Created, response.status, response.bodyAsText())
        return response.json()
    }

    private suspend fun HttpClient.charges(
        bookingId: Uuid,
        body: String,
    ) {
        val response = send("PUT", "/v1/bookings/$bookingId/charges", body)
        assertEquals(HttpStatusCode.OK, response.status, response.bodyAsText())
    }

    private suspend fun HttpClient.issue(
        bookingId: Uuid,
        body: String = "{}",
    ): HttpResponse = send("POST", "/v1/bookings/$bookingId/invoices", body)

    private suspend fun ApplicationTestBuilder.storage(): InMemoryDocumentStorage {
        var storage: DocumentStorage? = null
        application { storage = get<DocumentStorage>() }
        startApplication()
        return storage as InMemoryDocumentStorage
    }

    // --- Issuers ---

    @Test
    fun `the first issuer becomes the default and normalizes its tax ids`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()

            val issuer = client.createIssuer()

            assertEquals(true, issuer["is_default"]!!.jsonPrimitive.boolean)
            assertEquals("X1234567L", issuer.str("tax_id"))
            // The names come from the geo tables.
            assertEquals("Rincón de la Victoria", issuer.str("city"))
            assertEquals("Málaga", issuer.str("province"))
            assertEquals(rincon.toString(), issuer.str("city_id"))
            // A natural person gets no hint.
            assertEquals(0, issuer["warnings"]!!.jsonArray.size, issuer["warnings"].toString())

            assertEquals("individual", issuer.str("type"))

            // The type comes from the tax ID: a B… CIF is a company, which gets the VERI*FACTU hint.
            val second = client.createIssuer(issuerBody.replace("Ana García López", "Ana SL").replace("x1234567l", "B12345674"))
            assertEquals(false, second["is_default"]!!.jsonPrimitive.boolean)
            assertEquals("company", second.str("type"))
            assertEquals(listOf("verifactu_check"), second["warnings"]!!.jsonArray.map { it.jsonPrimitive.content })

            val list = client.send("GET", "/v1/issuers").json()["issuers"]!!.jsonArray
            assertEquals(2, list.size)
            assertEquals(issuer.str("id"), list.first().jsonObject.str("id"))
        }

    @Test
    fun `issuer validation and account isolation`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()

            assertError(
                client.send("POST", "/v1/issuers", issuerBody.replace("\"country\":\"ES\"", "\"country\":\"XX\"")),
                HttpStatusCode.BadRequest,
                "issuers.unknown_country",
            )
            assertError(
                client.send("POST", "/v1/issuers", issuerBody.replace("Calle Mayor 1", " ")),
                HttpStatusCode.BadRequest,
                "issuers.invalid",
            )
            // A Spanish address needs the province and municipality, and they must match.
            assertError(
                client.send("POST", "/v1/issuers", issuerBody.replace("\"city_id\":\"$rincon\"", "\"city\":\"Rincón\"")),
                HttpStatusCode.BadRequest,
                "issuers.city_required",
            )
            assertError(
                client.send("POST", "/v1/issuers", issuerBody.replace("$malaga", "$madrid")),
                HttpStatusCode.BadRequest,
                "issuers.unknown_city",
            )
            // Elsewhere the city is free text.
            val abroad =
                client.createIssuer(
                    issuerBody
                        .replace("\"province_id\":\"$malaga\",\"city_id\":\"$rincon\"", "\"city\":\"Zürich\"")
                        .replace("\"country\":\"ES\"", "\"country\":\"CH\""),
                )
            assertEquals("Zürich", abroad.str("city"))
            assertNull(abroad.str("city_id"))
            client.send("DELETE", "/v1/issuers/${abroad.str("id")}")
            val issuer = client.createIssuer()
            assertError(
                client.send("GET", "/v1/issuers/${issuer.str("id")}", user = stranger),
                HttpStatusCode.NotFound,
                "issuers.not_found",
            )
            assertEquals(
                0,
                client
                    .send("GET", "/v1/issuers", user = stranger)
                    .json()["issuers"]!!
                    .jsonArray.size,
            )
        }

    @Test
    fun `an issuer with invoices keeps its tax id and can only be archived`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            val issuer = client.createIssuer()
            val id = issuer.str("id")
            client.charges(booking, smallCharges)
            assertEquals(HttpStatusCode.Created, client.issue(booking).status)

            assertError(
                client.send("PATCH", "/v1/issuers/$id", """{"tax_id":"Y7654321G"}"""),
                HttpStatusCode.Conflict,
                "issuers.tax_id_locked",
            )
            assertError(client.send("DELETE", "/v1/issuers/$id"), HttpStatusCode.Conflict, "issuers.has_invoices")

            // Other fields can still change (they apply to future invoices only).
            val patched = client.send("PATCH", "/v1/issuers/$id", """{"phone":"+41 79 000 00 00","email":""}""")
            assertEquals(HttpStatusCode.OK, patched.status, patched.bodyAsText())
            assertNull(patched.json().str("email"))
            assertEquals(true, patched.json()["tax_id_locked"]!!.jsonPrimitive.boolean)

            val archived = client.send("PATCH", "/v1/issuers/$id", """{"archived":true}""")
            assertEquals(HttpStatusCode.OK, archived.status, archived.bodyAsText())
            assertEquals(
                0,
                client
                    .send("GET", "/v1/issuers")
                    .json()["issuers"]!!
                    .jsonArray.size,
            )
            assertEquals(
                1,
                client
                    .send("GET", "/v1/issuers?include_archived=true")
                    .json()["issuers"]!!
                    .jsonArray.size,
            )
        }

    @Test
    fun `deleting the default with several issuers left needs a new default first`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            val first = client.createIssuer()
            val second = client.createIssuer(issuerBody.replace("Ana García López", "Segundo"))
            client.createIssuer(issuerBody.replace("Ana García López", "Tercero"))

            assertError(client.send("DELETE", "/v1/issuers/${first.str("id")}"), HttpStatusCode.Conflict, "issuers.default_required")

            val madeDefault = client.send("PATCH", "/v1/issuers/${second.str("id")}", """{"is_default":true}""")
            assertEquals(true, madeDefault.json()["is_default"]!!.jsonPrimitive.boolean)
            assertEquals(HttpStatusCode.NoContent, client.send("DELETE", "/v1/issuers/${first.str("id")}").status)
        }

    // --- Properties ---

    @Test
    fun `a property can use a specific issuer of its account`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()
            val second = client.createIssuer(issuerBody.replace("Ana García López", "Segundo"))
            val path = "/v1/properties/${property.id}"

            val patched = client.send("PATCH", path, """{"issuer_id":"${second.str("id")}","tourist_license_number":"VFT/MA/12345"}""")
            assertEquals(HttpStatusCode.OK, patched.status, patched.bodyAsText())
            assertEquals(second.str("id"), patched.json().str("issuer_id"))
            assertEquals("VFT/MA/12345", patched.json().str("tourist_license_number"))

            client.charges(booking, smallCharges)
            val proposal = client.send("GET", "/v1/bookings/$booking/invoices/proposal").json()
            assertEquals("Segundo", proposal["issuer"]!!.jsonObject.str("legal_name"))

            // Another account's issuer is rejected.
            val foreign = Uuid.random()
            assertError(client.send("PATCH", path, """{"issuer_id":"$foreign"}"""), HttpStatusCode.BadRequest, "properties.invalid_issuer")

            val cleared = client.send("PATCH", path, """{"issuer_id":""}""")
            assertNull(cleared.json().str("issuer_id"))
        }

    // --- Proposal and issue ---

    @Test
    fun `proposal lists what blocks issuing`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()

            val proposal = client.send("GET", "/v1/bookings/$booking/invoices/proposal").json()
            assertFalse(proposal["can_issue"]!!.jsonPrimitive.boolean)
            val blocking = proposal["blocking"]!!.jsonArray.map { it.jsonPrimitive.content }
            assertEquals(setOf("no_charges", "no_issuer"), blocking.toSet())
            // No guest registered yet: the list is still sent, empty.
            assertEquals(0, proposal["guests"]!!.jsonArray.size)

            client.createIssuer()
            client.charges(booking, smallCharges)
            val ready = client.send("GET", "/v1/bookings/$booking/invoices/proposal").json()
            assertTrue(ready["can_issue"]!!.jsonPrimitive.boolean, ready.toString())
            assertEquals("simplified", ready.str("type"))
            assertEquals(39000, ready.num("total_cents"))
            assertEquals(2, ready["lines"]!!.jsonArray.size)
        }

    @Test
    fun `proposal offers every registered guest as a recipient`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            testDBConnection.executeQuery(
                "INSERT INTO guests (booking_id, property_id, first_name, last_name, document_type, document_number, " +
                    "residence_address, residence_postal_code, residence_city, residence_country_id) VALUES " +
                    "('$booking', '${property.id}', 'Lucía', 'Pérez', 'dni', '12345678z', 'Calle Larios 2', '29005', 'Málaga', " +
                    "'$TEST_SPAIN_COUNTRY_ID')",
            )
            testDBConnection.executeQuery(
                "INSERT INTO guests (booking_id, property_id, first_name, last_name, document_type, document_number) VALUES " +
                    "('$booking', '${property.id}', 'Marc', 'Pérez', 'nie', 'X1234567L')",
            )

            val proposal = client.send("GET", "/v1/bookings/$booking/invoices/proposal").json()

            val guests = proposal["guests"]!!.jsonArray.map { it.jsonObject }
            assertEquals(2, guests.size)
            val byName = guests.associate { it["recipient"]!!.jsonObject.str("name") to it["recipient"]!!.jsonObject }
            val lucia = byName.getValue("Lucía Pérez")
            assertEquals("person", lucia.str("kind"))
            assertEquals("12345678Z", lucia["tax_id"]!!.jsonObject.str("number"))
            assertEquals("Calle Larios 2", lucia.str("address"))
            assertEquals("ES", lucia.str("country"))
            assertTrue(guests.all { it.str("guest_id") != null })
            // The proposed recipient is one of them.
            assertTrue(proposal["recipient"]!!.jsonObject.str("name") in byName.keys)
        }

    @Test
    fun `quantities are copied to the invoice and printed with the unit price`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()
            client.charges(
                bigBooking,
                """{"lines":[{"type":"stay","unit_price_cents":55000,"price_includes_tax":true},{"type":"tourist_tax","unit_price_cents":220,"quantity":30,"price_includes_tax":true}]}""",
            )

            val invoice = client.issue(bigBooking, """{"recipient":$recipient}""").json()

            val lines = invoice["lines"]!!.jsonArray.map { it.jsonObject }
            assertEquals(listOf(1L, 30L), lines.map { it.num("quantity") })
            assertEquals(220, lines[1].num("unit_price_cents"))
            val bytes = client.send("GET", "/v1/invoices/${invoice.str("id")}/pdf").bodyAsBytes()
            val text =
                org.apache.pdfbox.Loader
                    .loadPDF(bytes)
                    .use {
                        org.apache.pdfbox.text
                            .PDFTextStripper()
                            .getText(it)
                    }
            // 66,00 € with 10 % VAT included: base 60,00 €, so 2,00 € per unit before tax.
            listOf("Cant.", "Qty", "Precio s/IVA", "Tasa turística 30 2,00 € 60,00 €").forEach { assertTrue(it in text, "Missing \"$it\" in:\n$text") }
        }

    @Test
    fun `a price entered without VAT is kept on the invoice and printed as entered`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()
            client.charges(bigBooking, """{"lines":[{"type":"stay","unit_price_cents":13333,"quantity":3,"price_includes_tax":false}]}""")

            val invoice = client.issue(bigBooking, """{"recipient":$recipient}""").json()

            val line = invoice["lines"]!!.jsonArray[0].jsonObject
            assertEquals(13333, line.num("unit_price_cents"))
            assertFalse(line["price_includes_tax"]!!.jsonPrimitive.boolean)
            assertEquals(39999, line.num("base_cents"))
            assertEquals(43999, invoice.num("total_cents"))
            val bytes = client.send("GET", "/v1/invoices/${invoice.str("id")}/pdf").bodyAsBytes()
            val text =
                org.apache.pdfbox.Loader
                    .loadPDF(bytes)
                    .use {
                        org.apache.pdfbox.text
                            .PDFTextStripper()
                            .getText(it)
                    }
            // The unit price before tax is the one entered, not a division of the total.
            assertTrue("3 133,33 € 399,99 €" in text, "Missing the line in:\n$text")

            // A rectifying invoice cancels it with the same unit price, negated.
            val rectifying =
                client
                    .send(
                        "POST",
                        "/v1/invoices/${invoice.str("id")}/rectifications",
                        """{"reason":"booking_cancelled"}""",
                    ).json()
            val cancelled = rectifying["lines"]!!.jsonArray[0].jsonObject
            assertEquals(-13333, cancelled.num("unit_price_cents"))
            assertEquals(-43999, cancelled.num("amount_cents"))
        }

    @Test
    fun `charges edited on the invoice screen are previewed without saving and saved locked when issuing`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()
            val edited = """{"lines":[{"type":"stay","unit_price_cents":30000,"price_includes_tax":true},{"type":"tourist_tax","unit_price_cents":300,"quantity":10,"price_includes_tax":true}]}"""

            val preview = client.send("POST", "/v1/bookings/$booking/invoices/preview", """{"charges":$edited}""")
            assertEquals(HttpStatusCode.OK, preview.status, preview.bodyAsText())
            assertNull(client.send("GET", "/v1/bookings/$booking").json()["charges"])

            val invoice = client.issue(booking, """{"charges":$edited}""").json()
            assertEquals(33000, invoice.num("total_cents"))
            val charges = client.send("GET", "/v1/bookings/$booking").json()["charges"]!!.jsonObject
            assertEquals(33000, charges.num("total_cents"))
            assertTrue(charges["locked"]!!.jsonPrimitive.boolean)
            assertEquals(
                10L,
                charges["lines"]!!
                    .jsonArray[1]
                    .jsonObject
                    .num("quantity"),
            )
        }

    @Test
    fun `issues a simplified invoice, stores its PDF and locks the charges`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            val storage = storage()
            client.createIssuer()
            client.charges(booking, smallCharges)

            val response = client.issue(booking)

            assertEquals(HttpStatusCode.Created, response.status, response.bodyAsText())
            val invoice = response.json()
            assertEquals("$year-0001", invoice.str("full_number"))
            assertEquals("simplified", invoice.str("type"))
            assertEquals("invoice", invoice.str("kind"))
            assertEquals(39000, invoice.num("total_cents"))
            assertEquals(34959, invoice.num("base_cents"))
            assertEquals(1, storage.documents.size)
            val key = storage.documents.keys.single()
            assertTrue(key.startsWith("accounts/${property.accountId}/invoices/"), key)
            assertTrue(key.endsWith("/$year-0001-${invoice.str("id")}.pdf"), key)

            // The PDF served is the stored one, byte for byte.
            val pdf = client.send("GET", "/v1/invoices/${invoice.str("id")}/pdf")
            assertEquals(HttpStatusCode.OK, pdf.status)
            assertEquals(ContentType.Application.Pdf.toString(), pdf.headers[HttpHeaders.ContentType])
            assertTrue(pdf.bodyAsBytes().contentEquals(storage.documents.values.single()))

            // Charges are locked.
            assertError(
                client.send("PUT", "/v1/bookings/$booking/charges", smallCharges),
                HttpStatusCode.Conflict,
                "booking_charges.locked",
            )
            // The booking shows its invoice.
            val apiBooking = client.send("GET", "/v1/bookings/$booking").json()
            assertEquals(
                "$year-0001",
                apiBooking["invoices"]!!
                    .jsonArray
                    .single()
                    .jsonObject
                    .str("full_number"),
            )

            // A second invoice for the same booking is refused.
            assertError(client.issue(booking), HttpStatusCode.Conflict, "invoices.already_issued")
        }

    @Test
    fun `numbers are consecutive per issuer and year`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()
            client.charges(booking, smallCharges)
            client.charges(bigBooking, bigCharges)

            assertEquals("$year-0001", client.issue(booking).json().str("full_number"))
            assertEquals("$year-0002", client.issue(bigBooking, """{"recipient":$recipient}""").json().str("full_number"))

            val page = client.send("GET", "/v1/invoices").json()
            assertEquals(2, page.num("total"))
            val numbers = page["invoices"]!!.jsonArray.map { it.jsonObject.str("full_number") }
            assertEquals(listOf("$year-0002", "$year-0001"), numbers)
            val filtered = client.send("GET", "/v1/invoices?q=smith").json()
            assertEquals(1, filtered["invoices"]!!.jsonArray.size)
        }

    @Test
    fun `over 400 euros needs a complete invoice with name and address`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()
            client.charges(bigBooking, bigCharges)

            assertError(
                client.issue(bigBooking, """{"type":"simplified"}"""),
                HttpStatusCode.BadRequest,
                "invoices.simplified_over_limit",
            )
            assertError(client.issue(bigBooking), HttpStatusCode.BadRequest, "invoices.recipient_required")
            // The draft is still drawn without the customer's data, so the owner sees it while filling it in.
            val draft = client.send("POST", "/v1/bookings/$bigBooking/invoices/preview", "{}")
            assertEquals(HttpStatusCode.OK, draft.status, draft.bodyAsText())
            assertEquals(ContentType.Application.Pdf, draft.contentType()?.withoutParameters())
            assertError(
                client.issue(bigBooking, """{"recipient":${recipient.replace("\"person\"", "\"company\"").replace(",\"tax_id\":{\"type\":\"passport\",\"number\":\"P123456\",\"country\":\"GB\"}", "")}}"""),
                HttpStatusCode.BadRequest,
                "invoices.company_tax_id_required",
            )

            val response = client.issue(bigBooking, """{"recipient":$recipient,"notes":"Gracias"}""")
            assertEquals(HttpStatusCode.Created, response.status, response.bodyAsText())
            assertEquals("complete", response.json().str("type"))
            assertEquals("John Smith", response.json()["recipient"]!!.jsonObject.str("name"))
        }

    @Test
    fun `preview returns a PDF and saves nothing`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            val storage = storage()
            client.createIssuer()
            client.charges(booking, smallCharges)

            val preview = client.send("POST", "/v1/bookings/$booking/invoices/preview", "{}")

            assertEquals(HttpStatusCode.OK, preview.status, preview.bodyAsText())
            System.getenv("INVOICE_PDF_DUMP_DRAFT")?.let { java.io.File(it).writeBytes(preview.bodyAsBytes()) }
            assertEquals("%PDF", preview.bodyAsBytes().copyOfRange(0, 4).decodeToString())
            assertEquals(0, storage.documents.size)
            assertEquals(
                0,
                client
                    .send("GET", "/v1/bookings/$booking/invoices")
                    .json()["invoices"]!!
                    .jsonArray.size,
            )
            // Charges stay editable.
            assertEquals(HttpStatusCode.OK, client.send("PUT", "/v1/bookings/$booking/charges", smallCharges).status)
        }

    @Test
    fun `owner stays, managers and other accounts can't invoice`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()
            client.charges(booking, smallCharges)

            assertError(client.issue(ownerStay), HttpStatusCode.Conflict, "invoices.owner_stay")

            assertEquals(HttpStatusCode.Forbidden, client.send("POST", "/v1/bookings/$booking/invoices", "{}", user = stranger).status)
            testDBConnection.grantCrewAccess(stranger.id, property.id, accessLevel = "manager")
            assertEquals(HttpStatusCode.Forbidden, client.send("POST", "/v1/bookings/$booking/invoices", "{}", user = stranger).status)
            assertEquals(HttpStatusCode.Forbidden, client.send("GET", "/v1/bookings/$booking/invoices/proposal", user = stranger).status)

            val invoice = client.issue(booking).json()
            assertError(
                client.send("GET", "/v1/invoices/${invoice.str("id")}/pdf", user = stranger),
                HttpStatusCode.NotFound,
                "invoices.not_found",
            )
            assertNull(client.send("GET", "/v1/bookings/$booking", user = stranger).json()["invoices"])
        }

    @Test
    fun `a tampered stored PDF is not served`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            val storage = storage()
            client.createIssuer()
            client.charges(booking, smallCharges)
            val invoice = client.issue(booking).json()

            val key = storage.documents.keys.single()
            storage.documents[key] = "%PDF-tampered".toByteArray()

            assertError(
                client.send("GET", "/v1/invoices/${invoice.str("id")}/pdf"),
                HttpStatusCode.InternalServerError,
                "invoices.document_unavailable",
            )
        }

    @Test
    fun `issued invoices can't be changed in the database`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()
            client.charges(booking, smallCharges)
            val id = client.issue(booking).json().str("id")

            assertFailsWith<SQLException> { testDBConnection.executeQuery("UPDATE invoices SET total_cents = 1 WHERE id = '$id'") }
            assertFailsWith<SQLException> { testDBConnection.executeQuery("DELETE FROM invoice_lines WHERE invoice_id = '$id'") }
        }

    // --- Rectifying invoices ---

    @Test
    fun `rectifies changed amounts by differences and keeps the charges locked`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()
            client.charges(booking, smallCharges)
            val original = client.issue(booking).json()
            val id = original.str("id")

            assertError(
                client.send("POST", "/v1/invoices/$id/rectifications", """{"reason":"amounts_changed","charges":$smallCharges}"""),
                HttpStatusCode.BadRequest,
                "invoices.nothing_to_rectify",
            )

            val corrected = """{"lines":[{"type":"stay","unit_price_cents":33000,"price_includes_tax":true}]}"""
            val preview = client.send("POST", "/v1/invoices/$id/rectifications/preview", """{"reason":"amounts_changed","charges":$corrected}""")
            assertEquals(HttpStatusCode.OK, preview.status, preview.bodyAsText())

            val response = client.send("POST", "/v1/invoices/$id/rectifications", """{"reason":"amounts_changed","charges":$corrected}""")

            assertEquals(HttpStatusCode.Created, response.status, response.bodyAsText())
            val rectifying = response.json()
            assertEquals("R$year-0001", rectifying.str("full_number"))
            assertEquals("rectifying", rectifying.str("kind"))
            assertEquals(-6000, rectifying.num("total_cents"))
            val sources = rectifying["lines"]!!.jsonArray.map { it.jsonObject.str("source") }
            assertEquals(listOf("cancelled", "cancelled", "new"), sources)
            assertEquals(id, rectifying["rectifies"]!!.jsonObject.str("id"))

            val charges = client.send("GET", "/v1/bookings/$booking").json()["charges"]!!.jsonObject
            assertEquals(33000, charges.num("total_cents"))
            assertEquals(true, charges["locked"]!!.jsonPrimitive.boolean)

            val chain = client.send("GET", "/v1/bookings/$booking/invoices").json()["invoices"]!!.jsonArray
            assertEquals(2, chain.size)
            assertEquals(
                1,
                chain
                    .first()
                    .jsonObject["rectified_by"]!!
                    .jsonArray.size,
            )

            // A rectifying invoice can't itself be rectified.
            assertError(
                client.send("POST", "/v1/invoices/${rectifying.str("id")}/rectifications", """{"reason":"booking_cancelled"}"""),
                HttpStatusCode.Conflict,
                "invoices.not_original",
            )
        }

    @Test
    fun `cancelling the booking rectifies everything to zero once`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()
            client.charges(booking, smallCharges)
            val id = client.issue(booking).json().str("id")

            val response = client.send("POST", "/v1/invoices/$id/rectifications", """{"reason":"booking_cancelled"}""")

            assertEquals(HttpStatusCode.Created, response.status, response.bodyAsText())
            assertEquals(-39000, response.json().num("total_cents"))
            assertError(
                client.send("POST", "/v1/invoices/$id/rectifications", """{"reason":"booking_cancelled"}"""),
                HttpStatusCode.Conflict,
                "invoices.already_cancelled",
            )
        }

    @Test
    fun `rectification bodies are checked against the reason`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()
            client.charges(booking, smallCharges)
            val id = client.issue(booking).json().str("id")

            assertError(
                client.send("POST", "/v1/invoices/$id/rectifications", """{"reason":"amounts_changed"}"""),
                HttpStatusCode.BadRequest,
                "invoices.invalid",
            )
            assertError(
                client.send("POST", "/v1/invoices/$id/rectifications", """{"reason":"other"}"""),
                HttpStatusCode.BadRequest,
                "invoices.invalid",
            )
            // Adding the recipient to a simplified invoice.
            val response = client.send("POST", "/v1/invoices/$id/rectifications", """{"reason":"recipient_changed","recipient":$recipient}""")
            assertEquals(HttpStatusCode.Created, response.status, response.bodyAsText())
            assertEquals(0, response.json().num("total_cents"))
            assertEquals("John Smith", response.json()["recipient"]!!.jsonObject.str("name"))
        }

    @Test
    fun `a simplified invoice corrected over 400 euros becomes complete with the recipient`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()
            client.charges(booking, smallCharges)
            val id = client.issue(booking).json().str("id")
            val corrected = """{"lines":[{"type":"stay","unit_price_cents":45000,"price_includes_tax":true}]}"""

            assertError(
                client.send("POST", "/v1/invoices/$id/rectifications", """{"reason":"amounts_changed","charges":$corrected}"""),
                HttpStatusCode.BadRequest,
                "invoices.recipient_required",
            )
            val response =
                client.send(
                    "POST",
                    "/v1/invoices/$id/rectifications",
                    """{"reason":"amounts_changed","charges":$corrected,"recipient":$recipient}""",
                )

            assertEquals(HttpStatusCode.Created, response.status, response.bodyAsText())
            assertEquals("complete", response.json().str("type"))
            assertEquals(6000, response.json().num("total_cents"))
            assertEquals("John Smith", response.json()["recipient"]!!.jsonObject.str("name"))
        }

    @Test
    fun `other corrects the lines and the customer with a note`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()
            client.charges(booking, smallCharges)
            val id = client.issue(booking).json().str("id")

            assertError(
                client.send("POST", "/v1/invoices/$id/rectifications", """{"reason":"other","note":"Error","charges":$smallCharges}"""),
                HttpStatusCode.BadRequest,
                "invoices.nothing_to_rectify",
            )
            val corrected = """{"lines":[{"type":"stay","unit_price_cents":30000,"price_includes_tax":true}]}"""
            val response =
                client.send(
                    "POST",
                    "/v1/invoices/$id/rectifications",
                    """{"reason":"other","note":"Descuento acordado","charges":$corrected,"recipient":$recipient}""",
                )

            assertEquals(HttpStatusCode.Created, response.status, response.bodyAsText())
            assertEquals(-9000, response.json().num("total_cents"))
            assertEquals("John Smith", response.json()["recipient"]!!.jsonObject.str("name"))
        }

    @Test
    fun `a change of tax category alone is a correction`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()
            val withExtra = { category: String ->
                """{"lines":[{"type":"stay","unit_price_cents":33000,"price_includes_tax":true},
                   {"type":"extra","description":"Desayuno","unit_price_cents":2000,"price_includes_tax":true,"tax_category":"$category"}]}"""
            }
            client.charges(booking, withExtra("food_and_beverage"))
            val id = client.issue(booking).json().str("id")

            // Same 10 % rate, another category.
            val response =
                client.send("POST", "/v1/invoices/$id/rectifications", """{"reason":"amounts_changed","charges":${withExtra("accommodation_and_services")}}""")

            assertEquals(HttpStatusCode.Created, response.status, response.bodyAsText())
            assertEquals(0, response.json().num("total_cents"))
        }

    @Test
    fun `the PDF shows a VAT column only when the lines have several rates, and the notes last`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()
            client.charges(
                bigBooking,
                """{"lines":[{"type":"stay","unit_price_cents":40000,"price_includes_tax":true},
                           {"type":"extra","description":"Alquiler de bicicletas","unit_price_cents":2000,"quantity":2,"price_includes_tax":false}]}""",
            )
            val invoice = client.issue(bigBooking, """{"recipient":$recipient,"notes":"Pagado el 10/12/2026."}""").json()

            val bytes = client.send("GET", "/v1/invoices/${invoice.str("id")}/pdf").bodyAsBytes()
            System.getenv("INVOICE_PDF_DUMP_RATES")?.let { java.io.File(it).writeBytes(bytes) }
            val text =
                org.apache.pdfbox.Loader
                    .loadPDF(bytes)
                    .use {
                        org.apache.pdfbox.text
                            .PDFTextStripper()
                            .getText(it)
                    }
            listOf(
                "Precio s/IVA",
                "Unit price excl. VAT",
                "Tax base",
                "Alquiler de bicicletas 2 20,00 € 21 % 40,00 €",
                "Base imponible 21 %",
                "Tax base 21 %",
                "NOTAS",
                "Pagado el 10/12/2026.",
            ).forEach { assertTrue(it in text, "Missing \"$it\" in:\n$text") }
            assertTrue(text.indexOf("TOTAL") < text.indexOf("NOTAS"), "The notes go after the total:\n$text")
        }

    @Test
    fun `the PDF carries the legal content in Spanish`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.createIssuer()
            client.send("PATCH", "/v1/properties/${property.id}", """{"tourist_license_number":"VFT/MA/12345"}""")
            client.charges(bigBooking, bigCharges)
            val invoice = client.issue(bigBooking, """{"recipient":$recipient}""").json()

            val bytes = client.send("GET", "/v1/invoices/${invoice.str("id")}/pdf").bodyAsBytes()
            System.getenv("INVOICE_PDF_DUMP")?.let { java.io.File(it).writeBytes(bytes) }
            val text =
                org.apache.pdfbox.Loader
                    .loadPDF(bytes)
                    .use {
                        org.apache.pdfbox.text
                            .PDFTextStripper()
                            .getText(it)
                    }

            listOf(
                "FACTURA",
                "$year-0001",
                "Ana García López",
                "X1234567L",
                "John Smith",
                "P123456",
                "VFT/MA/12345",
                "Issue date",
                "Ref: ",
                "545,45 €",
                "54,55 €",
                "600,00 €",
            ).forEach { assertTrue(it in text, "Missing \"$it\" in:\n$text") }
            // Spanish, but for the issue date's translation, and no bank details.
            listOf("INVOICE", "IBAN").forEach { assertFalse(it in text, "Unexpected \"$it\" in:\n$text") }
        }

    // --- Invoice book (INV-009) ---

    private fun unzip(bytes: ByteArray): Map<String, ByteArray> =
        java.util.zip.ZipInputStream(bytes.inputStream()).use { zip ->
            generateSequence { zip.nextEntry }.associate { it.name to zip.readBytes() }
        }

    private fun pdfText(bytes: ByteArray): String =
        org.apache.pdfbox.Loader
            .loadPDF(bytes)
            .use {
                org.apache.pdfbox.text
                    .PDFTextStripper()
                    .getText(it)
            }

    @Test
    fun `exports the invoice book of a period with every invoice PDF`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            val storage = storage()
            val issuerId = client.createIssuer().str("id")
            client.charges(booking, smallCharges)
            client.charges(bigBooking, bigCharges)
            val small = client.issue(booking).json()
            client.issue(bigBooking, """{"recipient":$recipient}""")
            val rect = client.send("POST", "/v1/invoices/${small.str("id")}/rectifications", """{"reason":"booking_cancelled"}""")
            assertEquals(HttpStatusCode.Created, rect.status, rect.bodyAsText())

            val response = client.send("GET", "/v1/invoices/book?issuer_id=$issuerId&from=$year-10-01&to=$year-12-31")

            assertEquals(HttpStatusCode.OK, response.status, response.bodyAsText())
            assertEquals(ContentType.Application.Zip.toString(), response.headers[HttpHeaders.ContentType])
            assertTrue(response.headers[HttpHeaders.ContentDisposition]!!.contains("facturas-X1234567L-$year-T4.zip"))
            val zipBytes = response.bodyAsBytes()
            System.getenv("INVOICE_BOOK_DUMP")?.let { java.io.File(it).writeBytes(zipBytes) }
            val files = unzip(zipBytes)
            val name = "libro-facturas-emitidas-X1234567L-$year-T4"
            assertEquals(
                setOf("$name.pdf", "$name.csv", "facturas/$year-0001.pdf", "facturas/$year-0002.pdf", "facturas/R$year-0001.pdf"),
                files.keys,
            )
            // The invoices are the stored PDFs, byte for byte.
            assertEquals(3, storage.documents.size)
            storage.documents.values.forEach { stored -> assertTrue(files.values.any { it.contentEquals(stored) }) }

            // CSV for Spanish Excel: BOM, ';', decimal comma, one row per invoice and rate.
            val csv = files.getValue("$name.csv").toString(Charsets.UTF_8)
            assertTrue(csv.startsWith("\uFEFFNúmero;"), csv)
            val rows =
                csv
                    .removePrefix("\uFEFF")
                    .trimEnd()
                    .split("\r\n")
                    .drop(1)
                    .map { it.split(";") }
            assertEquals(5, rows.size, csv)
            assertEquals(listOf("$year-0001", "$year-0001", "$year-0002", "R$year-0001", "R$year-0001"), rows.map { it[0] })
            assertEquals(listOf("300,00", "10", "30,00", "390,00"), listOf(rows[0][11], rows[0][12], rows[0][13], rows[0][14]))
            assertEquals(listOf("49,59", "21", "10,41", ""), listOf(rows[1][11], rows[1][12], rows[1][13], rows[1][14]))
            assertEquals(listOf("John Smith", "Pasaporte", "P123456", "GB"), listOf(rows[2][5], rows[2][6], rows[2][7], rows[2][8]))
            assertEquals(listOf("Rectificativa (simplificada)", "$year-0001", "-300,00", "-390,00"), listOf(rows[3][3], rows[3][4], rows[3][11], rows[3][14]))
            assertEquals("Simplificada", rows[0][3])
            assertEquals("Completa", rows[2][3])

            // The PDF book: issuer, period, rows and totals per rate.
            val text = pdfText(files.getValue("$name.pdf"))
            listOf(
                "LIBRO REGISTRO DE FACTURAS EXPEDIDAS",
                "Ana García López",
                "X1234567L",
                "4º trimestre $year",
                "$year-0002",
                "Rectifica $year-0001",
                "IVA 10 %",
                "IVA 21 %",
                "545,45 €",
                "Total (3 facturas)",
                "600,00 €",
            ).forEach { assertTrue(it in text, "Missing \"$it\" in:\n$text") }
        }

    @Test
    fun `an empty period still exports the book`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            val issuerId = client.createIssuer().str("id")

            val response = client.send("GET", "/v1/invoices/book?issuer_id=$issuerId&from=$year-01-01&to=$year-12-31")

            assertEquals(HttpStatusCode.OK, response.status, response.bodyAsText())
            val files = unzip(response.bodyAsBytes())
            val name = "libro-facturas-emitidas-X1234567L-$year"
            assertEquals(setOf("$name.pdf", "$name.csv"), files.keys)
            assertTrue("No hay facturas expedidas en este periodo" in pdfText(files.getValue("$name.pdf")))
        }

    @Test
    fun `the book needs a valid period and an issuer of the account`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            val issuerId = client.createIssuer().str("id")

            assertEquals(HttpStatusCode.BadRequest, client.send("GET", "/v1/invoices/book?issuer_id=$issuerId&from=$year-01-01").status)
            assertEquals(HttpStatusCode.BadRequest, client.send("GET", "/v1/invoices/book?issuer_id=nope&from=$year-01-01&to=$year-03-31").status)
            assertError(
                client.send("GET", "/v1/invoices/book?issuer_id=$issuerId&from=$year-03-31&to=$year-01-01"),
                HttpStatusCode.BadRequest,
                "invoices.book_invalid_period",
            )
            assertError(
                client.send("GET", "/v1/invoices/book?issuer_id=$issuerId&from=${year - 1}-01-01&to=$year-01-02"),
                HttpStatusCode.BadRequest,
                "invoices.book_invalid_period",
            )
            assertError(
                client.send("GET", "/v1/invoices/book?issuer_id=$issuerId&from=$year-01-01&to=$year-03-31", user = stranger),
                HttpStatusCode.NotFound,
                "issuers.not_found",
            )
        }

    @Test
    fun `a tampered stored PDF fails the book export`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            val storage = storage()
            val issuerId = client.createIssuer().str("id")
            client.charges(booking, smallCharges)
            client.issue(booking)
            val key = storage.documents.keys.single()
            storage.documents[key] = "tampered".toByteArray()

            assertError(
                client.send("GET", "/v1/invoices/book?issuer_id=$issuerId&from=$year-01-01&to=$year-12-31"),
                HttpStatusCode.InternalServerError,
                "invoices.document_unavailable",
            )
        }
}
