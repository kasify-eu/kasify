import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useRouteLoaderData, useSearchParams } from "react-router";
import { apiChannel } from "~/lib/channels";
import { DEFAULT_PERIOD, isPeriodKey, type PeriodKey } from "~/lib/list-periods";

/**
 * Per-user dashboard preferences, kept in this browser only (localStorage under
 * `kasify:prefs:<userId>`). They survive reloads and browser restarts and are removed
 * on logout. Nothing here runs on the server: the server always renders the defaults.
 */

export type PreferredCalendarView = "timeline" | "month";

export type Preferences = {
  v: 1;
  calendarView: PreferredCalendarView;
  /** The property last picked in a property filter; null after "All properties". */
  propertyId: string | null;
  /** The period filter, shared by /bookings and /tasks: picking it on one sets both. */
  listPeriod: PeriodKey;
  /** The channel filter, lowercase ("airbnb"), shared by /calendar and /bookings; null for all. */
  channel: string | null;
  /** Sidebar sections ("daily", "manage"…) the user has folded. */
  collapsedNavSections: string[];
};

export const DEFAULT_PREFERENCES: Preferences = {
  v: 1,
  calendarView: "timeline",
  propertyId: null,
  listPeriod: DEFAULT_PERIOD,
  channel: null,
  collapsedNavSections: [],
};

const KEY_PREFIX = "kasify:prefs:";
const CHANGE_EVENT = "kasify:prefs-change";

const storageKey = (userId: string) => `${KEY_PREFIX}${userId}`;

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null; // Storage disabled (privacy mode, blocked cookies).
  }
}

/** The stored value if it is a valid v1 object; anything else is null. */
function parse(raw: string | null): Preferences | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (!value || typeof value !== "object" || value.v !== 1) return null;
    const { calendarView, propertyId } = value;
    if (calendarView !== "timeline" && calendarView !== "month") return null;
    if (propertyId !== null && (typeof propertyId !== "string" || propertyId === "")) return null;
    // Added later within v1: a missing period is the default, an unknown one is invalid.
    const rawPeriod = value.listPeriod;
    if (rawPeriod !== undefined && (typeof rawPeriod !== "string" || !isPeriodKey(rawPeriod))) return null;
    const listPeriod: PeriodKey = rawPeriod ?? DEFAULT_PERIOD;
    const rawChannel = value.channel ?? null; // Missing in older v1 values.
    if (rawChannel !== null && (typeof rawChannel !== "string" || apiChannel(rawChannel)?.toLowerCase() !== rawChannel)) {
      return null;
    }
    const collapsedNavSections = value.collapsedNavSections ?? []; // Missing in older v1 values.
    if (!Array.isArray(collapsedNavSections) || !collapsedNavSections.every((k) => typeof k === "string")) {
      return null;
    }
    return { v: 1, calendarView, propertyId, listPeriod, channel: rawChannel, collapsedNavSections };
  } catch {
    return null;
  }
}

export function readPreferences(userId: string | null | undefined): Preferences {
  const store = storage();
  if (!store || !userId) return DEFAULT_PREFERENCES;
  const raw = store.getItem(storageKey(userId));
  const prefs = parse(raw);
  if (raw !== null && !prefs) store.removeItem(storageKey(userId)); // Invalid or old: drop it.
  return prefs ?? DEFAULT_PREFERENCES;
}

export function updatePreferences(userId: string | null | undefined, changes: Partial<Omit<Preferences, "v">>) {
  const store = storage();
  if (!store || !userId) return;
  const next: Preferences = { ...readPreferences(userId), ...changes, v: 1 };
  try {
    store.setItem(storageKey(userId), JSON.stringify(next));
  } catch {
    return; // Quota or disabled storage: the preference just isn't remembered.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function clearPreferences(userId: string | null | undefined) {
  const store = storage();
  if (!store || !userId) return;
  store.removeItem(storageKey(userId));
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/* ── The signed-in user, for code outside React (the client middleware). ───────────── */

let currentUserId: string | null = null;

export function setPreferencesUser(userId: string | null | undefined) {
  currentUserId = userId ?? null;
}

export function preferencesUser() {
  return currentUserId;
}

/* ── Restoring preferences into a URL. ─────────────────────────────────────────────── */

/** The property filter's URL param on each dashboard page that has one. */
const PROPERTY_PARAMS: Record<string, string> = {
  "/bookings": "property_id",
  "/tasks": "property_id",
  "/guests": "property_id",
};

/**
 * The URL a dashboard page should open at once the saved preferences are applied, or
 * null when nothing changes: the calendar view and the property, period and channel
 * filters. A param already in the URL always wins. The calendar's property and channel
 * are not in here: it filters them on the client, falling back to the saved ones itself.
 */
export function urlWithPreferences(url: URL, prefs: Preferences): string | null {
  const params = new URLSearchParams(url.search);
  let changed = false;
  if (url.pathname === "/calendar" && !params.has("view") && prefs.calendarView === "month") {
    params.set("view", "month");
    changed = true;
  }
  const propertyParam = PROPERTY_PARAMS[url.pathname];
  if (propertyParam && !params.has(propertyParam) && prefs.propertyId) {
    params.set(propertyParam, prefs.propertyId);
    changed = true;
  }
  const period = url.pathname === "/bookings" || url.pathname === "/tasks" ? prefs.listPeriod : null;
  // An explicit from/to (a custom range on /bookings) is a period too: leave it alone.
  if (period && period !== DEFAULT_PERIOD && !params.has("period") && !(params.has("from") && params.has("to"))) {
    params.set("period", period);
    changed = true;
  }
  const channel = url.pathname === "/bookings" ? apiChannel(prefs.channel) : undefined;
  if (channel && !params.has("channel")) {
    params.set("channel", channel);
    changed = true;
  }
  return changed ? `${url.pathname}?${params}${url.hash}` : null;
}

/* ── React hook. ───────────────────────────────────────────────────────────────────── */

function subscribe(onChange: () => void) {
  // CHANGE_EVENT for writes in this tab, `storage` for writes in other tabs.
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

// useSyncExternalStore needs a stable snapshot: re-parse only when the raw value changes.
let cached: { key: string; raw: string | null; prefs: Preferences } | null = null;

function snapshot(userId: string | null): Preferences {
  const store = storage();
  if (!store || !userId) return DEFAULT_PREFERENCES;
  const key = storageKey(userId);
  const raw = store.getItem(key);
  if (cached && cached.key === key && cached.raw === raw) return cached.prefs;
  const prefs = parse(raw) ?? DEFAULT_PREFERENCES;
  cached = { key, raw, prefs };
  return prefs;
}

type DashboardLayoutData = { user: { id: string } | null } | undefined;

/** The signed-in user's preferences and a setter. Defaults on the server and in the first client render. */
export function usePreferences() {
  const userId = useRouteLoaderData<DashboardLayoutData>("layouts/dashboard")?.user?.id ?? null;
  const prefs = useSyncExternalStore(
    subscribe,
    () => snapshot(userId),
    () => DEFAULT_PREFERENCES,
  );
  const update = useCallback(
    (changes: Partial<Omit<Preferences, "v">>) => updatePreferences(userId, changes),
    [userId],
  );
  return [prefs, update] as const;
}

/**
 * Remembers the property picked in a page's property filter and drops a saved property
 * the user can no longer see. `param` is the page's URL param for the filter; pass
 * `propertyIds` once the accessible properties are known (null while unknown).
 */
export function usePropertyMemory(param: string, propertyIds: string[] | null) {
  const [prefs, update] = usePreferences();
  const [searchParams, setSearchParams] = useSearchParams();
  const saved = prefs.propertyId;
  const known = propertyIds?.join(",") ?? null;

  useEffect(() => {
    if (!saved || known === null || known.split(",").includes(saved)) return;
    update({ propertyId: null });
    // Only undo the URL when the preference put it there (it still names the saved id).
    if (searchParams.get(param) === saved) {
      const next = new URLSearchParams(searchParams);
      next.delete(param);
      setSearchParams(next, { replace: true, preventScrollReset: true });
    }
  }, [saved, known, param, searchParams, setSearchParams, update]);

  /** Call with the picked property id, or null for "All properties". */
  return useCallback((propertyId: string | null) => update({ propertyId: propertyId || null }), [update]);
}
