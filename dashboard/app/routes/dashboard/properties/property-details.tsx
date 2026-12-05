import { useState } from "react";
import dayjs from "dayjs";
import "dayjs/locale/es";
import {
  ApiClient,
  ApiClientError,
  createApiConfig,
  handleApiError,
} from "~/lib/api-client";
import { showErrorToast, showSuccessToast } from "~/lib/toast";
import { Link, useLoaderData, useNavigate, useRevalidator } from "react-router";
import { useTranslation } from "react-i18next";
import { Button, Container, Menu } from "@mantine/core";
import {
  IconArrowLeft,
  IconBattery2,
  IconBrandAirbnb,
  IconBrandBooking,
  IconChevronRight,
  IconDots,
  IconLock,
  IconLogout,
  IconMapPin,
  IconPlus,
  IconSettings,
  IconTrash,
  IconUserPlus,
  IconX,
} from "@tabler/icons-react";
import type { Route } from "./+types/property-details";
import { isManagerOrAbove, PropertyAccessLevel } from "~/types/properties";
import type { Property, PropertyMember, SmartLock } from "~/types/properties";
import type { Booking } from "~/types/bookings";
import type { Task } from "~/types/tasks";
import type { PropertyInvitation } from "~/types/crew";
import { CrewInviteModal } from "~/components/crew-invite-modal";
import { ConfirmModal, modalClasses } from "~/components/modal-kit";
import { BookingDetailsPanel } from "~/components/booking-details-panel";
import { TaskDetailsPanel } from "~/components/task-details-panel";
import { TaskCreateDrawer } from "~/components/task-create-drawer";
import { channelLabel } from "~/components/list-kit/channel";
import {
  AsideCard,
  AvailabilityStrip,
  MissingCleaningNote,
  Pill,
  propertyDetailClasses as classes,
  ScheduleRow,
  taskTone,
  useDayFormat,
  useGuestLabel,
} from "~/components/property-detail";
import { propertyColor } from "~/lib/agenda";
import { isCancelledStatus } from "~/lib/booking-tabs";
import { ISO } from "~/lib/list-periods";
import { computePropertyStats, OCCUPANCY_DAYS } from "~/lib/property-stats";
import {
  isTaskCancelled,
  STRIP_DAYS,
  taskDate,
  taskTime,
  upcomingEvents,
  type PropertyEvent,
} from "~/lib/property-schedule";

const TABS = ["upcoming", "history", "tasks"] as const;
type Tab = (typeof TABS)[number];

const PAGE_SIZE = 100;
const MAX_PAGES = 3;
const LIST_LIMIT = 10;
const HISTORY_LIMIT = 15;
const TASKS_LIMIT = 20;

/** The iCal channels a property can connect in its settings (anchor of each field there). */
const ICAL_CHANNELS = [
  { channel: "airbnb", anchor: "property-settings-airbnb" },
  { channel: "booking", anchor: "property-settings-booking" },
];

async function fetchAllPages<T>(
  fetchPage: (page: number) => Promise<{ data: { total?: number | null } & Record<string, unknown> }>,
  pick: (data: never) => T[],
): Promise<T[]> {
  const first = await fetchPage(0);
  const total = Number(first.data.total ?? 0);
  const pages = Math.min(MAX_PAGES, Math.ceil(total / PAGE_SIZE));
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => fetchPage(i + 1)));
  return [first, ...rest].flatMap((r) => pick(r.data as never));
}

const minDate = (a: string, b: string) => (a < b ? a : b);
const maxDate = (a: string, b: string) => (a > b ? a : b);

export async function loader({ request, params }: Route.LoaderArgs) {
  const propertyId = params.id;

  if (!propertyId) {
    throw new Response("Property ID is required", { status: 400 });
  }

  const url = new URL(request.url);
  const today = dayjs().format(ISO);
  const fromParam = url.searchParams.get("from");
  const windowStart = fromParam && dayjs(fromParam, ISO, true).isValid() ? fromParam : today;
  const windowEnd = dayjs(windowStart).add(STRIP_DAYS, "day").format(ISO);
  const tabParam = url.searchParams.get("tab");
  const tab: Tab = (TABS as readonly string[]).includes(tabParam ?? "") ? (tabParam as Tab) : "upcoming";

  const apiClient = await ApiClient.createAuthenticated(
    request,
    createApiConfig(),
  );

  const empty = {
    property: null,
    propertyIds: [] as string[],
    smartLocks: null,
    invitations: null,
    bookings: null,
    tasks: [] as Task[],
    today,
    windowStart,
    tab,
  };

  let property: Property;
  try {
    const response = await apiClient.getProperty(propertyId);
    property = response.data;
  } catch (error) {
    const apiError = handleApiError(error);
    if (apiError.status === 401 || apiError.status === 403) {
      return { ...empty, accessDenied: true, error: null };
    }
    return { ...empty, accessDenied: false, error: apiError.message };
  }

  const canManage = isManagerOrAbove(property.role);
  // Contractors have no booking access at all.
  const seesBookings = property.role !== PropertyAccessLevel.Contractor;

  // One window covering the strip and the lists (upcoming year, a year back for Historial).
  const bookingsFrom = minDate(windowStart, tab === "history" ? dayjs(today).subtract(365, "day").format(ISO) : today);
  const bookingsTo = maxDate(windowEnd, dayjs(today).add(365, "day").format(ISO));
  const tasksFrom = minDate(windowStart, dayjs(today).subtract(30, "day").format(ISO));

  const [propertyIds, smartLocks, invitations, bookings, tasks] = await Promise.all([
    apiClient
      .getProperties()
      .then((r) => r.data.properties.map((p) => p.id))
      .catch(() => [] as string[]),
    // smart_locks is only serialized for owners/managers, so gate on role.
    canManage
      ? apiClient
          .getPropertySmartLocks(propertyId)
          .then((r) => r.data as SmartLock[])
          .catch(() => null)
      : Promise.resolve(null),
    canManage
      ? apiClient
          .getCrewInvitations(propertyId)
          .then((r) => r.data.invitations)
          .catch(() => null)
      : Promise.resolve(null),
    seesBookings
      ? fetchAllPages<Booking>(
          (page) => apiClient.getBookings({ propertyId, from: bookingsFrom, to: bookingsTo, page, size: PAGE_SIZE }),
          (data: { bookings: Booking[] }) => data.bookings,
        ).catch(() => null)
      : Promise.resolve(null),
    fetchAllPages<Task>(
      (page) =>
        apiClient.getTasks({
          property_id: propertyId,
          scheduled_from: tasksFrom,
          scheduled_to: bookingsTo,
          page,
          size: PAGE_SIZE,
        }) as never,
      (data: { tasks: Task[] }) => data.tasks,
    ).catch(() => [] as Task[]),
  ]);

  return {
    property,
    propertyIds,
    smartLocks,
    invitations,
    bookings,
    tasks,
    today,
    windowStart,
    tab,
    accessDenied: false,
    error: null,
  };
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Kasify | Property" }];
}

const initials = (m: PropertyMember) =>
  `${m.name?.[0] ?? ""}${m.last_name?.[0] ?? ""}`.toUpperCase() || "?";

function isPendingInvitation(inv: PropertyInvitation, today: string) {
  if (inv.accepted_at) return false;
  if (inv.expires_at && inv.expires_at.slice(0, 10) < today) return false;
  return inv.max_uses == null || inv.uses < inv.max_uses;
}

export default function PropertyDetails() {
  const {
    property,
    propertyIds,
    smartLocks,
    invitations,
    bookings,
    tasks,
    today,
    windowStart,
    tab,
    accessDenied,
    error,
  } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const { t } = useTranslation();
  const fmt = useDayFormat();
  const [inviteModalOpened, setInviteModalOpened] = useState(false);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [panelOpened, setPanelOpened] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [taskPanelOpened, setTaskPanelOpened] = useState(false);
  const [cleaningDate, setCleaningDate] = useState<Date | null>(null);
  const [deleteModalOpened, setDeleteModalOpened] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [leaveModalOpened, setLeaveModalOpened] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [memberToRemove, setMemberToRemove] = useState<PropertyMember | null>(null);
  const [removingMember, setRemovingMember] = useState(false);
  const role = property?.role ?? PropertyAccessLevel.Owner;
  const guestOf = useGuestLabel(role !== PropertyAccessLevel.Staff);

  const handleViewBooking = (bookingId: string) => {
    setSelectedBookingId(bookingId);
    setPanelOpened(true);
  };

  const handleClosePanel = () => {
    setPanelOpened(false);
    setSelectedBookingId(null);
  };

  const handleViewTask = (taskId: string) => {
    setSelectedTaskId(taskId);
    setTaskPanelOpened(true);
  };

  const handleCloseTaskPanel = () => {
    setTaskPanelOpened(false);
    setSelectedTaskId(null);
  };

  const handleRemoveMember = async () => {
    if (!property || !memberToRemove) return;

    setRemovingMember(true);
    try {
      const apiClient = ApiClient.createFromBrowser(createApiConfig());
      await apiClient.removeCrewMember(property.id, memberToRemove.id);
      setMemberToRemove(null);
      revalidator.revalidate();
    } catch (err) {
      console.error("Failed to remove team member:", err);
    } finally {
      setRemovingMember(false);
    }
  };

  const handleDeleteProperty = async () => {
    if (!property) return;

    setDeleting(true);
    try {
      const apiClient = ApiClient.createFromBrowser(createApiConfig());
      await apiClient.deleteProperty(property.id);
      navigate("/properties");
    } catch (err) {
      console.error("Failed to delete property:", err);
      setDeleting(false);
    }
  };

  const handleLeaveProperty = async () => {
    if (!property) return;

    setLeaving(true);
    try {
      const apiClient = ApiClient.createFromBrowser(createApiConfig());
      await apiClient.leaveProperty(property.id);
      showSuccessToast(t("propertyDetails.leaveSuccess", { name: property.name }));
      navigate("/properties");
    } catch (err) {
      const code = err instanceof ApiClientError ? err.code : null;
      const key = code ? `propertyDetails.error.${code}` : null;
      showErrorToast(key && t(key) !== key ? t(key) : t("propertyDetails.leaveError"));
      setLeaving(false);
    }
  };

  if (accessDenied || error || !property) {
    return (
      <Container fluid={true}>
        <div className={classes.page}>
          <Link to="/properties">
            <Button variant="light" leftSection={<IconArrowLeft size={16} />}>
              {t("propertyDetails.backToProperties")}
            </Button>
          </Link>
          <h1 className={classes.title}>
            {accessDenied
              ? t("propertyDetails.accessDenied")
              : error
                ? t("common.loaderErrorTitle")
                : t("propertyDetails.notFound")}
          </h1>
        </div>
      </Container>
    );
  }

  const canManage = isManagerOrAbove(property.role);
  const isOwner = role === PropertyAccessLevel.Owner;
  const seesBookings = bookings !== null;
  const color = propertyColor(property.id, propertyIds);
  const href = (changes: Record<string, string | null>) => {
    const params = new URLSearchParams();
    if (windowStart !== today) params.set("from", windowStart);
    if (tab !== "upcoming") params.set("tab", tab);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) params.delete(k);
      else params.set(k, v);
    }
    const qs = params.toString();
    return `/properties/${property.id}${qs ? `?${qs}` : ""}`;
  };

  /* ── Derived data ── */
  const liveBookings = (bookings ?? []).filter((b) => !isCancelledStatus(b.status));
  const occupiedNow = liveBookings.some((b) => b.from.slice(0, 10) <= today && today < b.to.slice(0, 10));
  const stats = bookings ? computePropertyStats(bookings, today)[property.id] : undefined;
  const occupancy = bookings ? Math.round(((stats?.bookedNights ?? 0) / OCCUPANCY_DAYS) * 100) : null;
  const windowNights = bookings
    ? computePropertyStats(bookings, windowStart, STRIP_DAYS)[property.id]?.bookedNights ?? 0
    : null;
  const nextArrival =
    liveBookings
      .map((b) => b.from.slice(0, 10))
      .filter((d) => d >= today)
      .sort()[0] ?? null;

  const events = upcomingEvents(bookings ?? [], tasks, today);
  const shownEvents = events.slice(0, LIST_LIMIT);
  const history = (bookings ?? [])
    .filter((b) => b.to.slice(0, 10) < today)
    .sort((a, b) => b.from.localeCompare(a.from));
  const taskList = tasks
    .filter((task) => !isTaskCancelled(task))
    .sort((a, b) => a.from.localeCompare(b.from));

  const address = [property.address, property.zip_code, property.city, property.country].filter(Boolean).join(", ");
  const mapsUrl = address
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
    : null;

  /* ── Rows ── */
  const nights = (b: Booking) => dayjs(b.to.slice(0, 10)).diff(dayjs(b.from.slice(0, 10)), "day");
  const guestsCount = (b: Booking) => (b.adults_count ?? 0) + (b.children_count ?? 0) + (b.infants_count ?? 0);
  const stayLine = (b: Booking) =>
    [
      `${fmt.short(b.from.slice(0, 10))} – ${fmt.short(b.to.slice(0, 10))}`,
      t("propertyDetails.nights", { count: nights(b) }),
      guestsCount(b) > 0 ? t("propertyDetails.guests", { count: guestsCount(b) }) : null,
      b.channel ? channelLabel(b.channel, t) : null,
    ]
      .filter(Boolean)
      .join(" · ");

  const taskTypeLabel = (task: Task) =>
    task.task_type ? t(`tasks.type.${task.task_type}`) : t("propertyDetails.task");
  const taskStatusPill = (task: Task) => {
    if (task.status === "completed") return <Pill tone="ok">{t("tasksList.status.completed")}</Pill>;
    if (task.status === "in_progress") return <Pill tone="indigo">{t("tasksList.status.inProgress")}</Pill>;
    if (task.status === "pending") return <Pill tone="warn">{t("tasksList.status.pending")}</Pill>;
    return null;
  };
  const taskLine = (task: Task) => {
    const from = taskTime(task.from);
    const to = taskTime(task.to);
    return [
      from && to ? `${from} – ${to}` : from,
      task.task_type ? task.assigned_to_name || t("propertyDetails.unassigned") : null,
    ]
      .filter(Boolean)
      .join(" · ");
  };

  const taskRow = (task: Task, key: string) => (
    <ScheduleRow
      key={key}
      kind={taskTone(task) === "cleaning" ? "cleaning" : "other"}
      date={taskDate(task)}
      typeLabel={taskTypeLabel(task)}
      title={task.notes?.split("\n")[0]?.trim() || taskTypeLabel(task)}
      pills={taskStatusPill(task)}
      sub={taskLine(task)}
      onOpen={() => handleViewTask(task.id)}
    />
  );

  const eventRow = (e: PropertyEvent) => {
    if (e.kind === "task") return taskRow(e.task!, e.key);
    const b = e.booking!;
    const guest = guestOf(b);
    if (e.kind === "checkin") {
      return (
        <ScheduleRow
          key={e.key}
          kind="checkin"
          date={e.date}
          highlight={e.inProgress}
          typeLabel={t("propertyDetails.kind.checkin")}
          title={guest.label}
          pills={
            <>
              {guest.anonymous && <Pill>{t("propertyDetails.noDataYet")}</Pill>}
              {e.inProgress && <Pill tone="indigo">{t("propertyDetails.inProgress")}</Pill>}
              {b.checkin_completed_at && <Pill tone="ok">{t("propertyDetails.onlineCheckin")}</Pill>}
            </>
          }
          sub={stayLine(b)}
          onOpen={() => handleViewBooking(b.id)}
        />
      );
    }
    return (
      <ScheduleRow
        key={e.key}
        kind="checkout"
        date={e.date}
        typeLabel={t("propertyDetails.kind.checkout")}
        title={guest.label}
        sub={t("propertyDetails.stayEnd", { count: nights(b) })}
        onOpen={() => handleViewBooking(b.id)}
        note={
          e.missingCleaning && canManage ? (
            <MissingCleaningNote
              canSchedule
              onSchedule={() => setCleaningDate(dayjs(`${e.date}T00:00:00`).toDate())}
            />
          ) : undefined
        }
      />
    );
  };

  /** Rows grouped under month headers (year shown when not the current one). */
  const byMonth = <T,>(items: T[], dateOf: (item: T) => string, render: (item: T) => React.ReactNode) => {
    const groups: { key: string; items: T[] }[] = [];
    for (const item of items) {
      const key = dateOf(item).slice(0, 7);
      const last = groups[groups.length - 1];
      if (last?.key === key) last.items.push(item);
      else groups.push({ key, items: [item] });
    }
    return groups.map((g) => {
      const d = dayjs(`${g.key}-01`).locale(fmt.lang);
      return (
        <div key={g.key}>
          <h3 className={classes.groupTitle}>
            {d.format(d.year() === dayjs(today).year() ? "MMMM" : "MMMM YYYY")}
          </h3>
          <ul className={classes.list}>{g.items.map(render)}</ul>
        </div>
      );
    });
  };

  const tabLabel: Record<Tab, string> = {
    upcoming: t("propertyDetails.tab.upcoming"),
    history: t("propertyDetails.tab.history"),
    tasks: t("propertyDetails.tab.tasks"),
  };
  const visibleTabs = TABS.filter((x) => x === "tasks" || seesBookings);
  const activeTab: Tab = visibleTabs.includes(tab) ? tab : "upcoming";

  const pendingInvites = (invitations ?? []).filter((inv) => isPendingInvitation(inv, today));
  const checkin = property.checkin_time?.slice(0, 5);
  const checkout = property.checkout_time?.slice(0, 5);
  const sesStatus = property.ses_status ?? (property.ses_enabled ? "ok" : "not_configured");
  const syncLabel = (date: string | null) => {
    if (!date) return t("propertyDetails.channels.neverSynced");
    const d = date.slice(0, 10);
    const when =
      d === today
        ? t("propertyDetails.channels.today")
        : d === dayjs(today).subtract(1, "day").format(ISO)
          ? t("propertyDetails.channels.yesterday")
          : fmt.short(d);
    return t("propertyDetails.channels.lastSync", { when });
  };
  const calendars = property.calendars ?? [];
  const brandOf = (channel: string) => channel.toLowerCase();
  const otherCalendars = calendars.filter((c) => !ICAL_CHANNELS.some((x) => brandOf(c.channel).includes(x.channel)));
  const channelIcon = (channel: string) =>
    channel.includes("airbnb") ? (
      <IconBrandAirbnb size={18} stroke={2} color="#FF385C" />
    ) : channel.includes("booking") ? (
      <IconBrandBooking size={18} stroke={2} color="#003B95" />
    ) : (
      <IconLock size={16} stroke={2} />
    );

  return (
    <Container fluid={true}>
      <div className={classes.page}>
        {/* ── Header ── */}
        <header className={classes.header}>
          <div className={classes.headText}>
            <p className={classes.crumbs}>
              <Link to="/properties">{t("properties.title")}</Link> /
            </p>
            <div className={classes.titleRow}>
              <h1 className={classes.title}>
                <span className={classes.colorDot} style={{ background: color }} aria-hidden="true" />
                {property.name}
              </h1>
              {seesBookings &&
                (occupiedNow ? (
                  <span className={classes.statusPill}>{t("properties.card.guestsNow")}</span>
                ) : (
                  <span className={classes.statusPill} data-free="">
                    {t("properties.card.free")}
                  </span>
                ))}
            </div>
            {address && (
              <p className={classes.address}>
                <span>{address}</span>
                {mapsUrl && (
                  <a href={mapsUrl} target="_blank" rel="noopener noreferrer">
                    <IconMapPin size={14} stroke={2} />
                    {t("propertyDetails.viewMap")}
                  </a>
                )}
              </p>
            )}
          </div>
          <div className={classes.actions}>
            <Menu shadow="md" width={220} position="bottom-end">
              <Menu.Target>
                <button type="button" className={classes.roundBtn} aria-label={t("propertyDetails.moreActions")}>
                  <IconDots size={18} stroke={2} />
                </button>
              </Menu.Target>
              <Menu.Dropdown>
                {isOwner ? (
                  <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={() => setDeleteModalOpened(true)}>
                    {t("propertyDetails.deleteProperty")}
                  </Menu.Item>
                ) : (
                  <Menu.Item color="red" leftSection={<IconLogout size={16} />} onClick={() => setLeaveModalOpened(true)}>
                    {t("propertyDetails.leaveProperty")}
                  </Menu.Item>
                )}
              </Menu.Dropdown>
            </Menu>
            {canManage && (
              <Link
                to={`/properties/${property.id}/settings`}
                className={classes.btn}
                aria-label={t("propertyDetails.settings")}
              >
                <IconSettings size={18} stroke={2} />
                <span className={classes.btnLabel}>{t("propertyDetails.settings")}</span>
              </Link>
            )}
            {isOwner && (
              <Link
                to={`/bookings/new?property_id=${property.id}`}
                className={classes.btnPrimary}
                aria-label={t("propertyDetails.newBooking")}
              >
                <IconPlus size={18} stroke={2.25} />
                <span className={classes.btnLabel}>{t("propertyDetails.newBooking")}</span>
              </Link>
            )}
          </div>
        </header>

        {/* ── 60 days ── */}
        <AvailabilityStrip
          windowStart={windowStart}
          today={today}
          bookings={bookings}
          tasks={tasks}
          seesGuests={role !== PropertyAccessLevel.Staff}
          occupancy={occupancy}
          nightsInWindow={windowNights}
          nextArrival={nextArrival}
          prevHref={href({ from: dayjs(windowStart).subtract(STRIP_DAYS, "day").format(ISO) })}
          nextHref={href({ from: dayjs(windowStart).add(STRIP_DAYS, "day").format(ISO) })}
          onBooking={handleViewBooking}
          onTask={handleViewTask}
        />

        <div className={classes.columns}>
          {/* ── Lists ── */}
          <section className={`${classes.card} ${classes.main}`}>
            <nav className={classes.tabs} aria-label={t("propertyDetails.tabsLabel")}>
              {visibleTabs.map((x) => (
                <Link
                  key={x}
                  to={href({ tab: x === "upcoming" ? null : x })}
                  preventScrollReset
                  className={classes.tab}
                  aria-current={x === activeTab ? "page" : undefined}
                >
                  {tabLabel[x]}
                </Link>
              ))}
            </nav>

            {activeTab === "upcoming" &&
              (shownEvents.length === 0 ? (
                <p className={classes.listEmpty}>{t("propertyDetails.empty.upcoming")}</p>
              ) : (
                <>
                  {byMonth(shownEvents, (e) => e.date, eventRow)}
                  <div className={classes.listFoot}>
                    <Link
                      to={seesBookings ? `/bookings?property_id=${property.id}` : `/tasks?property_id=${property.id}`}
                      className={classes.textLink}
                    >
                      {seesBookings ? t("propertyDetails.allBookings") : t("propertyDetails.allTasks")}
                      <IconChevronRight size={14} stroke={2.2} />
                    </Link>
                  </div>
                </>
              ))}

            {activeTab === "history" &&
              (history.length === 0 ? (
                <p className={classes.listEmpty}>{t("propertyDetails.empty.history")}</p>
              ) : (
                <>
                  {byMonth(
                    history.slice(0, HISTORY_LIMIT),
                    (b) => b.from,
                    (b) => {
                      const cancelled = isCancelledStatus(b.status);
                      return (
                        <ScheduleRow
                          key={b.id}
                          kind="stay"
                          date={b.from.slice(0, 10)}
                          typeLabel={t("propertyDetails.kind.stay")}
                          title={guestOf(b).label}
                          muted={cancelled}
                          pills={cancelled ? <Pill tone="rose">{t("propertyDetails.cancelled")}</Pill> : undefined}
                          sub={stayLine(b)}
                          onOpen={() => handleViewBooking(b.id)}
                        />
                      );
                    },
                  )}
                  <div className={classes.listFoot}>
                    <Link to={`/bookings?property_id=${property.id}&tab=past`} className={classes.textLink}>
                      {t("propertyDetails.allBookings")}
                      <IconChevronRight size={14} stroke={2.2} />
                    </Link>
                  </div>
                </>
              ))}

            {activeTab === "tasks" &&
              (taskList.length === 0 ? (
                <p className={classes.listEmpty}>{t("propertyDetails.empty.tasks")}</p>
              ) : (
                <>
                  {byMonth(taskList.slice(0, TASKS_LIMIT), (task) => task.from, (task) => taskRow(task, task.id))}
                  <div className={classes.listFoot}>
                    <Link to={`/tasks?property_id=${property.id}`} className={classes.textLink}>
                      {t("propertyDetails.allTasks")}
                      <IconChevronRight size={14} stroke={2.2} />
                    </Link>
                  </div>
                </>
              ))}
          </section>

          {/* ── Aside ── */}
          <aside className={classes.aside}>
            {canManage && (
              <AsideCard
                title={t("propertyDetails.channels.title")}
                action={
                  <Link to={`/properties/${property.id}/settings`} className={classes.textLink}>
                    {t("propertyDetails.manage")}
                  </Link>
                }
              >
                <ul className={classes.items}>
                  {ICAL_CHANNELS.map(({ channel, anchor }) => {
                    const cal = calendars.find((c) => brandOf(c.channel).includes(channel));
                    return (
                      <li key={channel} className={classes.item}>
                        <span className={classes.itemIcon}>{channelIcon(channel)}</span>
                        <span className={classes.itemText}>
                          <span className={classes.itemTitle}>{channelLabel(channel, t)}</span>
                          <span
                            className={classes.itemSub}
                            data-tone={cal?.lastError ? "rose" : undefined}
                            title={cal?.lastError ?? undefined}
                          >
                            {!cal
                              ? t("propertyDetails.channels.notConnected")
                              : cal.lastError
                                ? t("propertyDetails.channels.syncError")
                                : syncLabel(cal.lastSyncAt)}
                          </span>
                        </span>
                        {cal ? (
                          cal.lastError ? (
                            <Pill tone="rose">{t("propertyDetails.channels.error")}</Pill>
                          ) : (
                            <Pill tone="ok">{t("propertyDetails.channels.connected")}</Pill>
                          )
                        ) : (
                          <Link to={`/properties/${property.id}/settings#${anchor}`} className={classes.inlineButton}>
                            {t("propertyDetails.channels.connect")}
                          </Link>
                        )}
                      </li>
                    );
                  })}
                  {otherCalendars.map((cal) => (
                    <li key={cal.channel} className={classes.item}>
                      <span className={classes.itemIcon}>{channelIcon(brandOf(cal.channel))}</span>
                      <span className={classes.itemText}>
                        <span className={classes.itemTitle}>{channelLabel(cal.channel, t)}</span>
                        <span className={classes.itemSub} data-tone={cal.lastError ? "rose" : undefined}>
                          {cal.lastError ? t("propertyDetails.channels.syncError") : syncLabel(cal.lastSyncAt)}
                        </span>
                      </span>
                      <Pill tone={cal.lastError ? "rose" : "ok"}>
                        {cal.lastError ? t("propertyDetails.channels.error") : t("propertyDetails.channels.connected")}
                      </Pill>
                    </li>
                  ))}
                </ul>
              </AsideCard>
            )}

            <AsideCard
              title={t("propertyDetails.stay.title")}
              action={
                canManage ? (
                  <Link to={`/properties/${property.id}/settings`} className={classes.textLink}>
                    {t("propertyDetails.edit")}
                  </Link>
                ) : undefined
              }
            >
              <dl className={classes.facts}>
                <dt>{t("propertyDetails.stay.checkin")}</dt>
                <dd>{checkin ? t("propertyDetails.stay.from", { time: checkin }) : "—"}</dd>
                <dt>{t("propertyDetails.stay.checkout")}</dt>
                <dd>{checkout ? t("propertyDetails.stay.until", { time: checkout }) : "—"}</dd>
                {canManage && (
                  <>
                    <dt>{t("propertyDetails.stay.rooms")}</dt>
                    <dd>{property.rooms_count ?? "—"}</dd>
                    <dt>{t("propertyDetails.stay.wifi")}</dt>
                    <dd>
                      {property.has_internet == null
                        ? "—"
                        : property.has_internet
                          ? t("propertyDetails.yes")
                          : t("propertyDetails.no")}
                    </dd>
                    <dt>{t("propertyDetails.stay.ses")}</dt>
                    <dd>
                      {sesStatus === "ok" ? (
                        <Pill tone="ok">{t("properties.card.sesActive")}</Pill>
                      ) : sesStatus === "paused_config" || sesStatus === "paused_credentials" ? (
                        <Pill
                          tone="warn"
                          title={
                            sesStatus === "paused_config"
                              ? property.ses_config_error_message || t("properties.card.sesPausedConfig")
                              : t("properties.card.sesPausedCredentials")
                          }
                        >
                          {t("properties.card.sesPaused")}
                        </Pill>
                      ) : (
                        <Link to="/integrations" className={classes.textLink}>
                          {t("properties.card.sesSetup")}
                        </Link>
                      )}
                    </dd>
                    <dt>{t("propertyDetails.stay.defaultCleaner")}</dt>
                    <dd>
                      {property.default_cleaner
                        ? `${property.default_cleaner.name} ${property.default_cleaner.last_name ?? ""}`.trim()
                        : "—"}
                    </dd>
                  </>
                )}
              </dl>
            </AsideCard>

            {smartLocks !== null && (
              <AsideCard
                title={t("propertyDetails.access.title")}
                action={
                  <Link to="/integrations" className={classes.textLink}>
                    {t("propertyDetails.access.integrations")}
                  </Link>
                }
              >
                {smartLocks.length === 0 ? (
                  <>
                    <p className={classes.softBox}>{t("propertyDetails.access.empty")}</p>
                    <Link to="/integrations" className={classes.textLink}>
                      {t("propertyDetails.access.connect")}
                      <IconChevronRight size={14} stroke={2.2} />
                    </Link>
                  </>
                ) : (
                  <ul className={classes.items}>
                    {smartLocks.map((lock) => {
                      const battery = lock.battery_level;
                      return (
                        <li key={lock.id} className={classes.item}>
                          <span className={classes.itemIcon}>
                            <IconLock size={16} stroke={2} />
                          </span>
                          <span className={classes.itemText}>
                            <span className={classes.itemTitle}>{lock.name}</span>
                            <span className={classes.itemSub}>
                              {[lock.vendor, battery != null ? t("propertyDetails.access.battery", { percent: battery }) : null]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          </span>
                          {lock.offline ? (
                            <Pill tone="rose">{t("propertyDetails.access.offline")}</Pill>
                          ) : battery != null && battery < 20 ? (
                            <Pill tone="warn">
                              <IconBattery2 size={13} stroke={2} />
                              {t("propertyDetails.access.lowBattery")}
                            </Pill>
                          ) : (
                            <Pill tone="ok">{t("propertyDetails.access.online")}</Pill>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </AsideCard>
            )}

            {canManage && (
              <AsideCard
                title={t("propertyDetails.team")}
                action={
                  <button type="button" className={classes.textLink} onClick={() => setInviteModalOpened(true)}>
                    <IconUserPlus size={14} stroke={2.2} />
                    {t("propertyDetails.invite")}
                  </button>
                }
              >
                <ul className={classes.items}>
                  {(property.team ?? []).map((member) => {
                    const memberOwner = member.access_level.toLowerCase() === "owner";
                    return (
                      <li key={member.id} className={classes.item}>
                        <span className={classes.avatar} aria-hidden="true">
                          {initials(member)}
                        </span>
                        <span className={classes.itemText}>
                          <span className={classes.itemTitle}>{`${member.name} ${member.last_name ?? ""}`.trim()}</span>
                          <span className={classes.itemSub}>
                            {[
                              t(`properties.role.${member.access_level.toLowerCase()}`),
                              member.service ? t(`tasks.type.${member.service.toLowerCase()}`) : null,
                              property.default_cleaner?.id === member.id ? t("propertyDetails.defaultCleanerTag") : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </span>
                        {!memberOwner && (
                          <button
                            type="button"
                            className={classes.removeButton}
                            onClick={() => setMemberToRemove(member)}
                            aria-label={t("propertyDetails.removeMember")}
                            title={t("propertyDetails.removeMember")}
                          >
                            <IconX size={15} stroke={2} />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {pendingInvites.length > 0 && (
                  <p className={classes.invites}>
                    <strong>{t("propertyDetails.pendingInvites", { count: pendingInvites.length })}</strong>
                    {pendingInvites.some((i) => i.email) &&
                      `: ${pendingInvites
                        .map((i) => i.email)
                        .filter(Boolean)
                        .join(", ")}`}
                  </p>
                )}
              </AsideCard>
            )}
          </aside>
        </div>
      </div>

      <CrewInviteModal
        opened={inviteModalOpened}
        onClose={() => {
          setInviteModalOpened(false);
          revalidator.revalidate();
        }}
        propertyId={property.id}
      />

      <BookingDetailsPanel bookingId={selectedBookingId} opened={panelOpened} onClose={handleClosePanel} />

      <TaskDetailsPanel taskId={selectedTaskId} opened={taskPanelOpened} onClose={handleCloseTaskPanel} />

      <TaskCreateDrawer
        opened={cleaningDate !== null}
        onClose={() => setCleaningDate(null)}
        properties={[{ id: property.id, name: property.name }]}
        initialPropertyId={property.id}
        initialDate={cleaningDate}
        onCreated={() => revalidator.revalidate()}
      />

      <ConfirmModal
        opened={memberToRemove !== null}
        onClose={() => setMemberToRemove(null)}
        onConfirm={handleRemoveMember}
        loading={removingMember}
        icon={<IconTrash size={20} />}
        title={t("propertyDetails.removeMemberConfirmTitle")}
        body={t("propertyDetails.removeMemberConfirmBody", {
          name: memberToRemove ? [memberToRemove.name, memberToRemove.last_name].filter(Boolean).join(" ") : "",
        })}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("propertyDetails.removeMember")}
      />

      <ConfirmModal
        opened={deleteModalOpened}
        onClose={() => setDeleteModalOpened(false)}
        onConfirm={handleDeleteProperty}
        loading={deleting}
        icon={<IconTrash size={20} />}
        title={t("propertyDetails.deleteProperty")}
        body={t("propertyDetails.deleteConfirmMessage", { name: property.name })}
        cancelLabel={t("propertyDetails.cancel")}
        confirmLabel={t("propertyDetails.deleteProperty")}
      >
        <div className={modalClasses.warnBox}>
          <strong>{t("propertyDetails.deletePermanently")}</strong>
          <ul>
            <li>{t("propertyDetails.deleteItem1")}</li>
            <li>{t("propertyDetails.deleteItem2")}</li>
            <li>{t("propertyDetails.deleteItem3")}</li>
          </ul>
        </div>
      </ConfirmModal>

      <ConfirmModal
        opened={leaveModalOpened}
        onClose={() => setLeaveModalOpened(false)}
        onConfirm={handleLeaveProperty}
        loading={leaving}
        icon={<IconLogout size={20} />}
        title={t("propertyDetails.leaveProperty")}
        body={t("propertyDetails.leaveConfirmMessage", { name: property.name })}
        cancelLabel={t("propertyDetails.cancel")}
        confirmLabel={t("propertyDetails.leaveProperty")}
      >
        <div className={modalClasses.warnBox}>
          <strong>{t("propertyDetails.leaveWarningTitle")}</strong>
          {t("propertyDetails.leaveWarningBody")}
        </div>
      </ConfirmModal>
    </Container>
  );
}
