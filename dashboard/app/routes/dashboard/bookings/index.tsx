import { ApiClient, createApiConfig, handleApiError } from "~/lib/api-client";
import dayjs from "dayjs";
import "dayjs/locale/es";
import { useLoaderData, useNavigate, useRevalidator, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Container, Pagination } from "@mantine/core";
import { useLocalStorage } from "@mantine/hooks";
import { IconCalendarEvent, IconCheck, IconChevronRight, IconUsers } from "@tabler/icons-react";
import type { Route } from "./+types/index";
import { BookingDetailsPanel } from "~/components/booking-details-panel";
import { LoaderError } from "~/components/loader-error";
import { useEffect, useRef, useState } from "react";
import { EmptyState } from "~/components/empty-state/empty-state";
import {
  DateTile,
  ListEmpty,
  ListGroup,
  ListHeader,
  ListPage,
  ListRow,
  PillMenu,
  PropertyTag,
  RowAction,
  SearchPill,
  StatusPill,
  ViewToggle,
  listClasses as classes,
  type ListView,
  type StatusTone,
} from "~/components/list-kit";
import { ChannelMark, channelLabel } from "~/components/list-kit/channel";
import { propertyColor } from "~/lib/agenda";
import {
  formatRange,
  groupByMonth,
  groupByMonthDesc,
  groupTitle,
  groupUpcoming,
  isPeriodKey,
  ISO,
  type PeriodKey,
  type TimeGroup,
} from "~/lib/list-periods";
import { BOOKING_TABS, coveringRange, splitByTab, tabRange, type BookingTab, type DateRange } from "~/lib/booking-tabs";
import { computeSesCommState } from "~/lib/ses-status";
import { isOwnerStay, type Booking } from "~/types/bookings";

const PAGE_SIZE = 30;
// The API pages at most 100 bookings and can't filter by status: load the whole period
// (up to this many pages) and split it into the status tabs here.
// TODO(bookings): replace with a status filter + counts in GET /bookings.
const FETCH_SIZE = 100;
const MAX_FETCH_PAGES = 5;
const DEFAULT_PERIOD: PeriodKey = "3m";

const TABS = BOOKING_TABS;
type Tab = BookingTab;

const CHANNELS = ["Airbnb", "Booking", "Vrbo", "Google", "Direct", "Owner"];

function parseTab(value: string | null): Tab {
  return (TABS as readonly string[]).includes(value ?? "") ? (value as Tab) : "upcoming";
}

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const today = dayjs().format(ISO);
  const tab = parseTab(url.searchParams.get("tab"));
  const periodParam = url.searchParams.get("period");
  const period: PeriodKey = isPeriodKey(periodParam) ? periodParam : DEFAULT_PERIOD;
  // Links from elsewhere may still carry an explicit from/to: honour it as a custom period.
  const customFrom = url.searchParams.get("from");
  const customTo = url.searchParams.get("to");
  const custom = !!(customFrom && customTo) && tab !== "current";
  const page = Math.max(0, parseInt(url.searchParams.get("page") || "0", 10) || 0);

  const filters = {
    propertyId: url.searchParams.get("property_id") || undefined,
    query: url.searchParams.get("query") || undefined,
    channel: url.searchParams.get("channel") || undefined,
  };
  // The active tab uses the chosen period; the other tabs' counts use the default one.
  const ranges = Object.fromEntries(
    TABS.map((t) => [
      t,
      t === tab && custom ? ([customFrom!, customTo!] as DateRange) : tabRange(t, today, t === tab ? period : DEFAULT_PERIOD),
    ]),
  ) as Record<Tab, DateRange>;
  const [from, to] = coveringRange(Object.values(ranges));

  try {
    const apiClient = await ApiClient.createAuthenticated(request, createApiConfig());
    const fetchPage = (p: number) => apiClient.getBookings({ ...filters, from, to, page: p, size: FETCH_SIZE });

    const [propertiesResponse, first] = await Promise.all([apiClient.getProperties(), fetchPage(0)]);
    const pages = Math.min(MAX_FETCH_PAGES, Math.ceil(first.data.total / FETCH_SIZE));
    const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => fetchPage(i + 1)));
    const all = [first, ...rest].flatMap((r) => r.data.bookings);

    const byTab = splitByTab(all, ranges, today);
    const counts = Object.fromEntries(TABS.map((t) => [t, byTab[t].length])) as Record<Tab, number>;
    const list = byTab[tab];

    const properties = propertiesResponse.data.properties;
    return {
      bookings: list.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
      total: list.length,
      counts,
      tab,
      period: custom ? ("custom" as const) : period,
      customRange: custom ? ([customFrom!, customTo!] as [string, string]) : null,
      today,
      page,
      hasProperties: properties.length > 0,
      properties: properties.map((p) => ({ id: p.id, name: p.name })),
      error: null,
    };
  } catch (error) {
    const apiError = handleApiError(error);
    return {
      bookings: [] as Booking[],
      total: 0,
      counts: { upcoming: 0, current: 0, past: 0, cancelled: 0 } as Record<Tab, number>,
      tab,
      period,
      customRange: null,
      today,
      page: 0,
      hasProperties: true,
      properties: [] as { id: string; name: string }[],
      error: apiError.message,
    };
  }
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Kasify | Bookings" }];
}

type TFn = ReturnType<typeof useTranslation>["t"];

function nightsOf(b: Booking): number {
  return Math.max(0, dayjs(b.to).diff(dayjs(b.from), "day"));
}

function guestName(b: Booking, t: TFn): string {
  return `${b.guest_first_name ?? ""} ${b.guest_last_name ?? ""}`.trim() || t("bookingsList.unknownGuest");
}

function isCancelled(b: Booking): boolean {
  return b.status.toLowerCase() === "cancelled";
}

function bookingStatus(b: Booking, today: string, t: TFn): { tone: StatusTone; label: string } {
  if (isCancelled(b)) return { tone: "danger", label: t("bookingsList.status.cancelled") };
  if (b.from <= today && today <= b.to) {
    if (b.from === today) return { tone: "accent", label: t("bookingsList.status.arrivesToday") };
    if (b.to === today) return { tone: "accent", label: t("bookingsList.status.leavesToday") };
    return { tone: "accent", label: t("bookingsList.status.inStay") };
  }
  if (b.to < today) return { tone: "neutral", label: t("bookingsList.status.finished") };
  if (isOwnerStay(b.channel)) return { tone: "neutral", label: t("bookingsList.status.confirmed") };
  return b.checkin_completed_at
    ? { tone: "success", label: t("bookingsList.status.checkinDone") }
    : { tone: "neutral", label: t("bookingsList.status.checkinPending") };
}

function shortDate(date: string, lang: string): string {
  return dayjs(date).locale(lang).format("D MMM").replace(".", "");
}

function peopleCount(b: Booking): number {
  return (b.adults_count ?? 0) + (b.children_count ?? 0) + (b.infants_count ?? 0);
}

/** Small registration pills: online check-in and the SES parte de viajeros. */
function RegistrationBadges({ booking, today }: { booking: Booking; today: string }) {
  const { t } = useTranslation();
  if (isOwnerStay(booking.channel) || isCancelled(booking)) return null;
  const ses = computeSesCommState(booking.ses_communications, "pv");
  const sesPill =
    ses === "sent" ? (
      <StatusPill size="sm" tone="success" icon={<IconCheck size={12} stroke={2.5} />}>{t("bookingsList.badge.sesSent")}</StatusPill>
    ) : ses === "in_progress" ? (
      <StatusPill size="sm" tone="warning">{t("bookingsList.badge.sesInProgress")}</StatusPill>
    ) : ses === "error" ? (
      <StatusPill size="sm" tone="danger">{t("bookingsList.badge.sesError")}</StatusPill>
    ) : booking.to >= today ? (
      <StatusPill size="sm">{t("bookingsList.badge.sesPending")}</StatusPill>
    ) : null;
  return (
    <div className={classes.badges}>
      {booking.checkin_completed_at && (
        <StatusPill size="sm" tone="success" icon={<IconCheck size={12} stroke={2.5} />}>
          {t("bookingsList.badge.checkinOnline")}
        </StatusPill>
      )}
      {sesPill}
    </div>
  );
}

function BookingRow({
  booking,
  today,
  color,
  onOpen,
}: {
  booking: Booking;
  today: string;
  color: string;
  onOpen: () => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("es") ? "es" : "en";
  const cancelled = isCancelled(booking);
  const inStay = !cancelled && booking.from <= today && today <= booking.to;
  const status = bookingStatus(booking, today, t);
  const nights = nightsOf(booking);
  const people = peopleCount(booking);

  return (
    <ListRow onOpen={onOpen} muted={cancelled} label={guestName(booking, t)}>
      <DateTile date={dayjs(booking.from)} tone={inStay ? "accent" : undefined} lang={lang} />
      <div className={classes.main}>
        <div className={classes.titleLine}>
          <span className={classes.rowTitle}>{guestName(booking, t)}</span>
          <StatusPill tone={status.tone}>{status.label}</StatusPill>
        </div>
        <div className={classes.meta}>
          <PropertyTag name={booking.property?.name ?? "—"} color={color} />
          {people > 0 && (
            <span className={classes.metaItem}>
              <IconUsers size={14} stroke={1.75} />
              {t("bookingsList.people", { count: people })}
            </span>
          )}
          {booking.channel_id && <span className={`${classes.muted} ${classes.hideOnPhoneMeta}`}>#{booking.channel_id}</span>}
        </div>
      </div>
      <div className={classes.side}>
        <span className={`${classes.sideMain} ${classes.strike}`}>
          {shortDate(booking.from, lang)} → {shortDate(booking.to, lang)}
        </span>
        <span className={classes.sideSub}>
          <span>{t("bookingsList.nights", { count: nights })}</span>
          <ChannelMark channel={booking.channel} />
        </span>
        <RegistrationBadges booking={booking} today={today} />
      </div>
      <div className={classes.actions}>
        <RowAction onClick={onOpen}>
          {t("timeline.actions.viewBooking")}
          <IconChevronRight size={14} stroke={2} />
        </RowAction>
      </div>
    </ListRow>
  );
}

function BookingsTableView({
  bookings,
  today,
  colorOf,
  onOpen,
}: {
  bookings: Booking[];
  today: string;
  colorOf: (propertyId: string) => string;
  onOpen: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("es") ? "es" : "en";
  // "5 dic → 8 dic"; the year only when the stay isn't in the current year.
  const stayDate = (d: string) =>
    dayjs(d).isSame(dayjs(today), "year") ? shortDate(d, lang) : `${shortDate(d, lang)} ${dayjs(d).format("YYYY")}`;
  return (
    <div className={classes.card}>
      <div className={classes.tableWrap}>
        <table className={classes.table}>
          <thead>
            <tr>
              <th>{t("bookingsList.col.stay")}</th>
              <th>{t("bookingsList.col.guest")}</th>
              <th>{t("bookingsList.col.property")}</th>
              <th>{t("bookingsList.col.channel")}</th>
              <th>{t("bookingsList.col.status")}</th>
            </tr>
          </thead>
          <tbody>
            {bookings.map((b) => {
              const status = bookingStatus(b, today, t);
              return (
                <tr
                  key={b.id}
                  data-muted={isCancelled(b) || undefined}
                  tabIndex={0}
                  onClick={() => onOpen(b.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onOpen(b.id);
                    }
                  }}
                >
                  <td>
                    {/* Check-in, check-out and nights in one column to save width. */}
                    <span className={`${classes.cellStrong} ${classes.stayDates} ${classes.strike}`}>
                      {stayDate(b.from)} → {stayDate(b.to)}
                    </span>
                    <span className={classes.cellSub}>{t("bookingsList.nights", { count: nightsOf(b) })}</span>
                  </td>
                  <td>
                    <span className={classes.cellStrong}>{guestName(b, t)}</span>
                    {b.channel_id && <span className={classes.cellSub}>#{b.channel_id}</span>}
                  </td>
                  <td>
                    <span className={classes.metaItem}>
                      <span className={classes.dot} style={{ background: colorOf(b.property?.id ?? "") }} />
                      {b.property?.name ?? "—"}
                    </span>
                  </td>
                  <td>
                    <ChannelMark channel={b.channel} />
                  </td>
                  <td>
                    <StatusPill tone={status.tone}>{status.label}</StatusPill>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function DashboardBookings() {
  const { bookings, total, counts, tab, period, customRange, today, page, hasProperties, properties, error } =
    useLoaderData<typeof loader>();
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("es") ? "es" : "en";
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { revalidate } = useRevalidator();

  const bookingIdParam = searchParams.get("bookingId");
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(bookingIdParam);
  const [panelOpened, setPanelOpened] = useState(!!bookingIdParam);
  const [view, setView] = useLocalStorage<ListView>({ key: "kasify-bookings-view", defaultValue: "rows" });
  const [phoneSearchOpen, setPhoneSearchOpen] = useState(false);
  const phoneSearchRef = useRef<HTMLInputElement>(null);

  // Search: local state, debounced into the URL.
  const queryFromUrl = searchParams.get("query") ?? "";
  const [search, setSearch] = useState(queryFromUrl);
  const searchParamsRef = useRef(searchParams);
  searchParamsRef.current = searchParams;
  useEffect(() => setSearch(queryFromUrl), [queryFromUrl]);
  useEffect(() => {
    const timer = setTimeout(() => {
      const params = new URLSearchParams(searchParamsRef.current);
      if (search === (params.get("query") ?? "")) return;
      if (search) params.set("query", search);
      else params.delete("query");
      params.delete("page");
      navigate({ search: params.toString() ? `?${params}` : "" }, { preventScrollReset: true });
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  if (error) {
    return <LoaderError title={t("bookings.title")} />;
  }

  /** The current URL with some params changed; filters always go back to page 1. */
  const hrefWith = (changes: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    params.delete("page");
    params.delete("bookingId");
    const qs = params.toString();
    return `/bookings${qs ? `?${qs}` : ""}`;
  };
  const go = (changes: Record<string, string | null>) => navigate(hrefWith(changes), { preventScrollReset: true });

  const propertyIds = properties.map((p) => p.id);
  const colorOf = (id: string) => propertyColor(id, propertyIds);

  const openBooking = (id: string) => {
    setSelectedBookingId(id);
    setPanelOpened(true);
  };
  const closePanel = () => {
    setPanelOpened(false);
    setSelectedBookingId(null);
    if (searchParams.has("bookingId")) {
      const params = new URLSearchParams(searchParams);
      params.delete("bookingId");
      setSearchParams(params, { replace: true });
    }
    revalidate();
  };

  const tabLabels: Record<Tab, string> = {
    all: t("bookingsList.tab.all"),
    upcoming: t("bookingsList.tab.upcoming"),
    current: t("bookingsList.tab.current"),
    past: t("bookingsList.tab.past"),
    cancelled: t("bookingsList.tab.cancelled"),
  };
  const statusOptions = TABS.map((key) => ({
    value: key,
    label: tabLabels[key],
    count: counts[key] ?? 0,
  }));
  const propertyOptions = [
    { value: "", label: t("bookingsList.allProperties") },
    ...properties.map((p) => ({ value: p.id, label: p.name, color: colorOf(p.id) })),
  ];

  const periodOptions =
    tab === "upcoming"
      ? (["7d", "30d", "3m", "12m"] as const).map((p) => ({ value: p, label: t(`bookingsList.period.next.${p}`) }))
      : tab === "all" || tab === "cancelled"
        ? (["30d", "3m", "6m", "12m"] as const).map((p) => ({ value: p, label: t(`bookingsList.period.around.${p}`) }))
        : (["30d", "3m", "6m", "12m"] as const).map((p) => ({ value: p, label: t(`bookingsList.period.last.${p}`) }));
  if (period === "custom" && customRange) {
    periodOptions.unshift({
      value: "custom" as never,
      label: `${shortDate(customRange[0], lang)} – ${shortDate(customRange[1], lang)}`,
    });
  }
  const channel = searchParams.get("channel") ?? "";
  const channelOptions = [
    { value: "", label: t("bookingsList.allChannels") },
    ...CHANNELS.map((c) => ({ value: c, label: channelLabel(c, t) })),
  ];
  const selectedProperty = searchParams.get("property_id");

  // Summary: "12 reservas · 41 noches" (nights only when every booking is loaded).
  const activeBookings = bookings.filter((b) => !isCancelled(b));
  const nights = activeBookings.reduce((sum, b) => sum + nightsOf(b), 0);
  const summaryParts = [t("bookingsList.count", { count: total })];
  if (bookings.length === total && tab !== "cancelled" && nights > 0) {
    summaryParts.push(t("bookingsList.nights", { count: nights }));
  }

  const groups: TimeGroup<Booking>[] =
    tab === "past" || tab === "cancelled"
      ? groupByMonthDesc(bookings, (b) => b.from)
      : tab === "all"
        ? [
            // Stays still ahead (or running) grouped by week, then ended ones by month, newest first.
            ...groupUpcoming(bookings.filter((b) => b.to >= today), (b) => b.from, today),
            ...groupByMonth(bookings.filter((b) => b.to < today), (b) => b.from, "desc", "ended-"),
          ]
      : groupUpcoming(bookings, (b) => b.from, today);

  const hasFilters = ["property_id", "channel", "query"].some((k) => searchParams.has(k));
  const nothingAtAll =
    tab === "upcoming" && !hasFilters && TABS.every((t) => counts[t] === 0);
  const totalPages = Math.ceil(total / PAGE_SIZE);

  const searchPill = (className?: string) => (
    <SearchPill
      value={search}
      onChange={setSearch}
      placeholder={t("bookingsList.searchPlaceholder")}
      inputRef={phoneSearchRef}
      className={className}
    />
  );

  return (
    <Container fluid={true}>
      <ListPage actionsWidth={150}>
        <ListHeader
          title={t("bookings.title")}
          summary={hasProperties ? summaryParts.join(" · ") : undefined}
          action={hasProperties ? { label: t("bookings.create"), to: "/bookings/new" } : undefined}
          onSearchClick={
            hasProperties
              ? () => {
                  setPhoneSearchOpen((o) => !o);
                  requestAnimationFrame(() => phoneSearchRef.current?.focus());
                }
              : undefined
          }
          searchLabel={t("bookingsList.searchPlaceholder")}
        />

        {!hasProperties ? (
          <EmptyState
            title={t("bookings.emptyNoPropertiesTitle")}
            subtitle={t("bookings.emptyNoPropertiesSubtitle")}
            image="/icons/briefcase-metal.svg"
            button={{ name: t("common.addFirstProperty"), url: "/properties/new" }}
          />
        ) : (
          <>
            <div className={classes.filters}>
              {phoneSearchOpen && <div className={classes.phoneOnly}>{searchPill()}</div>}
              <div className={classes.filterRow}>
                {!phoneSearchOpen && searchPill(classes.hideOnPhone)}
                {tab !== "current" && (
                  <PillMenu
                    label={t("bookingsList.period.label")}
                    value={period}
                    options={periodOptions}
                    onChange={(value) => go({ period: value === "custom" ? null : value, from: null, to: null })}
                    icon={<IconCalendarEvent size={15} stroke={2} />}
                    active={period !== DEFAULT_PERIOD}
                  />
                )}
                <PillMenu
                  label={t("bookingsList.tabsLabel")}
                  value={tab}
                  options={statusOptions}
                  // Switching status keeps property/channel/search, resets the period.
                  onChange={(value) => go({ tab: value === "upcoming" ? null : value, period: null, from: null, to: null })}
                />
                {properties.length > 1 && (
                  <PillMenu
                    label={t("bookingsList.propertiesLabel")}
                    value={selectedProperty ?? ""}
                    options={propertyOptions}
                    onChange={(value) => go({ property_id: value || null })}
                    active={!!selectedProperty}
                  />
                )}
                <PillMenu
                  label={t("bookingsList.channel")}
                  value={channel}
                  options={channelOptions}
                  onChange={(value) => go({ channel: value || null })}
                  active={!!channel}
                />
                <span className={classes.spacer} />
                <ViewToggle
                  value={view}
                  onChange={setView}
                  rowsLabel={t("lists.view.rows")}
                  tableLabel={t("lists.view.table")}
                  label={t("lists.view.label")}
                />
              </div>
            </div>

            {bookings.length === 0 ? (
              nothingAtAll ? (
                <ListEmpty
                  icon={<IconCalendarEvent size={26} stroke={1.75} />}
                  title={t("bookingsList.empty.none.title")}
                  text={t("bookingsList.empty.none.text")}
                  action={{ label: t("bookings.create"), to: "/bookings/new" }}
                />
              ) : (
                <ListEmpty
                  icon={<IconCalendarEvent size={26} stroke={1.75} />}
                  title={t(`bookingsList.empty.${tab}.title`)}
                  text={hasFilters ? t("bookingsList.empty.filtered") : t(`bookingsList.empty.${tab}.text`)}
                />
              )
            ) : view === "table" ? (
              <>
                <div className={classes.hideOnPhone}>
                  <BookingsTableView bookings={bookings} today={today} colorOf={colorOf} onOpen={openBooking} />
                </div>
                <div className={classes.phoneOnly}>
                  <GroupedRows groups={groups} today={today} lang={lang} colorOf={colorOf} onOpen={openBooking} />
                </div>
              </>
            ) : (
              <GroupedRows groups={groups} today={today} lang={lang} colorOf={colorOf} onOpen={openBooking} />
            )}

            {totalPages > 1 && (
              <div className={classes.pagination}>
                <Pagination
                  total={totalPages}
                  value={page + 1}
                  radius="xl"
                  onChange={(p) => {
                    const params = new URLSearchParams(searchParams);
                    params.set("page", String(p - 1));
                    navigate(`/bookings?${params}`);
                  }}
                />
              </div>
            )}
          </>
        )}
      </ListPage>

      <BookingDetailsPanel bookingId={selectedBookingId} opened={panelOpened} onClose={closePanel} />
    </Container>
  );
}

function GroupedRows({
  groups,
  today,
  lang,
  colorOf,
  onOpen,
}: {
  groups: TimeGroup<Booking>[];
  today: string;
  lang: string;
  colorOf: (propertyId: string) => string;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className={classes.groups}>
      {groups.map((group) => (
        <ListGroup
          key={group.key}
          title={groupTitle(group, today, lang, t)}
          range={group.range && group.titleKey !== "lists.group.month" ? formatRange(group.range, lang) : undefined}
          count={t("bookingsList.count", { count: group.items.length })}
          tone={group.tone}
        >
          {group.items.map((b) => (
            <BookingRow key={b.id} booking={b} today={today} color={colorOf(b.property?.id ?? "")} onOpen={() => onOpen(b.id)} />
          ))}
        </ListGroup>
      ))}
    </div>
  );
}
