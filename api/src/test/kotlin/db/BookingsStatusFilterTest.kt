package eu.kasify.db

import eu.kasify.TEST_ACCOUNT_1_PROPERTY_1
import eu.kasify.db.model.BookingStatus
import eu.kasify.model.api.requests.BookingsFilters
import eu.kasify.routes.BaseRouteDBTests
import io.perracodex.exposed.pagination.Pageable
import kotlinx.coroutines.runBlocking
import kotlinx.datetime.LocalDate
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.uuid.Uuid

/**
 * The filters behind the dashboard's status tabs: `status`, `checkout_before` and
 * `sort_descending` on top of the date-overlap filter.
 */
class BookingsStatusFilterTest : BaseRouteDBTests() {
    private val repository = BookingsRepository()
    private val propertyId = TEST_ACCOUNT_1_PROPERTY_1.id
    private val pageable = Pageable(page = 0, position = null, size = 100)

    private fun insertBooking(
        bookingId: Uuid,
        checkin: String,
        checkout: String,
        status: String = "confirmed",
    ) {
        val eventId = Uuid.random()
        testDBConnection.executeQuery(
            "INSERT INTO public.calendar_events (id, property_id, from_datetime, to_datetime, type, created_at, updated_at) " +
                "VALUES('$eventId', '$propertyId', '$checkin', '$checkout', 'booking', now(), now())",
        )
        testDBConnection.executeQuery(
            "INSERT INTO public.bookings " +
                "(id, calendar_event_id, property_id, channel, channel_id, status, created_at, updated_at) " +
                "VALUES ('$bookingId', '$eventId', '$propertyId', 'direct', 'ref-$bookingId', '$status', now(), now())",
        )
    }

    private suspend fun ids(filters: BookingsFilters): List<Uuid> = repository.getBookings(filters.copy(propertyId = propertyId), pageable).content.map { it.id }

    // "Today" is 2031-03-10 in these tests: far from any seeded booking.
    private val ended = Uuid.random() // 2031-03-01 → 2031-03-05
    private val endsToday = Uuid.random() // 2031-03-08 → 2031-03-10
    private val upcoming = Uuid.random() // 2031-03-15 → 2031-03-18
    private val cancelled = Uuid.random() // 2031-03-12 → 2031-03-14, cancelled

    private fun seed() {
        insertBooking(ended, "2031-03-01T15:00:00Z", "2031-03-05T10:00:00Z")
        insertBooking(endsToday, "2031-03-08T15:00:00Z", "2031-03-10T10:00:00Z")
        insertBooking(upcoming, "2031-03-15T15:00:00Z", "2031-03-18T10:00:00Z")
        insertBooking(cancelled, "2031-03-12T15:00:00Z", "2031-03-14T10:00:00Z", status = "cancelled")
    }

    private val march = BookingsFilters(from = LocalDate.parse("2031-03-01"), to = LocalDate.parse("2031-03-31"))

    @Test
    fun `status keeps only the bookings with that status`() =
        runBlocking {
            seed()
            assertEquals(listOf(ended, endsToday, upcoming), ids(march.copy(status = BookingStatus.Confirmed)))
            assertEquals(listOf(cancelled), ids(march.copy(status = BookingStatus.Cancelled)))
            assertEquals(4, ids(march).size)
        }

    @Test
    fun `checkout_before keeps only stays that ended before that day`() =
        runBlocking {
            seed()
            val past = march.copy(status = BookingStatus.Confirmed, checkoutBefore = LocalDate.parse("2031-03-10"))
            // A stay checking out on that day is still in progress, not past.
            assertEquals(listOf(ended), ids(past))
        }

    @Test
    fun `sort_descending lists the newest check-in first`() =
        runBlocking {
            seed()
            assertEquals(
                listOf(upcoming, cancelled, endsToday, ended),
                ids(march.copy(sortDescending = true)),
            )
        }
}
