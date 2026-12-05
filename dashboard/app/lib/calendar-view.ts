/**
 * Calendar page (/calendar): windows, bookings and tasks of the GET /calendar response,
 * ready to draw.
 *
 *  - Timeline: 28 days from the Monday of the anchor's week, one row per property.
 *  - Month: Monday-to-Sunday weeks covering one month, one property.
 *
 * Event datetimes are property-local ("YYYY-MM-DDTHH:mm:ss", no zone), so days and
 * times are read from the string, never through Date/timezones.
 */
import dayjs from "dayjs";
import { isCancelledStatus } from "~/lib/booking-tabs";
import { ISO, weekStart } from "~/lib/list-periods";
import type { CalendarEvent, PropertyCalendar } from "~/types/calendar";
import { getCalendarBookingGuestCount, getCalendarBookingGuestName } from "~/types/calendar";
import type { TaskType } from "~/types/tasks";

export const TIMELINE_DAYS = 28;
/** The arrows move the timeline by two weeks. */
export const TIMELINE_STEP_DAYS = 14;

export type CalendarView = "timeline" | "month";

const day = (value: string) => value.slice(0, 10);
const time = (value: string) => (value.length >= 16 ? value.slice(11, 16) : null);

export type BookingState = "current" | "upcoming" | "past" | "cancelled";

export interface CalendarBooking {
  id: string;
  propertyId: string;
  guest: string | null;
  guests: number;
  /** Lowercase channel ("airbnb", "booking", "direct"…), null when the caller can't see it. */
  channel: string | null;
  from: string;
  to: string;
  fromTime: string | null;
  toTime: string | null;
  nights: number;
  state: BookingState;
}

export interface CalendarTask {
  id: string;
  propertyId: string;
  type: TaskType | null;
  date: string;
  from: string | null;
  to: string | null;
}

export interface CalendarRow {
  id: string;
  name: string;
  bookings: CalendarBooking[];
  tasks: CalendarTask[];
}

function bookingState(e: CalendarEvent, today: string): BookingState {
  if (e.booking?.status && isCancelledStatus(e.booking.status)) return "cancelled";
  if (day(e.to) < today) return "past";
  if (day(e.from) <= today) return "current";
  return "upcoming";
}

export function toRows(properties: PropertyCalendar[], today: string): CalendarRow[] {
  return properties.map((p) => {
    const bookings: CalendarBooking[] = [];
    const tasks: CalendarTask[] = [];
    for (const e of p.events) {
      if (e.type === "booking") {
        const b = e.booking;
        bookings.push({
          id: b?.id ?? e.id,
          propertyId: p.id,
          guest: b ? getCalendarBookingGuestName(b) : null,
          guests: b ? getCalendarBookingGuestCount(b) : 0,
          channel: b?.channel ? b.channel.toLowerCase() : null,
          from: day(e.from),
          to: day(e.to),
          fromTime: time(e.from),
          toTime: time(e.to),
          nights: Math.max(0, dayjs(day(e.to)).diff(dayjs(day(e.from)), "day")),
          state: bookingState(e, today),
        });
      } else if (e.type === "task" && e.task) {
        tasks.push({
          id: e.task.id,
          propertyId: p.id,
          type: e.task.task_type ?? null,
          date: day(e.from),
          from: time(e.from),
          to: time(e.to),
        });
      }
    }
    bookings.sort((a, z) => a.from.localeCompare(z.from));
    tasks.sort((a, z) => (a.date + (a.from ?? "")).localeCompare(z.date + (z.from ?? "")));
    return { id: p.id, name: p.name, bookings, tasks };
  });
}

/* ── Windows ─────────────────────────────────────────── */

export function timelineWindow(anchor: string): { start: string; end: string; days: string[] } {
  const start = weekStart(anchor);
  const days = Array.from({ length: TIMELINE_DAYS }, (_, i) => start.add(i, "day").format(ISO));
  return { start: days[0], end: days[days.length - 1], days };
}

/** Weeks (Monday first) covering the month of `monthStart`. */
export function monthWindow(monthStart: string): { start: string; end: string; weeks: string[][] } {
  const first = dayjs(monthStart).startOf("month");
  const start = weekStart(first.format(ISO));
  const last = first.endOf("month");
  const weeks: string[][] = [];
  let cursor = start;
  while (!cursor.isAfter(last, "day")) {
    weeks.push(Array.from({ length: 7 }, (_, i) => cursor.add(i, "day").format(ISO)));
    cursor = cursor.add(7, "day");
  }
  return { start: weeks[0][0], end: weeks[weeks.length - 1][6], weeks };
}

/* ── Timeline geometry ───────────────────────────────── */

export interface Bar {
  booking: CalendarBooking;
  /** Fractions of the window, 0 … 1. */
  left: number;
  width: number;
  cutStart: boolean;
  cutEnd: boolean;
}

/** From the middle of the check-in day to the middle of the check-out day, clipped to the window. */
export function bookingBars(bookings: CalendarBooking[], windowStart: string, days: number): Bar[] {
  const start = dayjs(windowStart);
  const offset = (date: string) => dayjs(date).diff(start, "day") + 0.5;
  return bookings
    .map((booking) => {
      const a = offset(booking.from);
      const z = offset(booking.to);
      const left = Math.max(0, a);
      const right = Math.min(days, z);
      return { booking, left: left / days, width: (right - left) / days, cutStart: a < 0, cutEnd: z > days, ok: right > left };
    })
    .filter((bar) => bar.ok)
    .map(({ ok: _ok, ...bar }) => bar);
}

/** Booked nights of the row inside the window (cancelled stays don't count), as a percentage. */
export function occupancy(bookings: CalendarBooking[], windowDays: string[]): number {
  const nights = new Set<string>();
  for (const b of bookings) {
    if (b.state === "cancelled") continue;
    for (const d of windowDays) if (d >= b.from && d < b.to) nights.add(d);
  }
  return Math.round((nights.size / windowDays.length) * 100);
}

export const overlapsWindow = (b: CalendarBooking, start: string, end: string) => b.from <= end && b.to >= start;
