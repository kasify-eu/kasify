/**
 * calendar-view — the pieces of the /calendar page:
 *
 *  <CalendarNav>    Hoy, ‹ › and the range label
 *  <Timeline>       one row per property, 28 days, booking bars and task markers
 *  <MonthGrid>      one property, Monday-first weeks with stay bars and task chips
 *  <BookingCard>    detail of the picked booking (floating card; bottom sheet on phones)
 *  <CalendarLegend>
 */
import { Drawer, Tooltip } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconChevronLeft, IconChevronRight, IconSparkles, IconX } from "@tabler/icons-react";
import dayjs from "dayjs";
import "dayjs/locale/es";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { KitButton } from "~/components/modal-kit";
import { channelLabel } from "~/components/list-kit/channel";
import {
  bookingBars,
  occupancy,
  type Bar,
  type BookingState,
  type CalendarBooking,
  type CalendarRow,
  type CalendarTask,
} from "~/lib/calendar-view";
import { ISO } from "~/lib/list-periods";
import classes from "./calendar.module.css";

export { classes as calendarClasses };

/** Wraps the page so the views share the calendar's tokens. */
export function CalendarRoot({ children }: { children: ReactNode }) {
  return <div className={classes.root}>{children}</div>;
}

type T = (key: string, options?: Record<string, unknown>) => string;

const shortDate = (date: string, lang: string, format: string) => dayjs(date).locale(lang).format(format).replace(".", "");

/* ── Labels ──────────────────────────────────────────── */

export function guestLabel(b: CalendarBooking, t: T): string {
  return b.guest ?? t("calendar.guestFallback");
}

export function taskLabel(task: CalendarTask, t: T): string {
  return task.type ? t(`tasks.type.${task.type}`) : t("calendar.task");
}

function taskTooltip(task: CalendarTask, t: T): string {
  const times = task.from ? (task.to ? `${task.from}–${task.to}` : task.from) : null;
  return times ? `${taskLabel(task, t)} · ${times}` : taskLabel(task, t);
}

/** Booking channel as a 16px letter badge: Airbnb "a", Booking "B", anything else "D". */
function ChannelBadge({ channel }: { channel: string | null }) {
  if (!channel) return null;
  const [letter, color] = channel.includes("airbnb")
    ? ["a", "#FF385C"]
    : channel.includes("booking")
      ? ["B", "#003B95"]
      : ["D", "#64748B"];
  return (
    <span className={classes.badge} style={{ background: color }} aria-hidden="true">
      {letter}
    </span>
  );
}

/* ── Toolbar navigation ──────────────────────────────── */

export function CalendarNav({
  label,
  onToday,
  onPrev,
  onNext,
  prevLabel,
  nextLabel,
}: {
  label: string;
  onToday: () => void;
  onPrev: () => void;
  onNext: () => void;
  prevLabel: string;
  nextLabel: string;
}) {
  const { t } = useTranslation();
  return (
    <>
      <div className={classes.nav}>
        <button type="button" className={classes.todayButton} onClick={onToday}>
          {t("calendar.today")}
        </button>
        <button type="button" className={classes.arrow} onClick={onPrev} aria-label={prevLabel} title={prevLabel}>
          <IconChevronLeft size={18} stroke={2} />
        </button>
        <button type="button" className={classes.arrow} onClick={onNext} aria-label={nextLabel} title={nextLabel}>
          <IconChevronRight size={18} stroke={2} />
        </button>
      </div>
      <h2 className={classes.rangeLabel} aria-live="polite">
        {label}
      </h2>
    </>
  );
}

/* ── Timeline ────────────────────────────────────────── */

const isWeekend = (date: string) => {
  const d = dayjs(date).day();
  return d === 0 || d === 6;
};

interface Pick {
  booking: CalendarBooking;
  anchor: DOMRect;
}

export function Timeline({
  rows,
  days,
  today,
  colors,
  selectedId,
  onPickBooking,
  onPickTask,
  onCreateRange,
}: {
  rows: CalendarRow[];
  days: string[];
  today: string;
  colors: Record<string, string>;
  selectedId: string | null;
  onPickBooking: (pick: Pick) => void;
  onPickTask: (task: CalendarTask) => void;
  /** Drag across free days (mouse): check-in day … last night. */
  onCreateRange?: (propertyId: string, checkIn: string, checkOut: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("es") ? "es" : "en";
  const n = days.length;
  const todayIndex = days.indexOf(today);
  const [drag, setDrag] = useState<{ row: string; a: number; b: number } | null>(null);

  const dayAt = (e: React.PointerEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * n)));
  };

  return (
    <div className={classes.card}>
      <div className={classes.scroll}>
        <div className={classes.timeline} style={{ "--days": n } as CSSProperties}>
          <div className={classes.corner}>
            <span className={classes.upperLabel}>{t("calendar.propertyColumn")}</span>
          </div>
          <div className={classes.dayHeads}>
            {days.map((d) => (
              <div
                key={d}
                className={classes.dayHead}
                data-weekend={isWeekend(d) || undefined}
                data-today={d === today || undefined}
                title={shortDate(d, lang, "dddd D MMMM")}
              >
                <span aria-hidden="true">{shortDate(d, lang, "dd").charAt(0).toUpperCase()}</span>
                <span className={classes.dayNum}>{dayjs(d).date()}</span>
              </div>
            ))}
          </div>

          {rows.map((row) => {
            const bars = bookingBars(row.bookings, days[0], n);
            const tasks = row.tasks.filter((task) => task.date >= days[0] && task.date <= days[n - 1]);
            const rowDrag = drag?.row === row.id ? drag : null;
            return (
              <Fragment key={row.id}>
                <div className={classes.rowLabel}>
                  <span className={classes.rowName}>
                    <span className={classes.dot} style={{ background: colors[row.id] }} />
                    <span title={row.name}>{row.name}</span>
                  </span>
                  <span className={classes.rowMeta}>
                    {t("calendar.occupancy", { value: occupancy(row.bookings, days) })}
                  </span>
                </div>
                <div
                  className={classes.lane}
                  onPointerDown={(e) => {
                    if (!onCreateRange || e.pointerType !== "mouse" || e.button !== 0) return;
                    if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset.cell) return;
                    const i = dayAt(e);
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setDrag({ row: row.id, a: i, b: i });
                  }}
                  onPointerMove={(e) => {
                    if (!rowDrag) return;
                    const i = dayAt(e);
                    if (i !== rowDrag.b) setDrag({ ...rowDrag, b: i });
                  }}
                  onPointerUp={() => {
                    if (!rowDrag) return;
                    setDrag(null);
                    const lo = Math.min(rowDrag.a, rowDrag.b);
                    const hi = Math.max(rowDrag.a, rowDrag.b);
                    if (hi > lo && onCreateRange) {
                      onCreateRange(row.id, days[lo], dayjs(days[hi]).add(1, "day").format(ISO));
                    }
                  }}
                  onPointerCancel={() => setDrag(null)}
                >
                  <div className={classes.dayCells} aria-hidden="true">
                    {days.map((d) => (
                      <div key={d} data-cell="1" className={classes.dayCell} data-weekend={isWeekend(d) || undefined} />
                    ))}
                  </div>
                  {todayIndex >= 0 && (
                    <span className={classes.todayLine} style={{ left: `${((todayIndex + 0.5) / n) * 100}%` }} />
                  )}
                  {rowDrag && rowDrag.a !== rowDrag.b && (
                    <span
                      className={classes.dragRange}
                      style={{
                        left: `${(Math.min(rowDrag.a, rowDrag.b) / n) * 100}%`,
                        width: `${((Math.abs(rowDrag.b - rowDrag.a) + 1) / n) * 100}%`,
                      }}
                    />
                  )}
                  {bars.map(({ booking, left, width, cutStart, cutEnd }) => {
                    const label = `${guestLabel(booking, t)} · ${t("calendar.nightsShort", { count: booking.nights })}`;
                    return (
                      <button
                        key={booking.id}
                        type="button"
                        className={classes.bar}
                        data-state={booking.state}
                        data-selected={selectedId === booking.id || undefined}
                        data-cut-start={cutStart || undefined}
                        data-cut-end={cutEnd || undefined}
                        style={{ left: `${left * 100}%`, width: `${width * 100}%` }}
                        title={label}
                        aria-label={`${label}, ${t(`calendar.state.${booking.state}`)}`}
                        onClick={(e) => onPickBooking({ booking, anchor: e.currentTarget.getBoundingClientRect() })}
                      >
                        <ChannelBadge channel={booking.channel} />
                        <span className={classes.barText}>{label}</span>
                      </button>
                    );
                  })}
                  {tasks.map((task) => {
                    const index = dayjs(task.date).diff(dayjs(days[0]), "day");
                    const tip = taskTooltip(task, t);
                    return (
                      <Tooltip key={task.id} label={tip} withArrow openDelay={100}>
                        <button
                          type="button"
                          className={classes.task}
                          style={{ left: `${((index + 0.5) / n) * 100}%` }}
                          aria-label={tip}
                          onClick={() => onPickTask(task)}
                        >
                          <IconSparkles size={11} stroke={2.25} />
                        </button>
                      </Tooltip>
                    );
                  })}
                </div>
              </Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ── Month grid ──────────────────────────────────────── */

/** Bar height + gap of one booking lane in a week row. */
const LANE_PX = 26;

interface WeekBar extends Bar {
  lane: number;
}

/**
 * The stays of one week as bars (mid check-in day → mid check-out day, cut at the week's
 * edges), stacked in lanes so overlapping stays don't cover each other.
 */
function weekBars(bookings: CalendarBooking[], week: string[]): { bars: WeekBar[]; lanes: number } {
  const ends: number[] = [];
  const bars = bookingBars(bookings, week[0], 7)
    .sort((a, z) => a.left - z.left)
    .map((bar) => {
      let lane = ends.findIndex((end) => end <= bar.left + 1e-6);
      if (lane < 0) lane = ends.length;
      ends[lane] = bar.left + bar.width;
      return { ...bar, lane };
    });
  return { bars, lanes: ends.length };
}

export function MonthGrid({
  row,
  weeks,
  month,
  today,
  selectedId,
  onPickBooking,
  onPickTask,
}: {
  row: CalendarRow;
  weeks: string[][];
  /** "YYYY-MM" of the month shown; other days are greyed. */
  month: string;
  today: string;
  selectedId: string | null;
  onPickBooking: (pick: Pick) => void;
  onPickTask: (task: CalendarTask) => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("es") ? "es" : "en";

  return (
    <div className={classes.card}>
      <div className={classes.month}>
        {weeks[0].map((d) => (
          <div key={d} className={`${classes.weekday} ${classes.upperLabel}`} data-weekend={isWeekend(d) || undefined}>
            {shortDate(d, lang, "ddd").toUpperCase()}
          </div>
        ))}
      </div>
      {weeks.map((week) => {
        const { bars, lanes } = weekBars(row.bookings, week);
        return (
          <div key={week[0]} className={classes.week} style={{ "--lanes-h": `${lanes * LANE_PX}px` } as CSSProperties}>
            <div className={classes.month}>
              {week.map((d) => (
                <div
                  key={d}
                  className={classes.cell}
                  data-outside={!d.startsWith(month) || undefined}
                  data-weekend={isWeekend(d) || undefined}
                  data-today={d === today || undefined}
                >
                  <span className={classes.cellNum}>{dayjs(d).date()}</span>
                  <span className={classes.lanesSpace} aria-hidden="true" />
                  {row.tasks
                    .filter((task) => task.date === d)
                    .map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        className={classes.chip}
                        data-kind="task"
                        title={taskTooltip(task, t)}
                        onClick={() => onPickTask(task)}
                      >
                        ✦ {taskLabel(task, t)}
                        {task.from ? ` ${task.from}` : ""}
                      </button>
                    ))}
                </div>
              ))}
            </div>
            {bars.map(({ booking, left, width, cutStart, cutEnd, lane }) => {
              const name = guestLabel(booking, t);
              return (
                <button
                  key={booking.id}
                  type="button"
                  className={classes.bar}
                  data-size="sm"
                  data-state={booking.state}
                  data-selected={selectedId === booking.id || undefined}
                  data-cut-start={cutStart || undefined}
                  data-cut-end={cutEnd || undefined}
                  style={{ left: `${left * 100}%`, width: `${width * 100}%`, top: `calc(var(--bars-top) + ${lane * LANE_PX}px)` }}
                  title={`${name} · ${t("calendar.nights", { count: booking.nights })}`}
                  aria-label={`${name}, ${t(`calendar.state.${booking.state}`)}`}
                  onClick={(e) => onPickBooking({ booking, anchor: e.currentTarget.getBoundingClientRect() })}
                >
                  <ChannelBadge channel={booking.channel} />
                  <span className={classes.barText}>{name}</span>
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}


/* ── Booking card ────────────────────────────────────── */

const STATUS_TONE: Record<BookingState, string> = {
  current: "current",
  upcoming: "confirmed",
  past: "confirmed",
  cancelled: "cancelled",
};

function BookingCardBody({
  booking,
  propertyName,
  onClose,
  onOpen,
  onScheduleCleaning,
}: {
  booking: CalendarBooking;
  propertyName: string;
  onClose: () => void;
  onOpen: () => void;
  onScheduleCleaning?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("es") ? "es" : "en";
  const tone = STATUS_TONE[booking.state];
  const meta = [
    t("calendar.nights", { count: booking.nights }),
    booking.guests > 0 ? t("calendar.guests", { count: booking.guests }) : null,
    booking.channel ? channelLabel(booking.channel, t) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const tile = (label: string, date: string, time: string | null) => (
    <div className={classes.tile}>
      <span className={classes.upperLabel}>{label}</span>
      <span className={classes.tileDate}>{shortDate(date, lang, "ddd D MMM")}</span>
      {time && <span className={classes.tileTime}>{time}</span>}
    </div>
  );

  return (
    <div className={classes.cardBody}>
      <div className={classes.cardHead}>
        <div className={classes.cardTitle}>
          <span className={classes.upperLabel}>{propertyName}</span>
          <h3 className={classes.guest}>{guestLabel(booking, t)}</h3>
        </div>
        <button type="button" className={classes.close} onClick={onClose} aria-label={t("common.close")}>
          <IconX size={18} stroke={2} />
        </button>
      </div>
      <span className={classes.statusPill} data-tone={tone}>
        {t(`calendar.status.${tone}`)}
      </span>
      <div className={classes.tiles}>
        {tile(t("calendar.checkIn"), booking.from, booking.fromTime)}
        {tile(t("calendar.checkOut"), booking.to, booking.toTime)}
      </div>
      {meta && <p className={classes.meta}>{meta}</p>}
      <div className={classes.cardActions}>
        <KitButton size="sm" onClick={onOpen}>
          {t("calendar.viewBooking")}
        </KitButton>
        {onScheduleCleaning && booking.state !== "cancelled" && (
          <KitButton size="sm" variant="secondary" onClick={onScheduleCleaning}>
            {t("calendar.scheduleCleaning")}
          </KitButton>
        )}
      </div>
    </div>
  );
}

const CARD_WIDTH = 340;
const GAP = 8;

export function BookingCard({
  pick,
  propertyName,
  onClose,
  onOpen,
  onScheduleCleaning,
}: {
  pick: Pick | null;
  propertyName: string;
  onClose: () => void;
  onOpen: () => void;
  onScheduleCleaning?: () => void;
}) {
  const phone = useMediaQuery("(max-width: 767px)");
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);

  // Under the picked bar (above it when there's no room), kept inside the viewport.
  useLayoutEffect(() => {
    if (!pick || phone) return;
    const height = ref.current?.offsetHeight ?? 300;
    const { innerWidth: vw, innerHeight: vh } = window;
    const left = Math.min(Math.max(16, pick.anchor.left), vw - CARD_WIDTH - 16);
    const below = pick.anchor.bottom + GAP;
    const top = below + height <= vh - 16 ? below : Math.max(16, pick.anchor.top - GAP - height);
    setPosition({ top, left });
  }, [pick, phone]);

  useEffect(() => {
    if (!pick || phone) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (ref.current?.contains(target)) return;
      // A click on another booking picks it instead of only closing.
      if (target?.closest(`.${classes.bar}, .${classes.chip}`)) return;
      onClose();
    };
    const onScroll = () => onClose();
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("resize", onScroll);
    };
  }, [pick, phone, onClose]);

  if (phone) {
    return (
      <Drawer
        opened={pick != null}
        onClose={onClose}
        position="bottom"
        size="auto"
        withCloseButton={false}
        radius="18px 18px 0 0"
        padding={0}
        classNames={{ content: classes.sheet }}
      >
        {pick && (
          <div className={classes.root}>
            <BookingCardBody
              booking={pick.booking}
              propertyName={propertyName}
              onClose={onClose}
              onOpen={onOpen}
              onScheduleCleaning={onScheduleCleaning}
            />
          </div>
        )}
      </Drawer>
    );
  }

  if (!pick) return null;
  return (
    <div
      ref={ref}
      className={classes.popover}
      role="dialog"
      aria-label={guestLabelFor(pick.booking)}
      style={position ? { top: position.top, left: position.left } : { visibility: "hidden", top: 0, left: 0 }}
    >
      <BookingCardBody
        booking={pick.booking}
        propertyName={propertyName}
        onClose={onClose}
        onOpen={onOpen}
        onScheduleCleaning={onScheduleCleaning}
      />
    </div>
  );
}

const guestLabelFor = (b: CalendarBooking) => b.guest ?? undefined;

/* ── Legend ──────────────────────────────────────────── */

export function CalendarLegend() {
  const { t } = useTranslation();
  const item = (kind: string, label: string) => (
    <span className={classes.legendItem}>
      <span className={classes.swatch} data-kind={kind} />
      {label}
    </span>
  );
  return (
    <div className={classes.legend}>
      {item("current", t("calendar.legend.current"))}
      {item("upcoming", t("calendar.legend.upcoming"))}
      {item("cancelled", t("calendar.legend.cancelled"))}
      {item("task", t("calendar.legend.task"))}
      <span className={classes.hint}>{t("calendar.legend.hint")}</span>
    </div>
  );
}
