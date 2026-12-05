import {
  IconBabyCarriage,
  IconBrandAirbnb,
  IconCalendarMonth,
  IconCheck,
  IconChevronRight,
  IconClock,
  IconHome,
  IconLogin,
  IconLogout,
  IconMoodKid,
  IconMoon,
  IconPlus,
  IconSparkles,
  IconTool,
  IconUser,
} from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import type { Activity, TimelineGroup } from "~/types/activities";
import { isOwnerStay } from "~/types/bookings";
import { Link } from "react-router";
import {
  computeSesState,
  SES_STATE_LABEL_KEY,
  type SesState,
} from "~/lib/ses-status";
import { findNextEvent, propertyColor, sortDayActivities } from "~/lib/agenda";
import classes from "./agenda.module.css";

type ActivityKind = Activity["type"];
type TFn = ReturnType<typeof useTranslation>["t"];

interface ActivityTimelineProps {
  timeline: TimelineGroup[];
  /** ISO instant from the loader; decides which event is "next". */
  now: string;
  /** Property ids in a stable order; drives the per-property colour dot. */
  propertyIds: string[];
  onBookingClick?: (bookingId: string) => void;
  onTaskClick?: (taskId: string) => void;
  /** "Asignar limpieza" on a check-out: open task creation for that property/day. */
  onAssignCleaning?: (propertyId: string, date: string) => void;
}

interface RowHandlers {
  onBookingClick?: (bookingId: string) => void;
  onTaskClick?: (taskId: string) => void;
  onAssignCleaning?: (propertyId: string, date: string) => void;
}

export function ActivityTimeline({
  timeline,
  now,
  propertyIds,
  onBookingClick,
  onTaskClick,
  onAssignCleaning,
}: ActivityTimelineProps) {
  const { t, i18n } = useTranslation();

  if (!timeline || timeline.length === 0) {
    return <AgendaEmpty t={t} />;
  }

  const next = findNextEvent(timeline, new Date(now));
  // The day that holds the next event gets the highlighted card. With no
  // upcoming event, no day is highlighted.
  const highlightedDate = next?.groupDate ?? null;
  const handlers: RowHandlers = { onBookingClick, onTaskClick, onAssignCleaning };

  function dateOffsetLabel(offset: number): string {
    if (offset === 0) return t("timeline.today");
    if (offset === 1) return t("timeline.tomorrow");
    if (offset === -1) return t("timeline.yesterday");
    if (offset > 1) return t("timeline.inDays", { count: offset });
    return t("timeline.daysAgo", { count: -offset });
  }

  return (
    <div className={classes.root}>
      {timeline.map((group) => {
        const activities = sortDayActivities(group.activities);
        const highlighted = group.date === highlightedDate;
        const day = new Date(group.date + "T00:00:00");
        const label = (
          <span className={classes.dayLabel}>
            <span className={classes.dayRel}>{dateOffsetLabel(group.date_offset)}</span>
            <span className={`${classes.dayDate} ${classes.dayDateLong}`}>
              <span className={classes.dayDateWkd}>
                {day.toLocaleDateString(i18n.language, { weekday: "long" })}
              </span>
              {", "}
              {day.toLocaleDateString(i18n.language, { day: "numeric", month: "long" })}
            </span>
            {/* Phones: "sáb 5 dic", so label and date fit on one line. */}
            <span className={`${classes.dayDate} ${classes.dayDateShort}`} aria-hidden="true">
              <span className={classes.dayDateWkd}>
                {day.toLocaleDateString(i18n.language, { weekday: "short" }).replace(".", "")}
              </span>{" "}
              {day.toLocaleDateString(i18n.language, { day: "numeric", month: "short" }).replace(".", "")}
            </span>
          </span>
        );

        return (
          <section key={group.date} className={classes.day}>
            {!highlighted && <div className={classes.dayHead}>{label}</div>}
            <div className={classes.card} data-highlighted={highlighted || undefined}>
              {highlighted && (
                <div className={classes.cardStrip}>
                  {label}
                  <span className={classes.nextLabel}>{t("timeline.nextEvent")}</span>
                </div>
              )}
              <ol className={classes.events}>
                {activities.map((activity, index) => (
                  <ActivityRow
                    key={activity.id}
                    activity={activity}
                    date={group.date}
                    isNext={activity.id === next?.activityId}
                    position={
                      activities.length === 1
                        ? "single"
                        : index === 0
                          ? "first"
                          : index === activities.length - 1
                            ? "last"
                            : "middle"
                    }
                    color={propertyColor(activity.property_id, propertyIds)}
                    handlers={handlers}
                  />
                ))}
              </ol>
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** Calm empty day: a faded preview of what the timeline will look like. */
function AgendaEmpty({ t }: { t: TFn }) {
  const ghosts: { kind: ActivityKind; time: string; title: string; meta: string }[] = [
    { kind: "check_out", time: "11:00", title: "w-44", meta: "w-28" },
    { kind: "cleaning", time: "12:00", title: "w-32", meta: "w-36" },
    { kind: "check_in", time: "16:00", title: "w-40", meta: "w-24" },
  ];
  return (
    <div className={classes.root}>
      <section className={classes.empty} aria-labelledby="agenda-empty-title">
        <ol className={classes.emptyPreview} aria-hidden="true">
          {ghosts.map((g, index) => (
            <li
              key={g.kind}
              className={classes.emptyRow}
              data-position={index === 0 ? "first" : index === ghosts.length - 1 ? "last" : "middle"}
            >
              <span className={classes.emptyTime}>{g.time}</span>
              <span className={classes.nodeCol}>
                <span className={classes.node} data-kind={g.kind}>
                  <KindIcon kind={g.kind} />
                </span>
              </span>
              <span className={classes.emptyLines}>
                <span className={classes.emptyLine} data-size={g.title} />
                <span className={classes.emptyLine} data-size={g.meta} data-tone="soft" />
              </span>
            </li>
          ))}
        </ol>
        <div className={classes.emptyText}>
          <h2 id="agenda-empty-title" className={classes.emptyTitle}>
            {t("timeline.empty.title")}
          </h2>
          <p className={classes.emptySubtitle}>{t("timeline.empty.subtitle")}</p>
          <div className={classes.emptyActions}>
            <Link to="/bookings/new" className={classes.action} data-variant="primary">
              <IconPlus size={16} stroke={2} />
              {t("timeline.empty.createBooking")}
            </Link>
            <Link to="/calendar" className={classes.action}>
              <IconCalendarMonth size={16} stroke={2} />
              {t("timeline.empty.openCalendar")}
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

interface ActivityRowProps {
  activity: Activity;
  date: string;
  isNext: boolean;
  position: "single" | "first" | "middle" | "last";
  color: string;
  handlers: RowHandlers;
}

function isTaskKind(kind: ActivityKind): boolean {
  return kind === "cleaning" || kind === "maintenance";
}

function ActivityRow({ activity, date, isNext, position, color, handlers }: ActivityRowProps) {
  const { t, i18n } = useTranslation();
  const isTask = isTaskKind(activity.type);

  const openDetail = () => {
    if (isTask && activity.task) handlers.onTaskClick?.(activity.task.id);
    else if (activity.booking) handlers.onBookingClick?.(activity.booking.id);
  };

  return (
    <li
      className={classes.row}
      data-kind={activity.type}
      data-position={position}
      onClick={openDetail}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openDetail();
        }
      }}
    >
      <TimeColumn activity={activity} t={t} />
      <div className={classes.nodeCol}>
        <span className={classes.node} data-kind={activity.type} data-next={isNext || undefined}>
          <KindIcon kind={activity.type} />
        </span>
      </div>
      {/* Phones show the status on the top line, next to the time. */}
      <div className={classes.statusTop} aria-hidden="true">
        <RowStatus activity={activity} t={t} short />
      </div>
      <div className={classes.content}>
        <div className={classes.titleRow}>
          <RowTitle activity={activity} t={t} />
          <RowStatus activity={activity} t={t} />
        </div>
        <RowMeta activity={activity} t={t} lang={i18n.language} color={color} />
        {activity.type === "check_in" && activity.booking?.special_requests && (
          <div className={classes.special}>{activity.booking.special_requests}</div>
        )}
        {isTask && activity.task?.notes && (
          <div className={classes.notes}>{activity.task.notes}</div>
        )}
      </div>
      <RowActions activity={activity} date={date} handlers={handlers} t={t} />
    </li>
  );
}

function RowActions({
  activity,
  date,
  handlers,
  t,
}: {
  activity: Activity;
  date: string;
  handlers: RowHandlers;
  t: TFn;
}) {
  const booking = activity.booking;
  const task = activity.task;
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };

  const viewBooking = booking && handlers.onBookingClick && (
    <button
      type="button"
      className={classes.action}
      onClick={stop(() => handlers.onBookingClick?.(booking.id))}
    >
      {t("timeline.actions.viewBooking")}
      <IconChevronRight size={14} stroke={2} />
    </button>
  );

  const viewTask = task && handlers.onTaskClick && (
    <button
      type="button"
      className={classes.action}
      onClick={stop(() => handlers.onTaskClick?.(task.id))}
    >
      {t("timeline.actions.viewTask")}
      <IconChevronRight size={14} stroke={2} />
    </button>
  );

  let primary: React.ReactNode = null;
  switch (activity.type) {
    case "check_in":
      if (booking && !isOwnerStay(booking.channel)) {
        // TODO(agenda): wire "Enviar instrucciones" once the API exposes an
        // endpoint to (re)send the check-in instructions to the guest.
        primary = (
          <button
            type="button"
            className={classes.action}
            disabled
            title={t("timeline.actions.comingSoon")}
            onClick={(e) => e.stopPropagation()}
          >
            {t("timeline.actions.sendInstructions")}
          </button>
        );
      }
      break;
    case "check_out":
      if (handlers.onAssignCleaning) {
        primary = (
          <button
            type="button"
            className={classes.action}
            onClick={stop(() => handlers.onAssignCleaning?.(activity.property_id, date))}
          >
            {t("timeline.actions.assignCleaning")}
          </button>
        );
      }
      break;
    case "cleaning":
    case "maintenance":
      // Reassignment lives in the task details panel (crew assignment section).
      if (task && handlers.onTaskClick) {
        primary = (
          <button
            type="button"
            className={classes.action}
            onClick={stop(() => handlers.onTaskClick?.(task.id))}
          >
            {t("timeline.actions.reassign")}
          </button>
        );
      }
      break;
  }

  const secondary = isTaskKind(activity.type) ? viewTask : viewBooking;
  if (!primary && !secondary) return <div className={classes.actions} />;

  return (
    <div className={classes.actions}>
      {primary}
      {secondary}
    </div>
  );
}

function KindIcon({ kind }: { kind: ActivityKind }) {
  const size = 18;
  const stroke = 2;
  switch (kind) {
    case "check_in":
      return <IconLogin size={size} stroke={stroke} />;
    case "check_out":
      return <IconLogout size={size} stroke={stroke} />;
    case "current_guest":
      return <IconMoon size={size} stroke={stroke} />;
    case "cleaning":
      return <IconSparkles size={size} stroke={stroke} />;
    case "maintenance":
      return <IconTool size={size} stroke={stroke} />;
    default:
      return <IconHome size={size} stroke={stroke} />;
  }
}

function TimeColumn({ activity, t }: { activity: Activity; t: TFn }) {
  if (activity.type === "current_guest") {
    const sub = computeDayOfStay(activity, t);
    return (
      <div className={classes.time}>
        <span className={`${classes.timeMain} ${classes.timeMainQuiet}`}>
          {t("timeline.now")}
        </span>
        {sub && <span className={classes.timeSub}>{sub}</span>}
      </div>
    );
  }

  if (isTaskKind(activity.type)) {
    return (
      <div className={classes.time}>
        <span className={classes.timeMain}>{activity.time ?? "—"}</span>
        {activity.end_time && (
          <span className={classes.timeEnd}>– {activity.end_time}</span>
        )}
      </div>
    );
  }

  const subKey =
    activity.type === "check_in"
      ? "timeline.checkIn"
      : activity.type === "check_out"
        ? "timeline.checkOut"
        : null;
  return (
    <div className={classes.time}>
      <span className={classes.timeMain}>{activity.time ?? "—"}</span>
      {subKey && <span className={classes.timeSub}>{t(subKey)}</span>}
    </div>
  );
}

function computeDayOfStay(activity: Activity, t: TFn): string | null {
  const b = activity.booking;
  if (!b) return null;
  const fromDate = parseIsoDate(b.from);
  const toDate = parseIsoDate(b.to);
  if (!fromDate || !toDate) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const msPerDay = 86_400_000;
  const total = Math.max(1, Math.round((toDate.getTime() - fromDate.getTime()) / msPerDay));
  const day = Math.max(
    1,
    Math.min(total, Math.round((today.getTime() - fromDate.getTime()) / msPerDay) + 1),
  );
  return t("timeline.dayOfTotal", { day, total });
}

function parseIsoDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function RowTitle({ activity, t }: { activity: Activity; t: TFn }) {
  if (isTaskKind(activity.type)) {
    return (
      <span className={classes.title}>
        {t(activity.type === "cleaning" ? "timeline.cleaning" : "timeline.maintenance")}
      </span>
    );
  }
  const b = activity.booking;
  const guestName = `${b?.guest_first_name ?? ""} ${b?.guest_last_name ?? ""}`.trim();
  return <span className={classes.title}>{guestName || "—"}</span>;
}

function RowStatus({ activity, t, short = false }: { activity: Activity; t: TFn; short?: boolean }) {
  if (activity.type !== "check_in" && activity.type !== "current_guest") return null;
  const b = activity.booking;
  // Owner stays have no guest check-in to complete.
  if (!b || isOwnerStay(b.channel)) return null;
  const completed = !!b.checkin_completed_at;
  return (
    <span className={classes.statusPill} data-state={completed ? "completed" : "pending"}>
      {completed ? <IconCheck size={13} stroke={2.5} /> : <IconClock size={13} stroke={2} />}
      {short
        ? t(completed ? "timeline.checkinCompletedShort" : "timeline.checkinPendingShort")
        : t(completed ? "timeline.checkinCompleted" : "timeline.checkinPending")}
    </span>
  );
}

function propertyNameOf(activity: Activity): string {
  return activity.booking?.property?.name ?? activity.task?.property_name ?? "";
}

function RowMeta({
  activity,
  t,
  lang,
  color,
}: {
  activity: Activity;
  t: TFn;
  lang: string;
  color: string;
}) {
  const items: React.ReactNode[] = [];
  const propertyName = propertyNameOf(activity);
  if (propertyName) {
    items.push(
      <span key="property" className={classes.propertyChip}>
        <span className={classes.propertyDot} style={{ background: color }} />
        {propertyName}
      </span>,
    );
  }

  if (isTaskKind(activity.type)) {
    items.push(
      <span key="assignee" className={classes.mk}>
        <IconUser size={14} />
        <span className={classes.mkVal}>
          {activity.task?.assigned_to_name ?? t("timeline.unassigned")}
        </span>
      </span>,
    );
    return <div className={classes.meta}>{items}</div>;
  }

  const b = activity.booking;
  if (!b) return items.length ? <div className={classes.meta}>{items}</div> : null;

  const guestParts: React.ReactNode[] = [];
  const adults = b.adults_count ?? 0;
  const children = b.children_count ?? 0;
  const infants = b.infants_count ?? 0;
  if (adults > 0) {
    guestParts.push(
      <span key="a" className={classes.guestCount} title={t("timeline.adults", { count: adults })}>
        <IconUser size={14} />
        {adults}
      </span>,
    );
  }
  if (children > 0) {
    guestParts.push(
      <span key="c" className={classes.guestCount} title={t("timeline.children", { count: children })}>
        <IconMoodKid size={14} />
        {children}
      </span>,
    );
  }
  if (infants > 0) {
    guestParts.push(
      <span key="i" className={classes.guestCount} title={t("timeline.babies", { count: infants })}>
        <IconBabyCarriage size={14} />
        {infants}
      </span>,
    );
  }
  if (guestParts.length > 0) {
    items.push(
      <span key="guests" className={classes.guests}>
        {guestParts}
      </span>,
    );
  }

  if (b.channel) {
    items.push(<ChannelChip key="channel" channel={b.channel} t={t} />);
  }

  if (activity.type === "current_guest") {
    items.push(
      <span key="leaves" className={classes.mk}>
        <span className={classes.mkVal}>
          {t("timeline.checkoutOn", { date: formatShortDate(b.to, lang) })}
        </span>
      </span>,
    );
  }

  if (activity.type === "check_in" || activity.type === "current_guest") {
    const sesState = computeSesState(b);
    if (sesState) items.push(<SesStatus key="ses-status" state={sesState} t={t} />);
  }

  return <div className={classes.meta}>{items}</div>;
}

const CHANNEL_LABEL_KEYS: Record<string, string> = {
  airbnb: "timeline.channelAirbnb",
  booking: "timeline.channelBooking",
  direct: "timeline.channelDirect",
  vrbo: "timeline.channelVrbo",
  google: "timeline.channelGoogle",
  owner: "timeline.channelOwner",
};

function ChannelChip({ channel, t }: { channel: string; t: TFn }) {
  const brand = channel.toLowerCase();
  const labelKey = CHANNEL_LABEL_KEYS[brand];
  const brandKey = labelKey ? brand : "other";
  return (
    <span className={classes.channel}>
      {brand === "airbnb" ? (
        <IconBrandAirbnb size={18} stroke={2} className={classes.channelLogo} aria-hidden="true" />
      ) : (
        <span className={classes.channelDot} data-brand={brandKey} />
      )}
      {labelKey ? t(labelKey) : channel}
    </span>
  );
}

function SesStatus({ state, t }: { state: SesState; t: TFn }) {
  return (
    <span className={classes.mk}>
      <span className={classes.statusDot} data-state={state} />
      <span className={classes.mkVal}>{t(SES_STATE_LABEL_KEY[state])}</span>
    </span>
  );
}

function formatShortDate(iso: string | null | undefined, lang: string): string {
  const d = parseIsoDate(iso);
  if (!d) return "—";
  return d.toLocaleDateString(lang, { day: "numeric", month: "short" });
}

