package eu.kasify.model

import eu.kasify.db.model.BookingChannel
import eu.kasify.db.model.BookingStatus
import java.time.LocalDate

/**
 * The fields of an imported booking that its channel owns (BOOK-005). Everything else (stay times,
 * guest details, guest counts, ...) belongs to Kasify, so the calendar sync must neither compare nor
 * write it.
 */
data class ChannelBookingUpdate(
    val from: LocalDate,
    val to: LocalDate,
    val channel: BookingChannel,
    val notes: String,
    val status: BookingStatus = BookingStatus.Confirmed,
)
