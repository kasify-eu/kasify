/**
 * Status tabs of the Reservas list (Todas / Próximas / En curso / Pasadas / Canceladas).
 *
 * The API can't filter bookings by status, so the list loads every booking in the
 * period once and this module splits it into the tabs. That keeps the
 * counts consistent with each other and with the rows shown:
 *  - cancelled bookings only ever count under "cancelled";
 *  - "all" holds every booking of the period, cancelled included;
 *  - the other tabs only hold non-cancelled bookings.
 */
import dayjs from "dayjs";
import { ISO, periodEnd, periodStart, type PeriodKey } from "~/lib/list-periods";

export const BOOKING_TABS = ["all", "upcoming", "current", "past", "cancelled"] as const;
export type BookingTab = (typeof BOOKING_TABS)[number];

export type DateRange = [string, string];

interface StayLike {
  from: string;
  to: string;
  status: string;
}

export function isCancelledStatus(status: string): boolean {
  return status.toLowerCase() === "cancelled";
}

/** The [from, to] window of a tab for a period (inclusive, "YYYY-MM-DD"). */
export function tabRange(tab: BookingTab, today: string, period: PeriodKey): DateRange {
  switch (tab) {
    case "all":
      return [periodStart(today, period), periodEnd(today, period)];
    case "upcoming":
      return [today, periodEnd(today, period)];
    case "current":
      return [today, today];
    case "past":
      return [periodStart(today, period), dayjs(today).subtract(1, "day").format(ISO)];
    case "cancelled":
      return [periodStart(today, period), periodEnd(today, period)];
  }
}

/** One window that covers every tab's range: what the loader fetches. */
export function coveringRange(ranges: DateRange[]): DateRange {
  return [
    ranges.map((r) => r[0]).reduce((a, b) => (a < b ? a : b)),
    ranges.map((r) => r[1]).reduce((a, b) => (a > b ? a : b)),
  ];
}

const overlaps = (b: StayLike, [from, to]: DateRange) => b.from <= to && b.to >= from;

/** Whether a booking belongs to a tab, given that tab's range. */
export function inTab(b: StayLike, tab: BookingTab, range: DateRange, today: string): boolean {
  const cancelled = isCancelledStatus(b.status);
  switch (tab) {
    case "all":
      return overlaps(b, range);
    case "cancelled":
      return cancelled && overlaps(b, range);
    case "current":
      return !cancelled && b.from <= today && today <= b.to;
    case "upcoming":
      // Includes stays already running: they still need attention this week.
      return !cancelled && b.to >= today && overlaps(b, range);
    case "past":
      return !cancelled && b.to < today && overlaps(b, range);
  }
}

/**
 * Splits bookings into the tabs. Past and cancelled: newest first. Upcoming and current:
 * by check-in. All: stays that haven't ended by check-in, then ended ones newest first
 * (the order the list groups them in).
 */
export function splitByTab<T extends StayLike>(
  bookings: T[],
  ranges: Record<BookingTab, DateRange>,
  today: string,
): Record<BookingTab, T[]> {
  const result = { all: [], upcoming: [], current: [], past: [], cancelled: [] } as Record<BookingTab, T[]>;
  for (const tab of BOOKING_TABS) {
    result[tab] = bookings.filter((b) => inTab(b, tab, ranges[tab], today));
  }
  result.past.sort((a, b) => b.from.localeCompare(a.from));
  result.cancelled.sort((a, b) => b.from.localeCompare(a.from));
  const ahead = result.all.filter((b) => b.to >= today);
  const ended = result.all.filter((b) => b.to < today).sort((a, b) => b.from.localeCompare(a.from));
  result.all = [...ahead, ...ended];
  return result;
}
