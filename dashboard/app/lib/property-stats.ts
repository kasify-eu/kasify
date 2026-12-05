/**
 * Per-property stats for the Alojamientos cards, computed from ONE list of bookings
 * covering [today, today + days): who is staying now, the next arrival and how many
 * of those nights are booked.
 *
 * Stays are counted by nights: a booking from D1 to D2 occupies the nights D1 … D2-1,
 * so a guest checking out today no longer counts as "staying now".
 */
import dayjs from "dayjs";
import { isCancelledStatus } from "~/lib/booking-tabs";
import { ISO } from "~/lib/list-periods";

export const OCCUPANCY_DAYS = 30;

interface BookingLike {
  property: { id: string };
  from: string;
  to: string;
  status: string;
  guest_first_name: string | null;
  guest_last_name?: string | null;
}

export interface PropertyStay {
  /** Null when the caller can't see personal data (staff) or the booking has no name. */
  guest: string | null;
  from: string;
  to: string;
}

export interface PropertyStats {
  current: PropertyStay | null;
  next: PropertyStay | null;
  /** Booked nights in the window, 0 … days. */
  bookedNights: number;
  days: number;
}

const day = (value: string) => value.slice(0, 10);

function toStay(b: BookingLike): PropertyStay {
  const guest = [b.guest_first_name, b.guest_last_name].filter(Boolean).join(" ").trim();
  return { guest: guest || null, from: day(b.from), to: day(b.to) };
}

export function computePropertyStats(
  bookings: BookingLike[],
  today: string,
  days: number = OCCUPANCY_DAYS,
): Record<string, PropertyStats> {
  const end = dayjs(today).add(days, "day").format(ISO);
  const result: Record<string, PropertyStats> = {};
  const nights: Record<string, Set<string>> = {};

  const sorted = bookings
    .filter((b) => !isCancelledStatus(b.status))
    .sort((a, b) => day(a.from).localeCompare(day(b.from)));

  for (const b of sorted) {
    const id = b.property.id;
    const from = day(b.from);
    const to = day(b.to);
    if (to <= today || from >= end) continue;

    const stats = (result[id] ??= { current: null, next: null, bookedNights: 0, days });
    if (from <= today && today < to) {
      stats.current ??= toStay(b);
    } else if (from > today && !stats.next) {
      stats.next = toStay(b);
    }

    // A Set so overlapping bookings never count a night twice.
    const set = (nights[id] ??= new Set());
    let d = dayjs(from < today ? today : from);
    const last = to < end ? to : end;
    while (d.format(ISO) < last) {
      set.add(d.format(ISO));
      d = d.add(1, "day");
    }
    stats.bookedNights = set.size;
  }
  return result;
}
