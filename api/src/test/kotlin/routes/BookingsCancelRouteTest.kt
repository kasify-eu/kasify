package eu.kasify.routes

import eu.kasify.TEST_ACCOUNT_1_PROPERTY_1
import eu.kasify.TEST_ACCOUNT_1_USER_1
import eu.kasify.TEST_ACCOUNT_2_USER_3
import eu.kasify.db.BookingAccessCodesRepository
import eu.kasify.extensions.configureTestModules
import eu.kasify.extensions.createClient
import eu.kasify.helpers.insertBooking
import eu.kasify.helpers.insertTask
import eu.kasify.mocks.MockPluginFactory
import eu.kasify.plugins.PluginFactory
import eu.kasify.plugins.SmartLockPlugin
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.testing.testApplication
import io.mockk.coEvery
import io.mockk.mockk
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.uuid.Uuid

class BookingsCancelRouteTest : BaseRouteDBTests() {
    private val bookingId = Uuid.parse("40000000-0000-0000-0000-000000000088")
    private val propertyId = TEST_ACCOUNT_1_PROPERTY_1.id
    private val crewToken = TEST_ACCOUNT_2_USER_3.token
    private val today = LocalDate.now(ZoneId.of(TEST_ACCOUNT_1_PROPERTY_1.tzone))
    private var pendingTaskId: Uuid? = null

    override fun setupData() {
        testDBConnection.insertBooking(
            bookingId = bookingId,
            propertyId = propertyId,
            from = today.plusDays(10).atTime(17, 0),
            to = today.plusDays(13).atTime(11, 0),
        )
        testDBConnection.executeQuery("UPDATE bookings SET channel = 'direct'")
        pendingTaskId = insertCleaning(today.plusDays(13).atTime(11, 0))
    }

    private fun insertCleaning(at: LocalDateTime): Uuid =
        testDBConnection.insertTask(
            propertyId = propertyId,
            bookingId = bookingId,
            taskType = "cleaning",
            assignedTo = TEST_ACCOUNT_1_USER_1.id,
            scheduledDate = at,
        )

    private fun addAccessCode(code: String) {
        val smartlockId = Uuid.random()
        testDBConnection.executeQuery(
            "INSERT INTO property_smartlocks (id, property_id, vendor, name) VALUES ('$smartlockId', '$propertyId', 'unifi', 'Door $code')",
        )
        testDBConnection.executeQuery(
            "INSERT INTO booking_access_codes (booking_id, smartlock_id, access_code, code_start_datetime, code_end_datetime) " +
                "VALUES ('$bookingId', '$smartlockId', '$code', now(), now())",
        )
    }

    private fun importFromAirbnb(syncEnabled: Boolean = true) {
        testDBConnection.executeQuery("UPDATE bookings SET channel = 'airbnb', last_sync_at = now()")
        testDBConnection.executeQuery(
            "INSERT INTO property_channel_integrations (id, property_id, channel, url, sync_enabled) VALUES " +
                "('${Uuid.random()}', '$propertyId', 'airbnb', 'https://example.com/test.ics', $syncEnabled)",
        )
    }

    private fun moveStay(
        from: LocalDate,
        to: LocalDate,
    ) = testDBConnection.executeQuery(
        "UPDATE calendar_events SET from_datetime = '${from.atTime(17, 0)}', to_datetime = '${to.atTime(11, 0)}' " +
            "WHERE id = (SELECT calendar_event_id FROM bookings WHERE id = '$bookingId')",
    )

    private fun queryString(sql: String): String? =
        testDBConnection.createStatement().use { stmt ->
            stmt.executeQuery(sql).use { rs -> if (rs.next()) rs.getString(1) else null }
        }

    private fun status() = queryString("SELECT status FROM bookings WHERE id = '$bookingId'")

    private fun remainingCodes() = runBlocking { BookingAccessCodesRepository().getByBookingId(bookingId).map { it.accessCode } }

    private fun taskCancelledAt(id: Uuid?) = queryString("SELECT cancelled_at FROM tasks WHERE id = '$id'")

    private fun cancel(
        token: String = TEST_ACCOUNT_1_USER_1.token,
        pluginFactory: PluginFactory = MockPluginFactory(),
        check: suspend (HttpResponse, JsonObject) -> Unit,
    ) = testApplication {
        application { configureTestModules(pluginFactory) }
        val response =
            createClient().post("/v1/bookings/$bookingId/cancel") {
                header(HttpHeaders.Authorization, "Bearer $token")
            }
        check(response, Json.parseToJsonElement(response.bodyAsText()).jsonObject)
    }

    private fun assertRejected(code: String) {
        val before = status()
        cancel { response, body ->
            assertEquals(HttpStatusCode.Conflict, response.status)
            assertEquals(code, body["code"]?.jsonPrimitive?.content)
        }
        assertEquals(before, status())
    }

    @Test
    fun `BOOK-004 the owner cancels a direct booking with its cleaning and access codes`() {
        addAccessCode("111111")
        addAccessCode("222222")

        cancel { response, body ->
            assertEquals(HttpStatusCode.OK, response.status)
            assertEquals("cancelled", body["status"]?.jsonPrimitive?.content?.lowercase())
            assertTrue(body["access_codes"]?.jsonArray.orEmpty().isEmpty())
            assertTrue(body["cleaning_task"] == null || body["cleaning_task"] == JsonNull)
        }

        assertEquals("cancelled", status())
        assertNotNull(queryString("SELECT cancelled_at FROM bookings WHERE id = '$bookingId'"))
        assertNotNull(taskCancelledAt(pendingTaskId))
        assertEquals(emptyList(), remainingCodes())
    }

    @Test
    fun `BOOK-004 a code that can't be revoked doesn't block the cancellation and is returned`() {
        addAccessCode("111111")
        val plugin = mockk<SmartLockPlugin>()
        coEvery { plugin.deleteAccessCode(any(), any()) } throws RuntimeException("lock offline")
        val factory = mockk<PluginFactory>()
        coEvery { factory.getSmartLockPlugin(any(), any()) } returns plugin

        cancel(pluginFactory = factory) { response, body ->
            assertEquals(HttpStatusCode.OK, response.status)
            assertEquals(1, body["access_codes"]!!.jsonArray.size)
        }

        assertEquals("cancelled", status())
        assertEquals(listOf("111111"), remainingCodes())
    }

    @Test
    fun `BOOK-004 a completed task stays on record`() {
        val done = insertCleaning(today.plusDays(11).atTime(10, 0))
        testDBConnection.executeQuery("UPDATE tasks SET status = 'completed' WHERE id = '$done'")

        cancel { response, _ -> assertEquals(HttpStatusCode.OK, response.status) }

        assertNull(taskCancelledAt(done))
    }

    @Test
    fun `BOOK-004 an imported booking can't be cancelled`() {
        importFromAirbnb()
        addAccessCode("111111")

        assertRejected("booking.managed_by_channel")

        assertEquals(listOf("111111"), remainingCodes())
        assertNull(taskCancelledAt(pendingTaskId))
    }

    @Test
    fun `BOOK-004 a booking whose sync is disabled can be cancelled`() {
        importFromAirbnb(syncEnabled = false)

        cancel { response, _ -> assertEquals(HttpStatusCode.OK, response.status) }
    }

    @Test
    fun `BOOK-004 a hand-entered channel booking can be cancelled`() {
        testDBConnection.executeQuery("UPDATE bookings SET channel = 'vrbo'")

        cancel { response, _ -> assertEquals(HttpStatusCode.OK, response.status) }
    }

    @Test
    fun `BOOK-004 a cancelled booking can't be cancelled again`() {
        testDBConnection.executeQuery("UPDATE bookings SET status = 'cancelled'")

        assertRejected("booking.already_cancelled")
    }

    @Test
    fun `BOOK-004 a stay that has ended can't be cancelled`() {
        moveStay(from = today.minusDays(5), to = today.minusDays(1))

        assertRejected("booking.already_completed")
    }

    @Test
    fun `BOOK-004 a stay that ends today can be cancelled`() {
        moveStay(from = today.minusDays(5), to = today)

        cancel { response, _ -> assertEquals(HttpStatusCode.OK, response.status) }
    }

    @Test
    fun `BOOK-004 crew and strangers can't cancel`() {
        cancel(token = crewToken) { response, _ -> assertEquals(HttpStatusCode.Forbidden, response.status) }

        listOf("manager", "staff", "contractor").forEach { level ->
            testDBConnection.executeQuery("DELETE FROM property_access")
            val service = if (level == "manager") "NULL" else "'cleaning'"
            testDBConnection.executeQuery(
                "INSERT INTO property_access (property_id, user_id, access_level, service) " +
                    "VALUES ('$propertyId', '${TEST_ACCOUNT_2_USER_3.id}', '$level', $service)",
            )
            cancel(token = crewToken) { response, _ -> assertEquals(HttpStatusCode.Forbidden, response.status, level) }
        }
        assertEquals("confirmed", status())
    }

    @Test
    fun `GET booking tells whether its channel owns it`() {
        fun syncedByChannel(): Boolean? {
            var result: Boolean? = null
            testApplication {
                application { configureTestModules() }
                val response =
                    createClient().get("/v1/bookings/$bookingId") {
                        header(HttpHeaders.Authorization, "Bearer ${TEST_ACCOUNT_1_USER_1.token}")
                    }
                result =
                    Json
                        .parseToJsonElement(response.bodyAsText())
                        .jsonObject["synced_by_channel"]
                        ?.jsonPrimitive
                        ?.boolean
            }
            return result
        }

        assertEquals(false, syncedByChannel())
        importFromAirbnb()
        assertEquals(true, syncedByChannel())
    }
}
