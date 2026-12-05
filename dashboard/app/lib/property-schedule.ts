/**
 * Property detail page: the property's bookings and tasks as one schedule.
 *
 *  - `upcomingEvents`: check-ins, check-outs and tasks from today on, in date order, with the
 *    check-out flagged when no cleaning is scheduled before the next arrival;
 *  - `stripBars`: the bookings and tasks of a window, as fractions of that window (60-day strip).
 *
 * Dates are compared as "YYYY-MM-DD" strings. Task datetimes are property-local with a "Z"
 * suffix, so their date and time are read from the string, never through Date/timezones.
 */
import dayjs from "dayjs";
import { isCancelledStatus } from "~/lib/booking-tabs";
import { ISO } from "~/lib/list-periods";
import type { Booking } from "~/types/bookings";
import type { Task } from "~/types/tasks";

export const STRIP_DAYS = 60;

const day = (value: string) => value.slice(0, 10);
export const taskDate = (task: Task) => day(task.from);
export const taskTime = (value: string) => (value.length >= 16 ? value.slice(11, 16) : null);

export const isTaskCancelled = (task: Task) => !!task.cancelled_at;

export type EventKind = "checkin" | "checkout" | "task";

export interface PropertyEvent {
  key: string;
  kind: EventKind;
  date: string;
  booking?: Booking;
  task?: Task;
  /** Check-in of the stay running today. */
  inProgress?: boolean;
  /** Check-out with no cleaning scheduled before the next arrival. */
  missingCleaning?: boolean;
}

/** Same-day order: departures, then tasks, then arrivals (how a turnover day happens). */
const KIND_ORDER: Record<EventKind, number> = { checkout: 0, task: 1, checkin: 2 };

export function upcomingEvents(bookings: Booking[], tasks: Task[], today: string): PropertyEvent[] {
  const stays = bookings
    .filter((b) => !isCancelledStatus(b.status))
    .sort((a, b) => day(a.from).localeCompare(day(b.from)));
  const cleanings = tasks.filter((t) => t.task_type === "cleaning" && !isTaskCancelled(t)).map(taskDate);

  const events: PropertyEvent[] = [];
  for (const b of stays) {
    const from = day(b.from);
    const to = day(b.to);
    if (to < today) continue;
    events.push({ key: `in-${b.id}`, kind: "checkin", date: from, booking: b, inProgress: from < today || undefined });

    // The next arrival after this departure (same-day turnovers included).
    const nextArrival = stays.map((s) => day(s.from)).find((d) => d >= to && d !== from);
    const until = nextArrival ?? dayjs(to).add(14, "day").format(ISO);
    const cleaned = cleanings.some((d) => d >= to && d <= until);
    events.push({ key: `out-${b.id}`, kind: "checkout", date: to, booking: b, missingCleaning: !cleaned || undefined });
  }
  for (const task of tasks) {
    if (isTaskCancelled(task) || taskDate(task) < today) continue;
    events.push({ key: `task-${task.id}`, kind: "task", date: taskDate(task), task });
  }
  return events.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      (a.task && b.task ? a.task.from.localeCompare(b.task.from) : 0),
  );
}

export interface StripBar {
  key: string;
  /** Fractions of the window, 0 … 1. */
  left: number;
  width: number;
  /** The bar starts / ends inside the window (show the arrival / departure mark). */
  startsInside: boolean;
  endsInside: boolean;
  booking?: Booking;
  task?: Task;
}

/**
 * Bookings run from midday of the check-in day to midday of the check-out day, so a
 * same-day turnover shows as two bars touching.
 */
export function bookingBars(bookings: Booking[], windowStart: string, days: number = STRIP_DAYS): StripBar[] {
  const start = dayjs(windowStart);
  const offset = (date: string) => dayjs(date).diff(start, "day") + 0.5;
  return bookings
    .filter((b) => !isCancelledStatus(b.status))
    .map((b) => {
      const a = offset(day(b.from));
      const z = offset(day(b.to));
      const left = Math.max(0, a);
      const right = Math.min(days, z);
      return { b, a, z, left, right };
    })
    .filter(({ left, right }) => right > left)
    .map(({ b, a, z, left, right }) => ({
      key: b.id,
      left: left / days,
      width: (right - left) / days,
      startsInside: a >= 0,
      endsInside: z <= days,
      booking: b,
    }));
}

/** Tasks as short bars over their scheduled hours (at least a few hours wide to stay visible). */
export function taskBars(tasks: Task[], windowStart: string, days: number = STRIP_DAYS): StripBar[] {
  const start = dayjs(windowStart);
  const hours = (value: string) => {
    const t = taskTime(value) ?? "12:00";
    return Number(t.slice(0, 2)) + Number(t.slice(3, 5)) / 60;
  };
  return tasks
    .filter((task) => !isTaskCancelled(task))
    .map((task) => {
      const d = dayjs(taskDate(task)).diff(start, "day");
      const a = d + hours(task.from) / 24;
      const z = Math.max(a + 4 / 24, dayjs(day(task.to)).diff(start, "day") + hours(task.to) / 24);
      return { task, a, z };
    })
    .filter(({ a }) => a >= 0 && a < days)
    .map(({ task, a, z }) => ({
      key: task.id,
      left: a / days,
      width: (Math.min(days, z) - a) / days,
      startsInside: true,
      endsInside: true,
      task,
    }));
}
