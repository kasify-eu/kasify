package eu.kasify.db.model

import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder

@Serializable(with = BookingChannelSerializer::class)
enum class BookingChannel {
    Airbnb,
    Booking,
    Direct,
    Vrbo,
    Google,

    /**
     * The owner staying in their own home. Not a hospitality contract, so it's never reported to SES
     * Hospedajes, but it's a real stay: it gets cleanings and access codes like any other booking.
     */
    Owner,
    ;

    /** Created in Kasify, which generates its `channel_id`; no external channel owns or syncs it. */
    val isKasifyNative: Boolean
        get() = this == Direct || this == Owner

    companion object {
        val KASIFY_NATIVE: List<BookingChannel> = entries.filter { it.isKasifyNative }
    }
}

object BookingChannelSerializer : KSerializer<BookingChannel> {
    override val descriptor = PrimitiveSerialDescriptor("BookingChannel", PrimitiveKind.STRING)

    override fun deserialize(decoder: Decoder): BookingChannel {
        val value = decoder.decodeString()
        return BookingChannel.entries.find { it.name.equals(value, ignoreCase = true) }
            ?: throw IllegalArgumentException("Invalid BookingChannel: $value")
    }

    override fun serialize(
        encoder: Encoder,
        value: BookingChannel,
    ) {
        encoder.encodeString(value.name)
    }
}
