package eu.kasify.routes

import eu.kasify.TEST_ACCOUNT_1_PROPERTY_1
import eu.kasify.TEST_ACCOUNT_1_USER_1
import eu.kasify.TEST_ACCOUNT_2_USER_3
import eu.kasify.TEST_ACCOUNT_ID_2
import eu.kasify.TEST_SPAIN_COUNTRY_ID
import eu.kasify.TestUser
import eu.kasify.db.BookingsRepository
import eu.kasify.db.PropertiesRepository
import eu.kasify.db.TasksRepository
import eu.kasify.db.model.BookingChannel
import eu.kasify.extensions.configureTestModules
import eu.kasify.extensions.createClient
import eu.kasify.helpers.grantCrewAccess
import eu.kasify.helpers.insertBooking
import eu.kasify.model.ChannelBookingUpdate
import eu.kasify.services.ChannelBookingService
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
import io.mockk.mockk
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Test
import java.sql.SQLException
import java.time.LocalDate
import java.time.LocalDateTime
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.uuid.Uuid

class BookingChargesRouteTest : BaseRouteDBTests() {
    private val property = TEST_ACCOUNT_1_PROPERTY_1
    private val owner = TEST_ACCOUNT_1_USER_1

    // 3 nights after the reform (2026-12-01).
    private val decemberBooking = Uuid.parse("40000000-0000-0000-0000-0000000000c1")

    // 3 nights before the reform.
    private val novemberBooking = Uuid.parse("40000000-0000-0000-0000-0000000000c2")

    // 30 and 31 nights.
    private val thirtyNightsBooking = Uuid.parse("40000000-0000-0000-0000-0000000000c3")
    private val thirtyOneNightsBooking = Uuid.parse("40000000-0000-0000-0000-0000000000c4")

    private val ownerStay = Uuid.parse("40000000-0000-0000-0000-0000000000c5")

    private val canaryProperty = Uuid.parse("30000000-0000-0000-0000-0000000000c1")
    private val canaryBooking = Uuid.parse("40000000-0000-0000-0000-0000000000c6")

    private val example =
        """
        {"lines":[
          {"type":"stay","unit_price_cents":30000,"price_includes_tax":true},
          {"type":"stay_cleaning","description":"Limpieza intermedia","unit_price_cents":3000,"price_includes_tax":true},
          {"type":"extra","description":"Alquiler bicicletas","unit_price_cents":6000,"price_includes_tax":true}
        ],"platform_commission_cents":4500}
        """.trimIndent()

    override fun setupData() {
        // Spanish VAT rates (as in db/seed/V6__tax_rates_seed.sql; the seed doesn't run in tests).
        testDBConnection.executeQuery(
            "INSERT INTO tax_rates (country_id, region_code, regime, category, rate, valid_from, legal_reference) VALUES " +
                "('$TEST_SPAIN_COUNTRY_ID', NULL, 'iva', 'accommodation_and_services', 10.00, '2026-12-01', 'RDL 29/2026')," +
                "('$TEST_SPAIN_COUNTRY_ID', NULL, 'iva', 'standard', 21.00, '2012-09-01', 'Ley 37/1992 art. 90')," +
                "('$TEST_SPAIN_COUNTRY_ID', NULL, 'iva', 'food_and_beverage', 10.00, '2012-09-01', NULL)," +
                "('$TEST_SPAIN_COUNTRY_ID', NULL, 'iva', 'passenger_transport', 10.00, '2012-09-01', NULL)",
        )
        stay(decemberBooking, "2026-12-05", "2026-12-08")
        stay(novemberBooking, "2026-11-10", "2026-11-13")
        stay(thirtyNightsBooking, "2027-01-01", "2027-01-31")
        stay(thirtyOneNightsBooking, "2027-03-01", "2027-04-01")
        stay(ownerStay, "2027-05-01", "2027-05-04")
        testDBConnection.executeQuery("UPDATE bookings SET channel = 'owner', payment_type = 'none' WHERE id = '$ownerStay'")

        // A property in Las Palmas (Canary Islands): outside the VAT territory.
        val laspalmas = Uuid.random()
        testDBConnection.executeQuery(
            "INSERT INTO provinces (id, country_id, name, code_iso_3166_2, ine_code_pro, tax_region_code) " +
                "VALUES ('$laspalmas', '$TEST_SPAIN_COUNTRY_ID', 'Las Palmas', 'ES-GC', '35', 'ES-CN')",
        )
        testDBConnection.insertProperty(canaryProperty, property.accountId, "Casa canaria")
        testDBConnection.executeQuery("UPDATE properties SET province_id = '$laspalmas' WHERE id = '$canaryProperty'")
        stay(canaryBooking, "2026-12-10", "2026-12-12", propertyId = canaryProperty)
    }

    private fun stay(
        id: Uuid,
        from: String,
        to: String,
        propertyId: Uuid = property.id,
    ) = testDBConnection.insertBooking(
        bookingId = id,
        propertyId = propertyId,
        from = LocalDateTime.parse("${from}T17:00:00"),
        to = LocalDateTime.parse("${to}T11:00:00"),
        channelId = "ch-$id",
    )

    private suspend fun HttpClient.putCharges(
        bookingId: Uuid,
        body: String,
        user: TestUser = owner,
    ): HttpResponse =
        put("/v1/bookings/$bookingId/charges") {
            header(HttpHeaders.Authorization, "Bearer ${user.token}")
            contentType(ContentType.Application.Json)
            setBody(body)
        }

    private suspend fun HttpResponse.json(): JsonObject = Json.parseToJsonElement(bodyAsText()).jsonObject

    private fun JsonObject.str(key: String) = this[key]?.jsonPrimitive?.content

    private fun JsonObject.num(key: String) = this[key]!!.jsonPrimitive.long

    private fun JsonObject.lines() = this["lines"]!!.jsonArray.map { it.jsonObject }

    private suspend fun assertError(
        response: HttpResponse,
        status: HttpStatusCode,
        code: String,
    ) {
        assertEquals(status, response.status, response.bodyAsText())
        assertEquals(code, response.json().str("code"))
    }

    private suspend fun HttpClient.patchDates(
        bookingId: Uuid,
        from: String,
        to: String,
    ): HttpResponse =
        patch("/v1/bookings/$bookingId") {
            header(HttpHeaders.Authorization, "Bearer ${owner.token}")
            contentType(ContentType.Application.Json)
            setBody("""{"from":"$from","to":"$to"}""")
        }

    private suspend fun HttpClient.getCharges(bookingId: Uuid): JsonObject =
        get("/v1/bookings/$bookingId") {
            header(HttpHeaders.Authorization, "Bearer ${owner.token}")
        }.json()["charges"]!!.jsonObject

    private suspend fun HttpClient.report(
        query: String,
        user: TestUser = owner,
    ): HttpResponse =
        get("/v1/reports/revenue?$query") {
            header(HttpHeaders.Authorization, "Bearer ${user.token}")
        }

    private fun makeDirect(bookingId: Uuid) = testDBConnection.executeQuery("UPDATE bookings SET channel = 'direct' WHERE id = '$bookingId'")

    private fun bookingUpdatedAt(id: Uuid): String {
        testDBConnection.createStatement().use { stmt ->
            val rs = stmt.executeQuery("SELECT updated_at FROM bookings WHERE id = '$id'")
            rs.next()
            return rs.getString(1)
        }
    }

    @Test
    fun `saves lines with mixed rates and sums the header`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            val updatedAtBefore = bookingUpdatedAt(decemberBooking)

            val response = client.putCharges(decemberBooking, example)

            assertEquals(HttpStatusCode.OK, response.status, response.bodyAsText())
            val body = response.json()
            assertEquals(39000, body.num("total_cents"))
            assertEquals(34959, body.num("base_cents"))
            assertEquals(4041, body.num("tax_cents"))
            assertEquals("2026-12-05", body.str("tax_point_date"))
            assertEquals(34500, body.num("net_payout_cents"))

            val lines = body.lines()
            assertEquals(listOf("stay", "stay_cleaning", "extra"), lines.map { it.str("type") })
            assertEquals(listOf("10.00", "10.00", "21.00"), lines.map { it.str("tax_rate") })
            assertEquals(listOf(2727L, 273L, 1041L), lines.map { it.num("tax_cents") })
            assertEquals(listOf("accommodation_and_services", "accommodation_and_services", "standard"), lines.map { it.str("tax_category") })

            val summary = body["tax_summary"]!!.jsonArray.map { it.jsonObject }
            assertEquals(listOf("10.00", "21.00"), summary.map { it.str("tax_rate") })
            assertEquals(listOf(30000L, 4959L), summary.map { it.num("base_cents") })
            assertEquals(listOf(3000L, 1041L), summary.map { it.num("tax_cents") })
            assertEquals(
                listOf("stay_cleaning_without_hotel_services"),
                body["warnings"]!!.jsonArray.map { it.jsonPrimitive.content },
            )

            // Saving charges must not bump the SES retry watermark.
            assertEquals(updatedAtBefore, bookingUpdatedAt(decemberBooking))
        }

    @Test
    fun `a line carries a quantity and its unit price`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()

            val body =
                client
                    .putCharges(
                        decemberBooking,
                        """{"lines":[{"type":"stay","unit_price_cents":30000,"price_includes_tax":true},{"type":"tourist_tax","unit_price_cents":200,"quantity":30,"price_includes_tax":true}]}""",
                    ).json()

            val lines = body.lines()
            assertEquals(listOf(1L, 30L), lines.map { it.num("quantity") })
            assertEquals(listOf(30000L, 200L), lines.map { it.num("unit_price_cents") })
            assertEquals(listOf(30000L, 6000L), lines.map { it.num("amount_cents") })
            // The VAT is worked out on the line total.
            assertEquals(545, lines[1].num("tax_cents"))
            assertEquals(36000, body.num("total_cents"))
            // Saved and read back.
            assertEquals(30L, client.getCharges(decemberBooking).lines()[1].num("quantity"))
        }

    @Test
    fun `a price without VAT gets it added on top`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()

            val body =
                client
                    .putCharges(
                        decemberBooking,
                        """{"lines":[{"type":"stay","unit_price_cents":3333,"quantity":3,"price_includes_tax":false},
                           {"type":"extra","description":"Bicis","unit_price_cents":6000,"price_includes_tax":true}]}""",
                    ).json()

            val stay = body.lines()[0]
            // The base is what was entered (3 × 33,33 €); the 10 % VAT goes on top, rounded once.
            assertEquals(9999, stay.num("base_cents"))
            assertEquals(1000, stay.num("tax_cents"))
            assertEquals(10999, stay.num("amount_cents"))
            assertEquals(3333, stay.num("unit_price_cents"))
            assertEquals(false, stay["price_includes_tax"]!!.jsonPrimitive.boolean)
            assertEquals(true, body.lines()[1]["price_includes_tax"]!!.jsonPrimitive.boolean)
            assertEquals(16999, body.num("total_cents"))
            // Saved as entered.
            val saved = client.getCharges(decemberBooking).lines()[0]
            assertEquals(3333, saved.num("unit_price_cents"))
            assertEquals(false, saved["price_includes_tax"]!!.jsonPrimitive.boolean)
        }

    @Test
    fun `an exempt line has no VAT to add`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()

            val stay =
                client
                    .putCharges(
                        decemberBooking,
                        """{"lines":[{"type":"stay","treatment":"exempt","exemption_reason":"habitual_residence",
                           "unit_price_cents":30000,"price_includes_tax":false}]}""",
                    ).json()
                    .lines()[0]

            assertEquals(30000, stay.num("base_cents"))
            assertEquals(0, stay.num("tax_cents"))
            assertEquals(30000, stay.num("amount_cents"))
        }

    @Test
    fun `a second save replaces all the lines`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.putCharges(decemberBooking, example)

            val response = client.putCharges(decemberBooking, """{"lines":[{"type":"stay","unit_price_cents":33000,"price_includes_tax":true}]}""")

            assertEquals(HttpStatusCode.OK, response.status)
            val body = response.json()
            assertEquals(1, body.lines().size)
            assertEquals(33000, body.num("total_cents"))
            assertEquals(3000, body.num("tax_cents"))
            assertNull(body["platform_commission_cents"])
        }

    @Test
    fun `before the reform the stay is exempt and extras keep 21 percent`() =
        testApplication {
            application { configureTestModules() }
            val body = createClient().putCharges(novemberBooking, example).json()

            val (stay, cleaning, extra) = body.lines()
            assertEquals("exempt", stay.str("treatment"))
            assertEquals("before_reform", stay.str("exemption_reason"))
            assertEquals("0.00", stay.str("tax_rate"))
            assertEquals("before_reform", cleaning.str("exemption_reason"))
            assertEquals("taxable", extra.str("treatment"))
            assertEquals(1041, extra.num("tax_cents"))
            assertEquals(1041, body.num("tax_cents"))
        }

    @Test
    fun `30 nights are taxable, 31 nights are exempt and warn about hotel services`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()

            val thirty = client.putCharges(thirtyNightsBooking, example).json()
            assertEquals("taxable", thirty.lines().first().str("treatment"))

            val thirtyOne = client.putCharges(thirtyOneNightsBooking, example).json()
            val (stay, cleaning, extra) = thirtyOne.lines()
            assertEquals("long_stay", stay.str("exemption_reason"))
            assertEquals("long_stay", cleaning.str("exemption_reason"))
            assertEquals("21.00", extra.str("tax_rate"))
            assertEquals(listOf("hotel_services_suggested"), thirtyOne["warnings"]!!.jsonArray.map { it.jsonPrimitive.content })
        }

    @Test
    fun `hotel services make a long stay taxable`() =
        testApplication {
            application { configureTestModules() }
            testDBConnection.executeQuery("UPDATE properties SET provides_hotel_services = true WHERE id = '${property.id}'")

            val body = createClient().putCharges(thirtyOneNightsBooking, example).json()

            assertEquals(listOf("taxable", "taxable", "taxable"), body.lines().map { it.str("treatment") })
            assertTrue(body["warnings"]!!.jsonArray.isEmpty())
        }

    @Test
    fun `extras and mid-stay cleanings can choose their category, the stay can't`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()

            val breakfast =
                client
                    .putCharges(
                        decemberBooking,
                        """{"lines":[{"type":"stay","tax_category":"accommodation_and_services","unit_price_cents":30000,"price_includes_tax":true},
                           {"type":"extra","description":"Desayuno","tax_category":"food_and_beverage","unit_price_cents":4800,"price_includes_tax":true}]}""",
                    ).json()
            assertEquals(listOf("10.00", "10.00"), breakfast.lines().map { it.str("tax_rate") })

            assertError(
                client.putCharges(decemberBooking, """{"lines":[{"type":"stay","tax_category":"standard","unit_price_cents":30000,"price_includes_tax":true}]}"""),
                HttpStatusCode.BadRequest,
                "booking_charges.category_fixed_for_type",
            )
        }

    @Test
    fun `an owner-chosen exemption is kept and marked as overridden`() =
        testApplication {
            application { configureTestModules() }
            val body =
                createClient()
                    .putCharges(
                        decemberBooking,
                        """{"lines":[{"type":"stay","treatment":"exempt","exemption_reason":"habitual_residence","unit_price_cents":30000,"price_includes_tax":true}]}""",
                    ).json()

            val stay = body.lines().single()
            assertEquals("habitual_residence", stay.str("exemption_reason"))
            assertEquals("true", stay.str("overridden"))
            assertEquals(0, body.num("tax_cents"))
        }

    @Test
    fun `invalid charges are rejected with a specific code`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            val cases =
                mapOf(
                    """{"lines":[{"type":"extra","description":"Bici","unit_price_cents":100,"price_includes_tax":true}]}""" to "booking_charges.stay_line_required",
                    """{"lines":[{"type":"stay","unit_price_cents":1,"price_includes_tax":true},{"type":"stay","unit_price_cents":1,"price_includes_tax":true}]}""" to
                        "booking_charges.stay_line_required",
                    """{"lines":[{"type":"stay","unit_price_cents":1,"price_includes_tax":true},{"type":"tourist_tax","unit_price_cents":1,"price_includes_tax":true},{"type":"tourist_tax","unit_price_cents":1,"price_includes_tax":true}]}""" to
                        "booking_charges.duplicate_line_type",
                    """{"lines":[{"type":"stay","unit_price_cents":1,"price_includes_tax":true},{"type":"extra","unit_price_cents":1,"price_includes_tax":true}]}""" to
                        "booking_charges.description_required",
                    """{"lines":[{"type":"stay","treatment":"exempt","unit_price_cents":1,"price_includes_tax":true}]}""" to
                        "booking_charges.exemption_reason_required",
                    """{"lines":[{"type":"stay","treatment":"taxable","exemption_reason":"other","unit_price_cents":1,"price_includes_tax":true}]}""" to
                        "booking_charges.exemption_reason_required",
                    """{"lines":[{"type":"stay","unit_price_cents":-1,"price_includes_tax":true}]}""" to "booking_charges.invalid",
                    """{"lines":[]}""" to "booking_charges.invalid",
                    """{"lines":[{"type":"stay","unit_price_cents":1,"price_includes_tax":true}],"tax_point_date":"2028-12-05"}""" to "booking_charges.invalid",
                    """{"lines":[{"type":"stay","unit_price_cents":100,"quantity":0,"price_includes_tax":true}]}""" to "booking_charges.invalid",
                    """{"lines":[{"type":"stay","unit_price_cents":100,"quantity":10000,"price_includes_tax":true}]}""" to "booking_charges.invalid",
                    """{"lines":[{"type":"stay","unit_price_cents":5000000,"quantity":3,"price_includes_tax":true}]}""" to "booking_charges.invalid",
                )
            cases.forEach { (body, code) ->
                assertError(client.putCharges(decemberBooking, body), HttpStatusCode.BadRequest, code)
            }
        }

    @Test
    fun `owner stays have no charges`() =
        testApplication {
            application { configureTestModules() }
            assertError(
                createClient().putCharges(ownerStay, example),
                HttpStatusCode.Conflict,
                "booking_charges.owner_stay",
            )
        }

    @Test
    fun `a Canary Islands property never gets Spanish VAT`() =
        testApplication {
            application { configureTestModules() }
            assertError(
                createClient().putCharges(canaryBooking, example),
                HttpStatusCode.Conflict,
                "booking_charges.no_tax_rate",
            )
        }

    @Test
    fun `only the owner can read and write charges`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.putCharges(decemberBooking, example)
            testDBConnection.grantCrewAccess(TEST_ACCOUNT_2_USER_3.id, property.id, accessLevel = "manager")

            assertEquals(HttpStatusCode.Forbidden, client.putCharges(decemberBooking, example, TEST_ACCOUNT_2_USER_3).status)

            val asManager =
                client
                    .get("/v1/bookings/$decemberBooking") {
                        header(HttpHeaders.Authorization, "Bearer ${TEST_ACCOUNT_2_USER_3.token}")
                    }.json()
            assertNull(asManager["charges"])

            val asOwner =
                client
                    .get("/v1/bookings/$decemberBooking") {
                        header(HttpHeaders.Authorization, "Bearer ${owner.token}")
                    }.json()
            val charges = assertNotNull(asOwner["charges"]?.jsonObject)
            assertEquals(3, charges.lines().size)
        }

    @Test
    fun `booking lists carry the header only`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.putCharges(decemberBooking, example)

            val bookings =
                client
                    .get("/v1/properties/${property.id}/bookings?size=50") {
                        header(HttpHeaders.Authorization, "Bearer ${owner.token}")
                    }.json()["bookings"]!!
                    .jsonArray
                    .map { it.jsonObject }
            val charges = bookings.first { it.str("id") == decemberBooking.toString() }["charges"]!!.jsonObject
            assertEquals(39000, charges.num("total_cents"))
            assertNull(charges["lines"])
            assertNull(bookings.first { it.str("id") == novemberBooking.toString() }["charges"])
        }

    @Test
    fun `preview computes without saving, delete removes the charges`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()

            val preview =
                client.post("/v1/bookings/$decemberBooking/charges/preview") {
                    header(HttpHeaders.Authorization, "Bearer ${owner.token}")
                    contentType(ContentType.Application.Json)
                    setBody(example)
                }
            assertEquals(4041, preview.json().num("tax_cents"))

            val deleteNothing =
                client.delete("/v1/bookings/$decemberBooking/charges") {
                    header(HttpHeaders.Authorization, "Bearer ${owner.token}")
                }
            assertError(deleteNothing, HttpStatusCode.NotFound, "booking_charges.not_found")

            client.putCharges(decemberBooking, example)
            val deleted =
                client.delete("/v1/bookings/$decemberBooking/charges") {
                    header(HttpHeaders.Authorization, "Bearer ${owner.token}")
                }
            assertEquals(HttpStatusCode.NoContent, deleted.status)
        }

    @Test
    fun `moving the dates recalculates the charges`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            testDBConnection.executeQuery("UPDATE bookings SET channel = 'direct' WHERE id = '$novemberBooking'")
            assertEquals(0, client.putCharges(novemberBooking, """{"lines":[{"type":"stay","unit_price_cents":33000,"price_includes_tax":true}]}""").json().num("tax_cents"))

            val patched =
                client.patch("/v1/bookings/$novemberBooking") {
                    header(HttpHeaders.Authorization, "Bearer ${owner.token}")
                    contentType(ContentType.Application.Json)
                    setBody("""{"from":"2026-12-10","to":"2026-12-13"}""")
                }

            assertEquals(HttpStatusCode.OK, patched.status, patched.bodyAsText())
            val charges = patched.json()["charges"]!!.jsonObject
            assertEquals("2026-12-10", charges.str("tax_point_date"))
            assertEquals(3000, charges.num("tax_cents"))
            assertFalse(
                charges
                    .lines()
                    .single()
                    .str("overridden")
                    .toBoolean(),
            )
        }

    @Test
    fun `properties only accept euros`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()

            assertError(
                client.patch("/v1/properties/${property.id}") {
                    header(HttpHeaders.Authorization, "Bearer ${owner.token}")
                    contentType(ContentType.Application.Json)
                    setBody("""{"currency":"USD"}""")
                },
                HttpStatusCode.BadRequest,
                "booking_charges.unsupported_currency",
            )

            val ok =
                client.patch("/v1/properties/${property.id}") {
                    header(HttpHeaders.Authorization, "Bearer ${owner.token}")
                    contentType(ContentType.Application.Json)
                    setBody("""{"currency":"eur","provides_hotel_services":true}""")
                }
            assertEquals(HttpStatusCode.OK, ok.status, ok.bodyAsText())
            val body = ok.json()
            assertEquals("EUR", body.str("currency"))
            assertEquals("true", body.str("provides_hotel_services"))
        }

    @Test
    fun `tax rates in force`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()

            fun categories(body: JsonObject) = body["tax_rates"]!!.jsonArray.map { it.jsonObject.str("category") }.toSet()

            val november =
                client
                    .get("/v1/tax-rates?country=ES&date=2026-11-30") {
                        header(HttpHeaders.Authorization, "Bearer ${owner.token}")
                    }.json()
            assertFalse("accommodation_and_services" in categories(november))

            val december =
                client
                    .get("/v1/tax-rates?country=ES&date=2026-12-01") {
                        header(HttpHeaders.Authorization, "Bearer ${owner.token}")
                    }.json()
            assertEquals(
                setOf("accommodation_and_services", "food_and_beverage", "passenger_transport", "standard"),
                categories(december),
            )
        }

    @Test
    fun `revenue report groups by month and rate`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.putCharges(decemberBooking, example)
            client.putCharges(novemberBooking, example)

            val response =
                client.get("/v1/reports/revenue?from=2026-10-01&to=2026-12-31") {
                    header(HttpHeaders.Authorization, "Bearer ${owner.token}")
                }

            assertEquals(HttpStatusCode.OK, response.status, response.bodyAsText())
            val report = response.json()
            val months = report["months"]!!.jsonArray.map { it.jsonObject }
            assertEquals(listOf("2026-11", "2026-12"), months.map { it.str("month") })
            val december = months.last()
            assertEquals(4041, december.num("tax_cents"))
            assertEquals(6000, december.num("extras_total_cents"))
            assertEquals(33000, months.first().num("exempt_total_cents"))
            assertEquals(2, report["totals"]!!.jsonObject.num("bookings"))
            // The Canary Islands booking starts in the period and has no charges.
            assertEquals(1, report.num("missing_charges"))

            assertError(
                client.get("/v1/reports/revenue?from=2026-12-31&to=2026-10-01") {
                    header(HttpHeaders.Authorization, "Bearer ${owner.token}")
                },
                HttpStatusCode.BadRequest,
                "reports.invalid_range",
            )
            // A whole year is allowed, one day more is not.
            assertEquals(
                HttpStatusCode.OK,
                client
                    .get("/v1/reports/revenue?from=2026-01-01&to=2026-12-31") {
                        header(HttpHeaders.Authorization, "Bearer ${owner.token}")
                    }.status,
            )
            assertError(
                client.get("/v1/reports/revenue?from=2026-01-01&to=2027-01-01") {
                    header(HttpHeaders.Authorization, "Bearer ${owner.token}")
                },
                HttpStatusCode.BadRequest,
                "reports.invalid_range",
            )
        }

    @Test
    fun `an owner-set tax point date is kept when the dates move, and follows the check-in again when too far`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            makeDirect(decemberBooking)
            val saved = client.putCharges(decemberBooking, """{"lines":[{"type":"stay","unit_price_cents":33000,"price_includes_tax":true}],"tax_point_date":"2026-12-20"}""").json()
            assertEquals("true", saved.str("tax_point_date_overridden"))

            assertEquals(HttpStatusCode.OK, client.patchDates(decemberBooking, "2026-12-10", "2026-12-13").status)
            val kept = client.getCharges(decemberBooking)
            assertEquals("2026-12-20", kept.str("tax_point_date"))
            assertEquals("true", kept.str("tax_point_date_overridden"))

            // 370 days from the set date: out of range, so it follows the new check-in.
            assertEquals(HttpStatusCode.OK, client.patchDates(decemberBooking, "2027-12-25", "2027-12-28").status)
            val reset = client.getCharges(decemberBooking)
            assertEquals("2027-12-25", reset.str("tax_point_date"))
            assertEquals("false", reset.str("tax_point_date_overridden"))
        }

    @Test
    fun `a line forced taxable goes back to automatic when the stay moves before the reform`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            makeDirect(decemberBooking)
            val saved = client.putCharges(decemberBooking, """{"lines":[{"type":"stay","treatment":"taxable","unit_price_cents":33000,"price_includes_tax":true}]}""").json()
            assertEquals(3000, saved.num("tax_cents"))

            // Forcing taxable before the reform is refused on save...
            assertError(
                client.putCharges(
                    decemberBooking,
                    """{"lines":[{"type":"stay","treatment":"taxable","unit_price_cents":33000,"price_includes_tax":true}],"tax_point_date":"2026-11-20"}""",
                ),
                HttpStatusCode.Conflict,
                "booking_charges.not_taxed_on_date",
            )

            // ...and dropped when the dates move there.
            assertEquals(HttpStatusCode.OK, client.patchDates(decemberBooking, "2026-11-20", "2026-11-23").status)
            val charges = client.getCharges(decemberBooking)
            assertEquals("2026-11-20", charges.str("tax_point_date"))
            assertEquals(0, charges.num("tax_cents"))
            val stay = charges.lines().single()
            assertEquals("before_reform", stay.str("exemption_reason"))
            assertEquals("false", stay.str("overridden"))
        }

    @Test
    fun `the channel sync recalculates the charges when it moves the dates`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            assertEquals(0, client.putCharges(novemberBooking, """{"lines":[{"type":"stay","unit_price_cents":33000,"price_includes_tax":true}]}""").json().num("tax_cents"))

            val bookingsRepository = BookingsRepository()
            val channelBookingService =
                ChannelBookingService(bookingsRepository, TasksRepository(), PropertiesRepository(), mockk(relaxed = true))
            channelBookingService.applyUpdate(
                existing = assertNotNull(bookingsRepository.getBooking(novemberBooking)),
                update =
                    ChannelBookingUpdate(
                        from = LocalDate.parse("2026-12-15"),
                        to = LocalDate.parse("2026-12-18"),
                        channel = BookingChannel.Airbnb,
                        notes = "My notes",
                    ),
            )

            val charges = client.getCharges(novemberBooking)
            assertEquals("2026-12-15", charges.str("tax_point_date"))
            assertEquals(3000, charges.num("tax_cents"))
            assertEquals("taxable", charges.lines().single().str("treatment"))
        }

    @Test
    fun `invoiced charges can't change and aren't recalculated`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            makeDirect(decemberBooking)
            client.putCharges(decemberBooking, example)
            testDBConnection.executeQuery("UPDATE booking_charges SET locked_at = now() WHERE booking_id = '$decemberBooking'")

            assertError(client.putCharges(decemberBooking, example), HttpStatusCode.Conflict, "booking_charges.locked")
            // The preview saves nothing, so it still computes locked charges (for rectifying).
            val preview =
                client.post("/v1/bookings/$decemberBooking/charges/preview") {
                    header(HttpHeaders.Authorization, "Bearer ${owner.token}")
                    contentType(ContentType.Application.Json)
                    setBody(example)
                }
            assertEquals(HttpStatusCode.OK, preview.status, preview.bodyAsText())
            assertError(
                client.delete("/v1/bookings/$decemberBooking/charges") {
                    header(HttpHeaders.Authorization, "Bearer ${owner.token}")
                },
                HttpStatusCode.Conflict,
                "booking_charges.locked",
            )

            assertEquals(HttpStatusCode.OK, client.patchDates(decemberBooking, "2026-11-20", "2026-11-23").status)
            val charges = client.getCharges(decemberBooking)
            assertEquals("true", charges.str("locked"))
            assertEquals("2026-12-05", charges.str("tax_point_date"))
            assertEquals(4041, charges.num("tax_cents"))
        }

    @Test
    fun `crew can't preview or delete charges`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.putCharges(decemberBooking, example)
            testDBConnection.grantCrewAccess(TEST_ACCOUNT_2_USER_3.id, property.id, accessLevel = "manager")

            val preview =
                client.post("/v1/bookings/$decemberBooking/charges/preview") {
                    header(HttpHeaders.Authorization, "Bearer ${TEST_ACCOUNT_2_USER_3.token}")
                    contentType(ContentType.Application.Json)
                    setBody(example)
                }
            assertEquals(HttpStatusCode.Forbidden, preview.status)
            val delete =
                client.delete("/v1/bookings/$decemberBooking/charges") {
                    header(HttpHeaders.Authorization, "Bearer ${TEST_ACCOUNT_2_USER_3.token}")
                }
            assertEquals(HttpStatusCode.Forbidden, delete.status)
            assertNotNull(client.getCharges(decemberBooking))
        }

    @Test
    fun `the global booking list shows charges to the owner only`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.putCharges(decemberBooking, example)
            testDBConnection.grantCrewAccess(TEST_ACCOUNT_2_USER_3.id, property.id, accessLevel = "manager")

            suspend fun listedBooking(user: TestUser): JsonObject =
                client
                    .get("/v1/bookings?from=2026-12-01&to=2026-12-31&size=50") {
                        header(HttpHeaders.Authorization, "Bearer ${user.token}")
                    }.json()["bookings"]!!
                    .jsonArray
                    .map { it.jsonObject }
                    .first { it.str("id") == decemberBooking.toString() }

            val asOwner = assertNotNull(listedBooking(owner)["charges"]?.jsonObject)
            assertEquals(39000, asOwner.num("total_cents"))
            assertNull(asOwner["lines"])
            assertNull(listedBooking(TEST_ACCOUNT_2_USER_3)["charges"])
        }

    @Test
    fun `the revenue report keeps cancellations apart and only covers the caller's properties`() =
        testApplication {
            application { configureTestModules() }
            val client = createClient()
            client.putCharges(decemberBooking, example)
            client.putCharges(novemberBooking, example)
            testDBConnection.executeQuery("UPDATE bookings SET status = 'cancelled', cancelled_at = now() WHERE id = '$novemberBooking'")
            // An owner stay in the period never counts as missing charges.
            val ownerStayInPeriod = Uuid.random()
            stay(ownerStayInPeriod, "2026-12-20", "2026-12-22")
            testDBConnection.executeQuery("UPDATE bookings SET channel = 'owner', payment_type = 'none' WHERE id = '$ownerStayInPeriod'")
            // Another account's property with charges.
            val otherProperty = Uuid.random()
            val otherBooking = Uuid.random()
            testDBConnection.insertProperty(otherProperty, TEST_ACCOUNT_ID_2, "Casa ajena")
            stay(otherBooking, "2026-12-01", "2026-12-04", propertyId = otherProperty)
            assertEquals(HttpStatusCode.OK, client.putCharges(otherBooking, example, TEST_ACCOUNT_2_USER_3).status)

            val all = client.report("from=2026-10-01&to=2026-12-31").json()
            assertEquals(listOf("2026-12"), all["months"]!!.jsonArray.map { it.jsonObject.str("month") })
            assertEquals(1, all["totals"]!!.jsonObject.num("bookings"))
            assertEquals(39000, all["totals"]!!.jsonObject.num("total_cents"))
            assertEquals(1, all["cancelled"]!!.jsonObject.num("bookings"))
            // Only the Canary Islands booking: not the owner stay, nor the other account's booking.
            assertEquals(1, all.num("missing_charges"))

            val canaryOnly = client.report("from=2026-10-01&to=2026-12-31&property_id=$canaryProperty").json()
            assertTrue(canaryOnly["months"]!!.jsonArray.isEmpty())
            assertEquals(0, canaryOnly["totals"]!!.jsonObject.num("bookings"))
            assertEquals(1, canaryOnly.num("missing_charges"))

            assertEquals(HttpStatusCode.Forbidden, client.report("from=2026-10-01&to=2026-12-31&property_id=$otherProperty").status)

            // A property deleted since is still reported.
            testDBConnection.executeQuery("UPDATE properties SET deleted_at = now() WHERE id = '${property.id}'")
            val afterDelete = client.report("from=2026-10-01&to=2026-12-31").json()
            assertEquals(39000, afterDelete["totals"]!!.jsonObject.num("total_cents"))
        }

    @Test
    fun `a place can't have two rates in force for the same category`() {
        assertFailsWith<SQLException> {
            testDBConnection.executeQuery(
                "INSERT INTO tax_rates (country_id, region_code, regime, category, rate, valid_from) " +
                    "VALUES ('$TEST_SPAIN_COUNTRY_ID', NULL, 'vat', 'standard', 20.00, '2026-01-01')",
            )
        }
    }
}
