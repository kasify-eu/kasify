/**
 * Date helpers for the Reservas and Tareas lists: period ranges for the filters
 * and the time groups ("Esta semana", "Próxima semana", months…).
 * Dates are plain "YYYY-MM-DD" strings; `today` comes from the loader so the
 * server and client render the same groups.
 */
import dayjs, { type Dayjs } from "dayjs";

export const ISO = "YYYY-MM-DD";

/**
 * The period filter of Reservas and Tareas: one list for both pages.
 * Each period is a date range around today; every status tab and its count use it.
 */
export const PERIOD_KEYS = ["last7d", "7d", "30d", "3m", "12m"] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];
export const DEFAULT_PERIOD: PeriodKey = "30d";

export function isPeriodKey(value: string | null): value is PeriodKey {
  return (PERIOD_KEYS as readonly string[]).includes(value ?? "");
}

/** The period in the URL, or the default one for missing, old or unknown values. */
export function parsePeriod(value: string | null): PeriodKey {
  return isPeriodKey(value) ? value : DEFAULT_PERIOD;
}

/** First and last day of the period, both included. */
export function periodRange(today: string, period: PeriodKey): [string, string] {
  const d = dayjs(today);
  switch (period) {
    case "last7d":
      return [d.subtract(7, "day").format(ISO), today];
    case "7d":
      return [today, d.add(7, "day").format(ISO)];
    case "30d":
      return [today, d.add(30, "day").format(ISO)];
    case "3m":
      return [today, d.add(3, "month").format(ISO)];
    case "12m":
      return [today, d.add(12, "month").format(ISO)];
  }
}

/** Options for the period menu, in display order. */
export function periodOptions(t: (key: string) => string) {
  return PERIOD_KEYS.map((p) => ({ value: p, label: t(`lists.period.${p}`) }));
}

/** Monday of the week that holds `date`. */
export function weekStart(date: string): Dayjs {
  const d = dayjs(date);
  const offset = (d.day() + 6) % 7; // Monday = 0
  return d.subtract(offset, "day");
}

export interface TimeGroup<T> {
  key: string;
  /** Translation key + values for the title. */
  titleKey: string;
  titleValues?: Record<string, string>;
  /** Optional date range shown next to the title, e.g. "1–7 dic". */
  range?: [Dayjs, Dayjs];
  tone?: "accent" | "warning";
  items: T[];
}

/**
 * Upcoming groups by the item's date: overdue (before today, only when `overdueKey`
 * is given), this week, next week, later this month, then one group per month.
 * Items keep their order; groups appear in time order.
 */
export function groupUpcoming<T>(
  items: T[],
  dateOf: (item: T) => string,
  today: string,
  options: { overdueKey?: string; startOf?: (item: T) => string } = {},
): TimeGroup<T>[] {
  const monday = weekStart(today);
  const sunday = monday.add(6, "day");
  const nextSunday = sunday.add(7, "day");
  const todayD = dayjs(today);
  const groups = new Map<string, TimeGroup<T>>();
  const order: string[] = [];

  const push = (key: string, make: () => Omit<TimeGroup<T>, "items" | "key">, item: T) => {
    let group = groups.get(key);
    if (!group) {
      group = { key, ...make(), items: [] };
      groups.set(key, group);
      order.push(key);
    }
    group.items.push(item);
  };

  for (const item of items) {
    const date = dayjs(dateOf(item));
    if (options.overdueKey && date.isBefore(todayD, "day")) {
      push("overdue", () => ({ titleKey: options.overdueKey!, tone: "warning" }), item);
    } else if (!date.isAfter(sunday, "day")) {
      // Includes anything that started earlier and is still running.
      push("thisWeek", () => ({ titleKey: "lists.group.thisWeek", range: [monday, sunday], tone: "accent" }), item);
    } else if (!date.isAfter(nextSunday, "day")) {
      push("nextWeek", () => ({ titleKey: "lists.group.nextWeek", range: [sunday.add(1, "day"), nextSunday] }), item);
    } else if (date.isSame(todayD, "month")) {
      push(
        "laterThisMonth",
        () => ({
          titleKey: "lists.group.laterInMonth",
          titleValues: { month: "" },
          range: [nextSunday.add(1, "day"), todayD.endOf("month")],
        }),
        item,
      );
    } else {
      const key = date.format("YYYY-MM");
      push(key, () => ({ titleKey: "lists.group.month", range: [date.startOf("month"), date.endOf("month")] }), item);
    }
  }

  const rank = (key: string) => (key === "overdue" ? 0 : key === "thisWeek" ? 1 : key === "nextWeek" ? 2 : key === "laterThisMonth" ? 3 : 4);
  return order
    .map((key) => groups.get(key)!)
    .sort((a, b) => rank(a.key) - rank(b.key) || a.key.localeCompare(b.key));
}

/**
 * One group per month. "desc": newest month first, items newest first.
 * "asc": keeps the items' order (oldest first). `keyPrefix` keeps keys unique when
 * these groups are shown after other groups.
 */
export function groupByMonth<T>(
  items: T[],
  dateOf: (item: T) => string,
  order: "asc" | "desc" = "desc",
  keyPrefix = "",
): TimeGroup<T>[] {
  const sorted = order === "desc" ? [...items].sort((a, b) => dateOf(b).localeCompare(dateOf(a))) : items;
  const groups: TimeGroup<T>[] = [];
  for (const item of sorted) {
    const date = dayjs(dateOf(item));
    const key = keyPrefix + date.format("YYYY-MM");
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      group = { key, titleKey: "lists.group.month", range: [date.startOf("month"), date.endOf("month")], items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

/** Past items: one group per month, newest first; items newest first. */
export function groupByMonthDesc<T>(items: T[], dateOf: (item: T) => string): TimeGroup<T>[] {
  return groupByMonth(items, dateOf, "desc");
}

/** "1–7 dic" or "29 dic – 4 ene". */
export function formatRange([start, end]: [Dayjs, Dayjs], lang: string): string {
  const s = start.locale(lang);
  const e = end.locale(lang);
  if (s.isSame(e, "month")) return `${s.format("D")}–${e.format("D MMM").replace(".", "")}`;
  return `${s.format("D MMM").replace(".", "")} – ${e.format("D MMM").replace(".", "")}`;
}

/** Month group title: "Enero" this year, "Enero 2027" otherwise. */
export function monthTitle(date: Dayjs, today: string, lang: string): string {
  const d = date.locale(lang);
  const name = d.format("MMMM");
  return d.isSame(dayjs(today), "year") ? name : `${name} ${d.format("YYYY")}`;
}

/** The visible title of a group. */
export function groupTitle<T>(
  group: TimeGroup<T>,
  today: string,
  lang: string,
  t: (key: string, values?: Record<string, unknown>) => string,
): string {
  if (group.key === "laterThisMonth") {
    return t("lists.group.laterInMonth", { month: dayjs(today).locale(lang).format("MMMM") });
  }
  if (group.titleKey === "lists.group.month" && group.range) {
    return monthTitle(group.range[0], today, lang);
  }
  return t(group.titleKey, group.titleValues);
}
