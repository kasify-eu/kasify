package eu.kasify.model.api.requests

import eu.kasify.db.model.BookingChannel
import eu.kasify.db.model.BookingStatus
import kotlinx.datetime.LocalDate
import kotlin.uuid.Uuid

data class BookingsFilters(
    val from: LocalDate? = null,
    val to: LocalDate? = null,
    val propertyId: Uuid? = null,
    val query: String? = null,
    val channel: BookingChannel? = null,
    val status: BookingStatus? = null,
    /** Only stays whose check-out date is before this day (exclusive). */
    val checkoutBefore: LocalDate? = null,
    /** Newest check-in first. */
    val sortDescending: Boolean = false,
)
