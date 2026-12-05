import { IconBuildingCommunity, IconCalendarMonth, IconLayoutRows } from "@tabler/icons-react";
import dayjs from "dayjs";
import "dayjs/locale/es";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLoaderData, useNavigate, useRevalidator, useSearchParams } from "react-router";
import type { Route } from "./+types/calendar";
import { BookingDetailsPanel } from "~/components/booking-details-panel";
import {
  BookingCard,
  CalendarLegend,
  CalendarNav,
  CalendarRoot,
  MonthGrid,
  Timeline,
  calendarClasses,
} from "~/components/calendar-view";
import { channelLabel } from "~/components/list-kit/channel";
import { ListEmpty, ListHeader, ListPage, PillMenu, type PillOption } from "~/components/list-kit";
import { TaskCreateDrawer } from "~/components/task-create-drawer";
import { TaskDetailsPanel } from "~/components/task-details-panel";
import { propertyColor } from "~/lib/agenda";
import { ApiClient, createApiConfig, throwIfRateLimited } from "~/lib/api-client";
import {
  TIMELINE_STEP_DAYS,
  monthWindow,
  overlapsWindow,
  timelineWindow,
  toRows,
  type CalendarBooking,
  type CalendarView,
} from "~/lib/calendar-view";
import { ISO, weekStart } from "~/lib/list-periods";
import { apiChannel } from "~/lib/channels";
import { usePreferences, usePropertyMemory } from "~/lib/preferences";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Kasify | Calendar" }];
}

const DATE_PARAM = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_PARAM = /^\d{4}-(0[1-9]|1[0-2])$/;

const parseView = (value: string | null): CalendarView => (value === "month" ? "month" : "timeline");

/**
 * The visible window comes from the URL: `?view=month&month=YYYY-MM` or the timeline's
 * `?start=YYYY-MM-DD` (any day of its first week). One GET /calendar for exactly that window.
 */
function windowFor(url: URL, today: string) {
  const view = parseView(url.searchParams.get("view"));
  if (view === "month") {
    const month = url.searchParams.get("month");
    const monthStart = month && MONTH_PARAM.test(month) ? `${month}-01` : `${today.slice(0, 7)}-01`;
    return { view, anchor: monthStart, ...monthWindow(monthStart) };
  }
  const start = url.searchParams.get("start");
  const anchor = start && DATE_PARAM.test(start) && dayjs(start).isValid() ? start : today;
  const { start: from, end } = timelineWindow(anchor);
  return { view, anchor: from, start: from, end };
}

export async function loader({ request }: Route.LoaderArgs) {
  const apiClient = await ApiClient.createAuthenticated(request, createApiConfig());
  const today = dayjs().format(ISO);
  const window = windowFor(new URL(request.url), today);
  const { data } = await apiClient.getCalendarEvents({ from: window.start, to: window.end }).catch((error) => {
    throwIfRateLimited(error);
    throw error;
  });
  return { response: data, today, view: window.view, anchor: window.anchor };
}

const ALL = "all";

export default function CalendarPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("es") ? "es" : "en";
  const { response, today, view, anchor } = useLoaderData<typeof loader>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const revalidator = useRevalidator();

  const [pick, setPick] = useState<{ booking: CalendarBooking; anchor: DOMRect } | null>(null);
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [create, setCreate] = useState<{ propertyId: string | null; date: Date | null } | null>(null);
  const closePick = useCallback(() => setPick(null), []);
  const [prefs, updatePrefs] = usePreferences();

  const allRows = useMemo(() => toRows(response.properties, today), [response, today]);
  const propertyIds = allRows.map((r) => r.id);
  const colors = Object.fromEntries(propertyIds.map((id) => [id, propertyColor(id, propertyIds)]));
  const rememberProperty = usePropertyMemory("property", propertyIds);

  const go = (next: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(next)) {
      if (value === null || value === "") params.delete(key);
      else params.set(key, value);
    }
    setPick(null);
    const s = params.toString();
    navigate(s ? `?${s}` : ".", { preventScrollReset: true });
  };

  if (allRows.length === 0) {
    return (
      <ListPage>
        <ListHeader title={t("calendar.title")} />
        <ListEmpty
          icon={<IconBuildingCommunity size={26} stroke={1.75} />}
          title={t("calendar.emptyNoPropertiesTitle")}
          text={t("calendar.emptyNoPropertiesSubtitle")}
          action={{ label: t("calendar.addProperty"), to: "/properties/new" }}
        />
      </ListPage>
    );
  }

  /* Filters: channel for both views (client-side, within the fetched window); property for the month. */
  const channels = [...new Set(allRows.flatMap((r) => r.bookings.map((b) => b.channel)).filter((c): c is string => !!c))].sort();
  const channelParam = searchParams.get("channel");
  // The URL's channel, else the one remembered from any channel filter (when this window has it).
  const wantedChannel = channelParam ?? prefs.channel;
  const channel = wantedChannel && channels.includes(wantedChannel) ? wantedChannel : ALL;
  const rows =
    channel === ALL
      ? allRows
      : allRows.map((r) => ({ ...r, bookings: r.bookings.filter((b) => b.channel === channel) }));
  const propertyParam = searchParams.get("property");
  // The URL's property, else the one remembered from any property filter, else the first.
  const monthRow = rows.find((r) => r.id === (propertyParam ?? prefs.propertyId)) ?? rows[0];

  /* Window. */
  const timeline = timelineWindow(anchor);
  const month = monthWindow(anchor);
  const visibleRows = view === "month" ? [monthRow] : rows;
  const [winStart, winEnd] = view === "month" ? [month.start, month.end] : [timeline.start, timeline.end];
  const visibleBookings = visibleRows.flatMap((r) =>
    r.bookings.filter((b) => b.state !== "cancelled" && overlapsWindow(b, winStart, winEnd)),
  );

  const rangeLabel =
    view === "month"
      ? dayjs(anchor).locale(lang).format("MMMM YYYY")
      : (() => {
          const a = dayjs(timeline.start).locale(lang);
          const z = dayjs(timeline.end).locale(lang);
          const left = a.format(a.year() === z.year() ? (a.month() === z.month() ? "D" : "D MMM") : "D MMM YYYY");
          return `${left} – ${z.format("D MMM YYYY")}`.replace(/\./g, "");
        })();

  const shift = (direction: 1 | -1) => {
    if (view === "month") {
      const next = dayjs(anchor).add(direction, "month").format("YYYY-MM");
      go({ month: next === today.slice(0, 7) ? null : next });
    } else {
      const next = dayjs(timeline.start).add(direction * TIMELINE_STEP_DAYS, "day").format(ISO);
      go({ start: next === weekStart(today).format(ISO) ? null : next });
    }
  };

  const viewOptions: PillOption[] = [
    { value: "timeline", label: t("calendar.viewTimeline"), icon: <IconLayoutRows size={15} stroke={2} /> },
    { value: "month", label: t("calendar.viewMonth"), icon: <IconCalendarMonth size={15} stroke={2} /> },
  ];
  const channelOptions: PillOption[] = [
    { value: ALL, label: t("calendar.allChannels") },
    ...channels.map((c) => ({ value: c, label: channelLabel(c, t) })),
  ];
  const propertyOptions: PillOption[] = rows.map((r) => ({ value: r.id, label: r.name, color: colors[r.id] }));

  const newBookingHref = view === "month" ? `/bookings/new?property_id=${encodeURIComponent(monthRow.id)}` : "/bookings/new";
  const pickedProperty = pick ? (allRows.find((r) => r.id === pick.booking.propertyId)?.name ?? "") : "";
  const toLocalDate = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  };

  return (
    <ListPage>
      <CalendarRoot>
        <ListHeader
          title={t("calendar.title")}
          summary={`${t("calendar.summaryProperties", { count: visibleRows.length })} · ${t("calendar.summaryBookings", { count: visibleBookings.length })}`}
          action={{ label: t("calendar.newBooking"), to: newBookingHref }}
        />

        <div className={calendarClasses.toolbar}>
          <CalendarNav
            label={rangeLabel}
            onToday={() => go({ start: null, month: null })}
            onPrev={() => shift(-1)}
            onNext={() => shift(1)}
            prevLabel={t(view === "month" ? "calendar.prevMonth" : "calendar.prevWeeks")}
            nextLabel={t(view === "month" ? "calendar.nextMonth" : "calendar.nextWeeks")}
          />
          <span className={calendarClasses.spacer} />
          {view === "month" && rows.length > 1 && (
            <PillMenu
              label={t("calendar.property")}
              value={monthRow.id}
              options={propertyOptions}
              onChange={(id) => {
                rememberProperty(id);
                go({ property: id });
              }}
            />
          )}
          {channels.length > 0 && (
            <PillMenu
              label={t("calendar.channel")}
              value={channel}
              options={channelOptions}
              onChange={(value) => {
                // Only channels the other filters know are remembered.
                updatePrefs({ channel: apiChannel(value)?.toLowerCase() ?? null });
                go({ channel: value === ALL ? null : value });
              }}
              active={channel !== ALL}
            />
          )}
          <PillMenu
            label={t("calendar.view")}
            value={view}
            options={viewOptions}
            onChange={(value) => {
              updatePrefs({ calendarView: value === "month" ? "month" : "timeline" });
              go({ view: value === "timeline" ? null : value, start: null, month: null });
            }}
          />
        </div>

        {view === "timeline" ? (
          <Timeline
            rows={rows}
            days={timeline.days}
            today={today}
            colors={colors}
            selectedId={pick?.booking.id ?? null}
            onPickBooking={setPick}
            onPickTask={(task) => setTaskId(task.id)}
            onCreateRange={(propertyId, checkIn, checkOut) =>
              navigate(
                `/bookings/new?${new URLSearchParams({ property_id: propertyId, check_in: checkIn, check_out: checkOut })}`,
              )
            }
          />
        ) : (
          <MonthGrid
            row={monthRow}
            weeks={month.weeks}
            month={anchor.slice(0, 7)}
            today={today}
            selectedId={pick?.booking.id ?? null}
            onPickBooking={setPick}
            onPickTask={(task) => setTaskId(task.id)}
          />
        )}

        <CalendarLegend />

        <BookingCard
          pick={pick}
          propertyName={pickedProperty}
          onClose={closePick}
          onOpen={() => {
            if (!pick) return;
            setBookingId(pick.booking.id);
            setPick(null);
          }}
          onScheduleCleaning={() => {
            if (!pick) return;
            setCreate({ propertyId: pick.booking.propertyId, date: toLocalDate(pick.booking.to) });
            setPick(null);
          }}
        />
      </CalendarRoot>

      <BookingDetailsPanel
        bookingId={bookingId}
        opened={bookingId != null}
        onClose={() => setBookingId(null)}
        onUpdate={() => revalidator.revalidate()}
      />
      <TaskDetailsPanel
        taskId={taskId}
        opened={taskId != null}
        onClose={() => setTaskId(null)}
        onUpdate={() => revalidator.revalidate()}
      />
      <TaskCreateDrawer
        opened={create != null}
        onClose={() => setCreate(null)}
        properties={allRows.map((r) => ({ id: r.id, name: r.name }))}
        initialPropertyId={create?.propertyId ?? null}
        initialDate={create?.date ?? null}
        onCreated={() => revalidator.revalidate()}
      />
    </ListPage>
  );
}
