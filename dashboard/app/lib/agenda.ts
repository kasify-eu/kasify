import type { Activity, TimelineGroup } from "~/types/activities";

/**
 * Time zone the Agenda header uses for "today" and the greeting. Server and
 * client format the same instant (the loader's `now`) in this zone, so the SSR
 * markup and the hydrated markup always match.
 */
export const AGENDA_TIME_ZONE = "Europe/Madrid";

export type DayPart = "morning" | "afternoon" | "evening";

function zonedParts(now: Date): { hour: number; minute: number; weekday: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: AGENDA_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return {
    hour: Number(get("hour")),
    minute: Number(get("minute")),
    // ISO weekday: Monday = 1 … Sunday = 7
    weekday: weekdays.indexOf(get("weekday")) + 1,
  };
}

/** "Buenos días" before 14:00, "Buenas tardes" until 21:00, "Buenas noches" after. */
export function dayPart(now: Date): DayPart {
  const { hour } = zonedParts(now);
  if (hour < 14) return "morning";
  if (hour < 21) return "afternoon";
  return "evening";
}

/** "viernes, 4 de diciembre" (uppercased in CSS). */
export function formatTodayEyebrow(now: Date, lang: string): string {
  return now.toLocaleDateString(lang, {
    timeZone: AGENDA_TIME_ZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

/** Current time as "HH:mm", comparable with `Activity.time`. */
export function currentHourMinute(now: Date): string {
  const { hour, minute } = zonedParts(now);
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export type AgendaCounts = {
  checkinsTomorrow: number;
  checkoutsThisWeek: number;
  cleaningsScheduled: number;
};

/** Header chip counts, computed from the timeline the Agenda already loads. */
export function computeAgendaCounts(timeline: TimelineGroup[], now: Date): AgendaCounts {
  // Days left in the current (Monday-first) week, today included at offset 0.
  const daysToSunday = 7 - zonedParts(now).weekday;
  let checkinsTomorrow = 0;
  let checkoutsThisWeek = 0;
  let cleaningsScheduled = 0;
  for (const group of timeline) {
    if (group.date_offset < 0) continue;
    for (const a of group.activities) {
      if (a.type === "check_in" && group.date_offset === 1) checkinsTomorrow++;
      if (a.type === "check_out" && group.date_offset <= daysToSunday) checkoutsThisWeek++;
      if (a.type === "cleaning") cleaningsScheduled++;
    }
  }
  return { checkinsTomorrow, checkoutsThisWeek, cleaningsScheduled };
}

const KIND_ORDER: Activity["type"][] = [
  "current_guest",
  "check_out",
  "cleaning",
  "maintenance",
  "check_in",
  "booking",
];

/** Chronological order inside a day; ongoing stays pinned on top. */
export function sortDayActivities(activities: Activity[]): Activity[] {
  return [...activities].sort((a, b) => {
    // current_guest has no real time (renders as "now"); keep it pinned on top.
    const aOngoing = a.type === "current_guest";
    const bOngoing = b.type === "current_guest";
    if (aOngoing !== bOngoing) return aOngoing ? -1 : 1;

    const byTime = (a.time ?? "").localeCompare(b.time ?? "");
    if (byTime !== 0) return byTime;
    return KIND_ORDER.indexOf(a.type) - KIND_ORDER.indexOf(b.type);
  });
}

/**
 * The very next upcoming event across the whole timeline: the first dated
 * activity (ongoing stays excluded) that is not already past today.
 */
export function findNextEvent(
  timeline: TimelineGroup[],
  now: Date,
): { groupDate: string; activityId: string } | null {
  const nowHm = currentHourMinute(now);
  for (const group of timeline) {
    if (group.date_offset < 0) continue;
    for (const a of sortDayActivities(group.activities)) {
      if (a.type === "current_guest") continue;
      if (group.date_offset === 0 && a.time && a.time.slice(0, 5) < nowHm) continue;
      return { groupDate: group.date, activityId: a.id };
    }
  }
  return null;
}

/** Stable per-property palette; the first property is always indigo. */
const PROPERTY_COLORS = [
  "#4F46E5", // indigo-600
  "#0D9488", // teal-600
  "#D97706", // amber-600
  "#DB2777", // pink-600
  "#0284C7", // sky-600
  "#7C3AED", // violet-600
  "#059669", // emerald-600
  "#DC2626", // red-600
];

export function propertyColor(propertyId: string, orderedPropertyIds: string[]): string {
  let index = orderedPropertyIds.indexOf(propertyId);
  if (index < 0) {
    // Unknown property: derive a deterministic slot from its id.
    index = 0;
    for (const ch of propertyId) index = (index * 31 + ch.charCodeAt(0)) >>> 0;
  }
  return PROPERTY_COLORS[index % PROPERTY_COLORS.length];
}
