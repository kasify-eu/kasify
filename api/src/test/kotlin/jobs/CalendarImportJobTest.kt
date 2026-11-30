package eu.kasify.jobs

import eu.kasify.TEST_ACCOUNT_1_PROPERTY_1
import eu.kasify.db.BookingAccessCodesRepository
import eu.kasify.db.BookingsRepository
import eu.kasify.db.GuestsRepository
import eu.kasify.db.PropertiesRepository
import eu.kasify.db.PropertyChannelIntegrationsRepository
import eu.kasify.db.SesCommunicationsRepository
import eu.kasify.db.TasksRepository
import eu.kasify.db.model.BookingChannel
import eu.kasify.db.model.BookingStatus
import eu.kasify.db.model.TaskStatus
import eu.kasify.model.Booking
import eu.kasify.model.BookingAccessCode
import eu.kasify.model.SesCommunicationOperation
import eu.kasify.model.SesCommunicationType
import eu.kasify.model.Task
import eu.kasify.model.api.requests.BookingData
import eu.kasify.plugins.airbnb.AirbnbCalendarSyncPlugin
import eu.kasify.plugins.airbnb.AirbnbIcalEvent
import eu.kasify.plugins.booking.BookingCalendarSyncPlugin
import eu.kasify.routes.BaseRouteDBTests
import eu.kasify.services.BookingCancellationService
import eu.kasify.services.BookingService
import eu.kasify.services.ChannelBookingService
import eu.kasify.services.SmartlocksService
import eu.kasify.utils.createLocalTimeUtc
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import kotlinx.coroutines.runBlocking
import org.junit.Test
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.uuid.Uuid

/**
 * BOOK-005: the iCal sync owns only what the feed carries (dates, notes, channel, status). Runs the
 * real job against the test database with a stubbed Airbnb feed.
 */
class CalendarImportJobTest : BaseRouteDBTests() {
    private val propertyId = TEST_ACCOUNT_1_PROPERTY_1.id
    private val channelId = "HMTEST1234"
    private val bookingsRepository = BookingsRepository()
    private val sesRepository = SesCommunicationsRepository()
    private val airbnbPlugin = mockk<AirbnbCalendarSyncPlugin>()
    private val pinnedUpdatedAt = "2026-06-01 10:00:00+00"

    // Relative to today in the property's zone so the bookings stay inside the PV alta window.
    private val today = LocalDate.now(ZoneId.of(TEST_ACCOUNT_1_PROPERTY_1.tzone))
    private val from = today.minusDays(1)
    private val to = today.plusDays(3)

    private val tasksRepository = TasksRepository()
    private val propertiesRepository = PropertiesRepository()
    private val smartlocksService = mockk<SmartlocksService>(relaxUnitFun = true)

    private val bookingService = BookingService(bookingsRepository, tasksRepository, propertiesRepository, GuestsRepository())

    private val job =
        CalendarImportJob(
            bookingsRepository = bookingsRepository,
            propertyChannelIntegrationsRepository = PropertyChannelIntegrationsRepository(),
            bookingService = bookingService,
            channelBookingService = ChannelBookingService(bookingsRepository, tasksRepository, propertiesRepository, smartlocksService),
            bookingCancellationService =
                BookingCancellationService(
                    bookingsRepository,
                    tasksRepository,
                    propertiesRepository,
                    BookingAccessCodesRepository(),
                    smartlocksService,
                    bookingService,
                ),
            airbnbPlugin = airbnbPlugin,
            bookingPlugin = mockk<BookingCalendarSyncPlugin>(),
        )

    override fun setupData() {
        testDBConnection.executeQuery(
            "INSERT INTO property_channel_integrations (id, property_id, channel, url) VALUES " +
                "('${Uuid.random()}', '$propertyId', 'airbnb', 'https://calendar.airbnb.com/test.ics')",
        )
        val sesIntegrationId = testDBConnection.insertSesIntegration(TEST_ACCOUNT_1_PROPERTY_1.accountId)
        testDBConnection.assignPropertyToSesIntegration(propertyId, sesIntegrationId)
    }

    /** Runs one sync tick and fails if the integration itself errored (the job swallows exceptions). */
    private fun sync(
        from: LocalDate = this.from,
        to: LocalDate = this.to,
        description: String = "Reservation URL",
        id: String = channelId,
    ) {
        coEvery { airbnbPlugin.getBookings(any()) } returns
            listOf(AirbnbIcalEvent(id, "uid@airbnb.com", "Reserved", description, from, to))
        testDBConnection.executeQuery("UPDATE property_channel_integrations SET next_sync_at = NULL")
        job.execute(null)
        assertEquals("0", queryString("SELECT error_count FROM property_channel_integrations"))
    }

    private fun booking(): Booking = runBlocking { assertNotNull(bookingsRepository.getBookingByPropertyAndChannelId(propertyId, channelId)) }

    private fun edit(data: BookingData) = runBlocking { bookingsRepository.updateBooking(booking().id, data) }

    private fun pinUpdatedAt() = testDBConnection.executeQuery("UPDATE bookings SET updated_at = '$pinnedUpdatedAt'")

    private fun wasRewritten(): Boolean = queryString("SELECT updated_at = '$pinnedUpdatedAt' FROM bookings WHERE channel_id = '$channelId'") != "t"

    private fun queryString(sql: String): String? =
        testDBConnection.createStatement().use { stmt ->
            stmt.executeQuery(sql).use { rs -> if (rs.next()) rs.getString(1) else null }
        }

    private fun rejectPvAlta() {
        runBlocking {
            sesRepository.upsertRejected(
                booking().id,
                SesCommunicationType.PV,
                SesCommunicationOperation.Alta,
                "validation error",
            )
        }
        testDBConnection.executeQuery("UPDATE bookings SET checkin_completed_at = now()")
        testDBConnection.executeQuery("UPDATE ses_communication SET last_attempt_at = '2026-06-01 12:00:00+00'")
        pinUpdatedAt()
    }

    private fun isPendingPvAlta(): Boolean = runBlocking { bookingsRepository.getBookingsPendingPvAlta().any { it.id == booking().id } }

    @Test
    fun `BOOK-005 unchanged event does not rewrite a booking with Kasify-owned details`() {
        sync()
        edit(
            BookingData(
                guestFirstName = "Ana",
                guestLastName = "Garcia",
                guestEmail = "ana@example.com",
                guestPhone = "+34600000000",
                adultsCount = 2,
                childrenCount = 1,
                infantsCount = 0,
                specialRequests = "Cot",
                arrivalTime = LocalTime.of(13, 0),
                departureTime = LocalTime.of(10, 0),
            ),
        )
        pinUpdatedAt()

        sync()

        assertFalse(wasRewritten())
    }

    @Test
    fun `BOOK-005 unchanged event keeps custom stay times`() {
        sync()
        edit(
            BookingData(
                guestFirstName = "Ana",
                checkinTime = LocalTime.of(12, 0),
                checkoutTime = LocalTime.of(14, 0),
            ),
        )

        sync()

        assertEquals(LocalTime.of(12, 0), booking().checkinTime)
        assertEquals(LocalTime.of(14, 0), booking().checkoutTime)
    }

    @Test
    fun `BOOK-005 changed dates keep custom stay times and Kasify-owned details`() {
        sync()
        edit(
            BookingData(
                guestFirstName = "Ana",
                adultsCount = 2,
                checkinTime = LocalTime.of(12, 0),
                checkoutTime = LocalTime.of(14, 0),
            ),
        )

        sync(from = from.plusDays(1), to = to.plusDays(1))

        val updated = booking()
        assertEquals(from.plusDays(1), updated.from)
        assertEquals(to.plusDays(1), updated.to)
        assertEquals(LocalTime.of(12, 0), updated.checkinTime)
        assertEquals(LocalTime.of(14, 0), updated.checkoutTime)
        assertEquals("Ana", updated.guestFirstName)
        assertEquals(2, updated.adultsCount)
    }

    @Test
    fun `BOOK-005 changed dates keep the local stay time across a DST change`() {
        // Europe/Madrid switches to summer time on 2027-03-28.
        sync(from = LocalDate.of(2027, 3, 20), to = LocalDate.of(2027, 3, 25))
        edit(BookingData(checkinTime = LocalTime.of(12, 0), checkoutTime = LocalTime.of(14, 0)))

        sync(from = LocalDate.of(2027, 4, 1), to = LocalDate.of(2027, 4, 5))

        assertEquals(LocalDate.of(2027, 4, 1), booking().from)
        assertEquals(LocalTime.of(12, 0), booking().checkinTime)
        assertEquals(LocalTime.of(14, 0), booking().checkoutTime)
    }

    @Test
    fun `BOOK-005 a moved check-out leaves the check-in untouched`() {
        sync()
        edit(BookingData(checkinTime = LocalTime.of(12, 0), checkoutTime = LocalTime.of(14, 0)))

        sync(to = to.plusDays(2))

        assertEquals(from, booking().from)
        assertEquals(to.plusDays(2), booking().to)
        assertEquals(LocalTime.of(12, 0), booking().checkinTime)
        assertEquals(LocalTime.of(14, 0), booking().checkoutTime)
    }

    @Test
    fun `BOOK-005 owner-edited dates and notes are restored once, not on every tick`() {
        sync()
        edit(BookingData(from = from.plusDays(1), to = to.plusDays(1), notes = "mine", guestFirstName = "Ana"))

        sync()

        assertEquals(from, booking().from)
        assertEquals(to, booking().to)
        assertEquals("Reserved; Reservation URL", booking().notes)

        pinUpdatedAt()
        sync()
        assertFalse(wasRewritten())
    }

    @Test
    fun `BOOK-005 changed feed notes are mirrored`() {
        sync()
        pinUpdatedAt()

        sync(description = "Reservation URL changed")

        assertEquals("Reserved; Reservation URL changed", booking().notes)
        assertTrue(wasRewritten())
    }

    @Test
    fun `BOOK-005 unchanged event does not reopen a rejected PV alta`() {
        sync()
        edit(BookingData(guestFirstName = "Ana", adultsCount = 1))
        rejectPvAlta()
        assertFalse(isPendingPvAlta())

        sync()

        assertFalse(isPendingPvAlta())
    }

    @Test
    fun `BOOK-005 changed dates reopen a rejected PV alta`() {
        sync()
        edit(BookingData(guestFirstName = "Ana", adultsCount = 1))
        rejectPvAlta()
        assertFalse(isPendingPvAlta())

        sync(to = to.plusDays(1))

        assertTrue(isPendingPvAlta())
    }

    @Test
    fun `BOOK-005 a cancelled booking still in the feed is confirmed again without cancelled_at`() {
        sync()
        runBlocking { bookingsRepository.cancelBooking(booking().id) }

        sync()

        assertEquals(BookingStatus.Confirmed, booking().status)
        assertNull(queryString("SELECT cancelled_at FROM bookings WHERE channel_id = '$channelId'"))
    }

    @Test
    fun `BOOK-005 the channel is restored from the integration`() {
        sync()
        edit(BookingData(channel = BookingChannel.Direct))

        sync()

        assertEquals(BookingChannel.Airbnb, booking().channel)
    }

    @Test
    fun `BOOK-005 a future booking missing from the feed is cancelled`() {
        sync(from = today.plusDays(10), to = today.plusDays(12))

        sync(id = "HMOTHER999")

        assertEquals(BookingStatus.Cancelled, booking().status)
    }

    private fun cleaningTask(): Task = runBlocking { assertNotNull(tasksRepository.getCleaningTaskByBookingId(booking().id)) }

    private fun verifyAccessCodesMoved(times: Int) = coVerify(exactly = times) { smartlocksService.updateAccessCodeDatesForBooking(any(), any(), any(), any()) }

    @Test
    fun `BOOK-005 changed dates move the access codes once, at the custom stay times`() {
        sync()
        edit(BookingData(checkinTime = LocalTime.of(12, 0), checkoutTime = LocalTime.of(14, 0)))

        sync(from = from.plusDays(1), to = to.plusDays(2))
        sync(from = from.plusDays(1), to = to.plusDays(2))

        val tzone = TEST_ACCOUNT_1_PROPERTY_1.tzone
        verifyAccessCodesMoved(times = 1)
        coVerify {
            smartlocksService.updateAccessCodeDatesForBooking(
                booking().id,
                TEST_ACCOUNT_1_PROPERTY_1.accountId,
                createLocalTimeUtc(from.plusDays(1), LocalTime.of(12, 0), tzone),
                createLocalTimeUtc(to.plusDays(2), LocalTime.of(14, 0), tzone),
            )
        }
    }

    @Test
    fun `BOOK-005 a change without new dates moves neither access codes nor cleaning`() {
        sync()
        val before = cleaningTask()

        sync(description = "Reservation URL changed")

        verifyAccessCodesMoved(times = 0)
        assertEquals(before.from, cleaningTask().from)
        assertEquals(before.to, cleaningTask().to)
    }

    @Test
    fun `BOOK-005 a smart-lock failure keeps the new dates and does not fail the sync`() {
        coEvery { smartlocksService.updateAccessCodeDatesForBooking(any(), any(), any(), any()) } throws RuntimeException("lock offline")
        sync()

        sync(to = to.plusDays(2))

        assertEquals(to.plusDays(2), booking().to)
        assertEquals(to.plusDays(2), cleaningTask().from.toLocalDate())
    }

    @Test
    fun `BOOK-005 a moved check-out moves the cleaning and keeps its times`() {
        sync()
        val before = cleaningTask()

        sync(to = to.plusDays(2))

        assertEquals(before.from.plusDays(2), cleaningTask().from)
        assertEquals(before.to.plusDays(2), cleaningTask().to)
    }

    @Test
    fun `BOOK-005 an earlier check-out moves the cleaning back`() {
        sync()
        val before = cleaningTask()

        sync(to = to.minusDays(1))

        assertEquals(before.from.minusDays(1), cleaningTask().from)
    }

    @Test
    fun `BOOK-005 a cleaning rescheduled by the owner keeps its time and extra day`() {
        sync()
        val task = cleaningTask()
        val custom = to.plusDays(1).atTime(16, 30)
        runBlocking { tasksRepository.updateSchedule(task.id, custom, custom.plusHours(1)) }

        sync(to = to.plusDays(2))

        assertEquals(custom.plusDays(2), cleaningTask().from)
        assertEquals(custom.plusDays(2).plusHours(1), cleaningTask().to)
    }

    @Test
    fun `BOOK-005 a cleaning keeps its local time across a DST change`() {
        sync(from = LocalDate.of(2027, 3, 20), to = LocalDate.of(2027, 3, 25))
        val before = cleaningTask()

        sync(from = LocalDate.of(2027, 3, 20), to = LocalDate.of(2027, 4, 1))

        assertEquals(LocalDate.of(2027, 4, 1).atTime(before.from.toLocalTime()), cleaningTask().from)
    }

    @Test
    fun `BOOK-005 started and completed cleanings are not moved`() {
        sync()
        val before = cleaningTask()

        runBlocking { tasksRepository.updateStatus(before.id, TaskStatus.in_progress) }
        sync(to = to.plusDays(2))
        assertEquals(before.from, cleaningTask().from)

        runBlocking { tasksRepository.updateStatus(before.id, TaskStatus.completed) }
        sync(to = to.plusDays(4))
        assertEquals(before.from, cleaningTask().from)
    }

    @Test
    fun `BOOK-005 a mid-stay cleaning is not moved`() {
        sync()
        val task = cleaningTask()
        val midStay = to.minusDays(2).atTime(10, 0)
        runBlocking { tasksRepository.updateSchedule(task.id, midStay, midStay.plusHours(1)) }

        sync(to = to.plusDays(2))

        assertEquals(midStay, cleaningTask().from)
    }

    @Test
    fun `BOOK-005 a moved check-in alone does not move the cleaning`() {
        sync()
        val before = cleaningTask()

        sync(from = from.minusDays(1))

        assertEquals(before.from, cleaningTask().from)
        verifyAccessCodesMoved(times = 1)
    }

    private val otherEvent = "HMOTHER999"
    private val futureFrom = today.plusDays(10)
    private val futureTo = today.plusDays(13)

    /** A future booking that the next feed no longer carries. */
    private fun syncFuture(id: String = channelId) = sync(from = futureFrom, to = futureTo, id = id)

    private fun addAccessCodes(vararg codes: String) {
        codes.forEach { code ->
            val smartlockId = Uuid.random()
            testDBConnection.executeQuery(
                "INSERT INTO property_smartlocks (id, property_id, vendor, name) VALUES ('$smartlockId', '$propertyId', 'nuki', 'Door $code')",
            )
            testDBConnection.executeQuery(
                "INSERT INTO booking_access_codes (booking_id, smartlock_id, access_code, code_start_datetime, code_end_datetime) " +
                    "VALUES ('${booking().id}', '$smartlockId', '$code', now(), now())",
            )
        }
    }

    /** Makes the mocked service drop the row like the real one, except for [failing] codes. */
    private fun stubRevocation(failing: String? = null) {
        coEvery { smartlocksService.deleteAccessCode(any(), any()) } coAnswers {
            val code = firstArg<BookingAccessCode>()
            if (code.accessCode == failing) throw RuntimeException("lock offline")
            BookingAccessCodesRepository().delete(code.id)
        }
    }

    private fun remainingCodes(): List<String> = runBlocking { BookingAccessCodesRepository().getByBookingId(booking().id).map { it.accessCode } }

    private fun taskCancelledAt(): String? = queryString("SELECT cancelled_at FROM tasks WHERE booking_id = '${booking().id}'")

    @Test
    fun `BOOK-005 a booking cancelled by the sync loses its access codes and cleaning`() {
        syncFuture()
        addAccessCodes("111111", "222222")
        stubRevocation()

        sync(id = otherEvent)

        assertEquals(BookingStatus.Cancelled, booking().status)
        assertEquals(emptyList(), remainingCodes())
        assertNotNull(taskCancelledAt())
        coVerify { smartlocksService.deleteAccessCode(any(), TEST_ACCOUNT_1_PROPERTY_1.accountId) }
    }

    @Test
    fun `BOOK-005 a code that could not be revoked is retried on the next sync`() {
        syncFuture()
        addAccessCodes("111111", "222222")
        stubRevocation(failing = "111111")

        sync(id = otherEvent)
        assertEquals(listOf("111111"), remainingCodes())

        stubRevocation()
        sync(id = otherEvent)
        assertEquals(emptyList(), remainingCodes())
    }

    @Test
    fun `BOOK-005 codes of confirmed bookings are never revoked`() {
        syncFuture()
        addAccessCodes("111111")
        stubRevocation()

        syncFuture()

        assertEquals(listOf("111111"), remainingCodes())
    }

    @Test
    fun `BOOK-005 an empty feed revokes nothing`() {
        syncFuture()
        addAccessCodes("111111")
        stubRevocation()
        coEvery { airbnbPlugin.getBookings(any()) } returns emptyList()
        testDBConnection.executeQuery("UPDATE property_channel_integrations SET next_sync_at = NULL")

        job.execute(null)

        assertEquals(BookingStatus.Confirmed, booking().status)
        assertEquals(listOf("111111"), remainingCodes())
        assertNull(taskCancelledAt())
    }

    @Test
    fun `BOOK-005 cancelling a booking does not touch another booking`() {
        syncFuture(id = otherEvent)
        val other = runBlocking { assertNotNull(bookingsRepository.getBookingByPropertyAndChannelId(propertyId, otherEvent)) }
        syncFuture()

        // The feed above dropped the other event, so it is the cancelled one; ours stays intact.
        assertEquals(BookingStatus.Cancelled, runBlocking { bookingsRepository.getBooking(other.id)?.status })
        assertEquals(BookingStatus.Confirmed, booking().status)
        assertNull(taskCancelledAt())
    }

    @Test
    fun `BOOK-005 a completed task survives the cancellation`() {
        syncFuture()
        runBlocking { tasksRepository.updateStatus(cleaningTask().id, TaskStatus.completed) }

        sync(id = otherEvent)

        assertNull(taskCancelledAt())
    }

    @Test
    fun `BOOK-005 a booking back in the feed recovers its cleaning on the new dates`() {
        syncFuture()
        val before = cleaningTask()
        sync(id = otherEvent)
        assertNotNull(taskCancelledAt())

        sync(from = futureFrom, to = futureTo.plusDays(1))

        assertEquals(BookingStatus.Confirmed, booking().status)
        assertEquals(before.id, cleaningTask().id)
        assertEquals(before.from.plusDays(1), cleaningTask().from)
    }

    @Test
    fun `BOOK-005 a cleaning the owner had cancelled stays cancelled when the booking returns`() {
        syncFuture()
        runBlocking { tasksRepository.cancel(cleaningTask().id) }
        sync(id = otherEvent)

        syncFuture()

        assertEquals(BookingStatus.Confirmed, booking().status)
        assertNotNull(taskCancelledAt())
    }

    /** An Airbnb booking the owner typed in, with its auto-created cleaning task. */
    private fun enterByHand() =
        runBlocking {
            bookingService
                .createBookingWithCleaningTask(
                    BookingData(from = futureFrom, to = futureTo, channel = BookingChannel.Airbnb, channelId = channelId),
                    propertyId,
                )
        }

    private fun lastSyncAt(): String? = queryString("SELECT last_sync_at FROM bookings WHERE channel_id = '$channelId'")

    @Test
    fun `BOOK-005 a hand-entered booking never seen in the feed is not cancelled`() {
        enterByHand()
        addAccessCodes("111111")
        stubRevocation()

        sync(id = otherEvent)

        assertEquals(BookingStatus.Confirmed, booking().status)
        assertNull(lastSyncAt())
        assertNull(taskCancelledAt())
        assertEquals(listOf("111111"), remainingCodes())
    }

    @Test
    fun `BOOK-005 a hand-entered booking seen in the feed becomes imported`() {
        enterByHand()

        syncFuture()
        assertNotNull(lastSyncAt())
        assertEquals(1, queryString("SELECT count(*) FROM bookings")?.toInt())

        sync(id = otherEvent)
        assertEquals(BookingStatus.Cancelled, booking().status)
    }

    @Test
    fun `BOOK-005 seeing a booking again records it without touching updated_at`() {
        syncFuture()
        testDBConnection.executeQuery("UPDATE bookings SET last_sync_at = '2026-06-01 10:00:00+00'")
        val before = lastSyncAt()
        pinUpdatedAt()

        syncFuture()

        assertTrue(lastSyncAt() != before)
        assertFalse(wasRewritten())
    }

    @Test
    fun `BOOK-005 a booking missing from the feed is not recorded as seen`() {
        syncFuture()
        testDBConnection.executeQuery("UPDATE bookings SET last_sync_at = '2026-06-01 10:00:00+00'")
        val before = lastSyncAt()

        sync(id = otherEvent)

        assertEquals(before, lastSyncAt())
    }

    @Test
    fun `BOOK-005 codes of a cancelled booking the sync never saw are not revoked`() {
        enterByHand()
        addAccessCodes("111111")
        stubRevocation()
        runBlocking { bookingsRepository.cancelBooking(booking().id) }

        sync(id = otherEvent)

        assertEquals(listOf("111111"), remainingCodes())
    }

    @Test
    fun `BOOK-004 leftover codes of a cancelled direct booking are revoked without any calendar`() {
        enterByHand()
        testDBConnection.executeQuery("UPDATE bookings SET channel = 'direct'")
        addAccessCodes("111111")
        stubRevocation()
        runBlocking { bookingsRepository.cancelBooking(booking().id) }
        testDBConnection.executeQuery("DELETE FROM property_channel_integrations")

        job.execute(null)

        assertEquals(emptyList(), remainingCodes())
    }

    @Test
    fun `Quartz can instantiate the job`() {
        CalendarImportJob::class.java.getDeclaredConstructor().newInstance()
    }
}
