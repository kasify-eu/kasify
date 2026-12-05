/**
 * Property detail page pieces:
 *
 *  <AvailabilityStrip>   next 60 days: bookings lane + scheduled tasks lane
 *  <ScheduleRow>         one check-in / check-out / task (or a past stay) in the lists
 *  <AsideCard>           white card of the right column (Canales, Estancia, Acceso, Equipo)
 */
import {
  IconArrowRight,
  IconBrush,
  IconChevronLeft,
  IconChevronRight,
  IconLogin2,
  IconLogout2,
  IconTool,
} from "@tabler/icons-react";
import dayjs from "dayjs";
import "dayjs/locale/es";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { channelLabel } from "~/components/list-kit/channel";
import { bookingBars, STRIP_DAYS, taskBars } from "~/lib/property-schedule";
import type { Booking } from "~/types/bookings";
import type { Task } from "~/types/tasks";
import classes from "./index.module.css";

export { classes as propertyDetailClasses };

export const useDayFormat = () => {
  const { i18n } = useTranslation();
  const lang = i18n.language?.startsWith("es") ? "es" : "en";
  return {
    lang,
    short: (date: string) => dayjs(date).locale(lang).format(lang === "es" ? "D MMM" : "MMM D"),
    weekday: (date: string) => dayjs(date).locale(lang).format(lang === "es" ? "ddd D MMM" : "ddd, MMM D"),
  };
};

/** Guest shown for a booking: the name, "Huésped de Airbnb" for nameless imports, or nothing for staff. */
export function useGuestLabel(seesGuests: boolean) {
  const { t } = useTranslation();
  return (b: Booking): { label: string; anonymous: boolean } => {
    const name = [b.guest_first_name, b.guest_last_name].filter(Boolean).join(" ").trim();
    if (seesGuests && name) return { label: name, anonymous: false };
    if (!seesGuests) return { label: t("propertyDetails.booking"), anonymous: false };
    return {
      label: t("propertyDetails.guestFrom", { channel: channelLabel(b.channel ?? "", t) || "—" }),
      anonymous: true,
    };
  };
}

export const taskTone = (task: Task) => (task.task_type === "cleaning" ? "cleaning" : "other");

/* ── 60-day strip ────────────────────────────────────── */

interface AvailabilityStripProps {
  windowStart: string;
  today: string;
  bookings: Booking[] | null;
  tasks: Task[];
  seesGuests: boolean;
  occupancy: number | null;
  nightsInWindow: number | null;
  nextArrival: string | null;
  prevHref: string;
  nextHref: string;
  onBooking: (id: string) => void;
  onTask: (id: string) => void;
}

export function AvailabilityStrip({
  windowStart,
  today,
  bookings,
  tasks,
  seesGuests,
  occupancy,
  nightsInWindow,
  nextArrival,
  prevHref,
  nextHref,
  onBooking,
  onTask,
}: AvailabilityStripProps) {
  const { t } = useTranslation();
  const fmt = useDayFormat();
  const guestOf = useGuestLabel(seesGuests);
  const windowEnd = dayjs(windowStart).add(STRIP_DAYS - 1, "day").format("YYYY-MM-DD");
  const isDefault = windowStart === today;
  const todayOffset = dayjs(today).diff(dayjs(windowStart), "day");
  const showToday = todayOffset >= 0 && todayOffset < STRIP_DAYS;
  const ticks = Array.from({ length: STRIP_DAYS / 10 }, (_, i) => i * 10);
  const bBars = bookings ? bookingBars(bookings, windowStart) : [];
  const tBars = taskBars(tasks, windowStart);
  const pct = (f: number) => `${f * 100}%`;
  const days = (bar: { width: number }) => bar.width * STRIP_DAYS;

  return (
    <section className={classes.card} aria-labelledby="strip-title">
      <header className={classes.stripHead}>
        <div className={classes.stripTitle}>
          <h2 id="strip-title" className={classes.cardTitle}>
            {isDefault
              ? t("propertyDetails.strip.title", { count: STRIP_DAYS })
              : `${fmt.short(windowStart)} – ${fmt.short(windowEnd)}`}
          </h2>
          {occupancy !== null && (
            <span className={classes.occPill}>{t("propertyDetails.strip.occupancy", { percent: occupancy })}</span>
          )}
          {nightsInWindow !== null && (
            <span className={classes.muted}>
              {t("propertyDetails.strip.nights", { count: nightsInWindow })}
              {nextArrival && ` · ${t("propertyDetails.strip.nextArrival", { date: fmt.weekday(nextArrival) })}`}
            </span>
          )}
        </div>
        <div className={classes.stripNav}>
          <Link to={prevHref} preventScrollReset className={classes.navButton} aria-label={t("propertyDetails.strip.prev")}>
            <IconChevronLeft size={16} stroke={2} />
          </Link>
          <Link to={nextHref} preventScrollReset className={classes.navButton} aria-label={t("propertyDetails.strip.next")}>
            <IconChevronRight size={16} stroke={2} />
          </Link>
          <Link to="/calendar" className={classes.textLink}>
            {t("propertyDetails.strip.openCalendar")}
            <IconChevronRight size={14} stroke={2.2} />
          </Link>
        </div>
      </header>

      <div className={classes.stripScroll}>
        <div className={classes.strip}>
          <div className={classes.axis} aria-hidden="true">
            {ticks
              // The "Hoy" badge sits over the first label when today opens the window.
              .filter((d) => !(showToday && Math.abs(d - todayOffset) < 3))
              .map((d) => (
              <span key={d} style={{ left: pct(d / STRIP_DAYS) }}>
                {fmt.short(dayjs(windowStart).add(d, "day").format("YYYY-MM-DD"))}
              </span>
            ))}
          </div>

          <div className={classes.lanes}>
            {ticks.map((d) => (
              <span key={d} className={classes.gridLine} style={{ left: pct(d / STRIP_DAYS) }} aria-hidden="true" />
            ))}
            {showToday && (
              <span
                className={classes.todayLine}
                style={{ left: pct((todayOffset + 0.5) / STRIP_DAYS) }}
                aria-hidden="true"
              >
                <span>{t("propertyDetails.strip.today")}</span>
              </span>
            )}

            {bookings && (
              <div className={classes.lane}>
                <span className={classes.laneLabel}>{t("propertyDetails.strip.bookings")}</span>
                <div className={classes.laneTrack}>
                  {bBars.map((bar) => {
                    const b = bar.booking!;
                    const guest = guestOf(b).label;
                    const title = `${guest} · ${fmt.short(b.from.slice(0, 10))} → ${fmt.short(b.to.slice(0, 10))}`;
                    return (
                      <button
                        type="button"
                        key={bar.key}
                        className={classes.bookingBar}
                        data-cut-start={!bar.startsInside || undefined}
                        data-cut-end={!bar.endsInside || undefined}
                        style={{ left: pct(bar.left), width: pct(bar.width) }}
                        title={title}
                        aria-label={title}
                        onClick={() => onBooking(b.id)}
                      >
                        {/* Short stays: room for the name first, the entry/exit marks only when it fits. */}
                        {bar.startsInside && days(bar) >= 5 && (
                          <IconLogin2 size={13} stroke={2.2} className={classes.barIcon} />
                        )}
                        {days(bar) >= 2.5 && <span className={classes.barText}>{guest}</span>}
                        {bar.endsInside && days(bar) >= 5 && (
                          <IconLogout2 size={13} stroke={2.2} className={classes.barIconEnd} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className={classes.lane}>
              <span className={classes.laneLabel}>{t("propertyDetails.strip.tasks")}</span>
              <div className={classes.laneTrack}>
                {tBars.map((bar) => {
                  const task = bar.task!;
                  const title = `${t(`tasks.type.${task.task_type ?? "cleaning"}`)} · ${fmt.weekday(task.from.slice(0, 10))} ${task.from.slice(11, 16)}`;
                  return (
                    <button
                      type="button"
                      key={bar.key}
                      className={classes.taskBar}
                      data-tone={taskTone(task)}
                      style={{ left: pct(bar.left), width: pct(bar.width) }}
                      title={title}
                      aria-label={title}
                      onClick={() => onTask(task.id)}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      <footer className={classes.legend}>
        {bookings && (
          <span>
            <i className={classes.legendBooking} />
            {t("propertyDetails.strip.legendBooking")}
          </span>
        )}
        <span>
          <i data-tone="cleaning" />
          {t("propertyDetails.strip.legendCleaning")}
        </span>
        <span>
          <i data-tone="other" />
          {t("propertyDetails.strip.legendOther")}
        </span>
      </footer>
    </section>
  );
}

/* ── Rows ────────────────────────────────────────────── */

export type RowKind = "checkin" | "checkout" | "cleaning" | "other" | "stay";

const ROW_ICON: Record<RowKind, ReactNode> = {
  checkin: <IconLogin2 size={14} stroke={2.2} />,
  checkout: <IconLogout2 size={14} stroke={2.2} />,
  cleaning: <IconBrush size={14} stroke={2.2} />,
  other: <IconTool size={14} stroke={2.2} />,
  stay: <IconLogin2 size={14} stroke={2.2} />,
};

interface ScheduleRowProps {
  kind: RowKind;
  date: string;
  typeLabel: string;
  title: string;
  pills?: ReactNode;
  sub?: string;
  highlight?: boolean;
  muted?: boolean;
  onOpen: () => void;
  note?: ReactNode;
}

export function ScheduleRow({ kind, date, typeLabel, title, pills, sub, highlight, muted, onOpen, note }: ScheduleRowProps) {
  const { t } = useTranslation();
  const { lang } = useDayFormat();
  const d = dayjs(date).locale(lang);
  return (
    <li className={classes.rowItem}>
      <div className={classes.row} data-muted={muted || undefined}>
        <span className={classes.tile} data-highlight={highlight || undefined} aria-hidden="true">
          <span>{d.format("ddd").replace(".", "")}</span>
          <b>{d.format("D")}</b>
        </span>
        <div className={classes.rowMain}>
          <span className={classes.rowType} data-kind={kind}>
            <span className={classes.rowIcon}>{ROW_ICON[kind]}</span>
            {typeLabel}
          </span>
          <button type="button" className={classes.rowTitle} onClick={onOpen}>
            {title}
          </button>
          {pills && <span className={classes.rowPills}>{pills}</span>}
          {sub && <p className={classes.rowSub}>{sub}</p>}
        </div>
        <button type="button" className={classes.rowOpen} onClick={onOpen} tabIndex={-1} aria-hidden="true">
          {t("propertyDetails.view")}
          <IconChevronRight size={14} stroke={2.2} />
        </button>
      </div>
      {note}
    </li>
  );
}

export function MissingCleaningNote({ onSchedule, canSchedule }: { onSchedule: () => void; canSchedule: boolean }) {
  const { t } = useTranslation();
  return (
    <p className={classes.note}>
      <IconBrush size={14} stroke={2} aria-hidden="true" />
      <span>{t("propertyDetails.missingCleaning")}</span>
      {canSchedule && (
        <button type="button" onClick={onSchedule}>
          {t("propertyDetails.scheduleCleaning")}
          <IconArrowRight size={13} stroke={2.2} />
        </button>
      )}
    </p>
  );
}

export function Pill({ tone, children, title }: { tone?: "indigo" | "ok" | "warn" | "rose" | "slate"; children: ReactNode; title?: string }) {
  return (
    <span className={classes.pill} data-tone={tone ?? "slate"} title={title}>
      {children}
    </span>
  );
}

/* ── Aside ───────────────────────────────────────────── */

export function AsideCard({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={`${classes.card} ${classes.asideCard}`}>
      <header className={classes.asideHead}>
        <h2 className={classes.cardTitle}>{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}
