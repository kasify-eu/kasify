/** Booking channels as the API names them (the /bookings channel filter sends these). */
export const BOOKING_CHANNELS = ["Airbnb", "Booking", "Vrbo", "Google", "Direct", "Owner"] as const;

/** The API name of a lowercase channel ("airbnb" → "Airbnb"), undefined when unknown. */
export function apiChannel(channel: string | null | undefined) {
  return BOOKING_CHANNELS.find((c) => c.toLowerCase() === channel?.toLowerCase());
}
