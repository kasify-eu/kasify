/**
 * Status tabs of the Reservas list (Todas / Próximas / En curso / Pasadas / Canceladas),
 * as GET /bookings filters: each tab is one API query, and its count is that query's total.
 *  - cancelled bookings only ever count under "cancelled";
 *  - "all" holds every booking of the period, cancelled included;
 *  - the other tabs only hold confirmed bookings.
 */
import dayjs from "dayjs";
import { ISO, periodRange, type PeriodKey } from "~/lib/list-periods";

export const BOOKING_TABS = ["all", "upcoming", "current", "past", "cancelled"] as const;
export type BookingTab = (typeof BOOKING_TABS)[number];

export type DateRange = [string, string];

export function isCancelledStatus(status: string): boolean {
  return status.toLowerCase() === "cancelled";
}

/**
 * The [from, to] window of a tab for a period (inclusive, "YYYY-MM-DD"): the period
 * itself, cut to what the tab can hold. A tab the period can't reach gets an empty
 * window (from > to), e.g. "past" over "next 30 days".
 */
export function tabRange(tab: BookingTab, today: string, period: PeriodKey): DateRange {
  const [from, to] = periodRange(today, period);
  switch (tab) {
    case "all":
    case "cancelled":
      return [from, to];
    case "upcoming":
      return [from > today ? from : today, to];
    case "current":
      return [today, today];
    case "past": {
      const yesterday = dayjs(today).subtract(1, "day").format(ISO);
      return [from, to < yesterday ? to : yesterday];
    }
  }
}

export interface TabQuery {
  from: string;
  to: string;
  status?: "confirmed" | "cancelled";
  checkoutBefore?: string;
  sortDescending?: boolean;
}

/**
 * The GET /bookings filters of a tab over [from, to] (overlap semantics). Null when the
 * tab can't hold anything in that window (e.g. "past" over a future period).
 * Past and cancelled come newest first; the others by check-in.
 */
export function tabQuery(tab: BookingTab, [from, to]: DateRange, today: string): TabQuery | null {
  if (from > to) return null;
  switch (tab) {
    case "all":
      return { from, to };
    case "upcoming":
      // Includes stays already running: they still need attention this week.
      return { from, to, status: "confirmed" };
    case "current":
      return { from: today, to: today, status: "confirmed" };
    case "past":
      return { from, to, status: "confirmed", checkoutBefore: today, sortDescending: true };
    case "cancelled":
      return { from, to, status: "cancelled", sortDescending: true };
  }
}
