import {
  IconBabyCarriage,
  IconBucketDroplet,
  IconCalendarEvent,
  IconCalendarTime,
  IconClockHour4,
  IconDoorEnter,
  IconMapPin,
  IconMessageCircle,
  IconMoodKid,
  IconNavigation,
  IconNotes,
  IconPlant,
  IconSparkles,
  IconTools,
  IconUser,
} from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useFetcher, useLoaderData } from "react-router";
import { ApiClient, ApiClientError, createApiConfig } from "~/lib/api-client";
import type { Booking } from "~/types/bookings";
import type { Task, TaskType } from "~/types/tasks";
import type { Route } from "./+types/public";
import classes from "./public-task.module.css";

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token");

  if (!token) {
    return { task: null, error: "Missing task token", errorStatus: null };
  }

  try {
    const client = ApiClient.createPublic(request, createApiConfig());
    const response = await client.getPublicTask(token);
    return { task: response.data, error: null, errorStatus: null };
  } catch (err) {
    if (err instanceof ApiClientError && err.status === 403) {
      return { task: null, error: "Task link expired", errorStatus: 403 };
    }
    if (err instanceof ApiClientError && err.status === 404) {
      return { task: null, error: "Task not found", errorStatus: 404 };
    }
    return { task: null, error: "Unable to load task", errorStatus: null };
  }
}

export function meta() {
  return [{ title: "Kasify" }, { name: "robots", content: "noindex" }];
}

// API returns property-local datetimes labeled with `Z`. Strip the suffix so
// `new Date()` treats them as wall-clock time rather than UTC.
function parseLocal(iso: string): Date {
  return new Date(iso.replace(/[zZ]$/, "").replace(/([+-]\d{2}:?\d{2})$/, ""));
}

function formatTime(iso: string, locale: string): string {
  const d = parseLocal(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
}

function formatDate(iso: string, locale: string, withYear = false): string {
  const d = parseLocal(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(withYear ? { year: "numeric" } : {}),
  });
}

/** "HH:mm[:ss]" → "HH:mm". */
function formatClock(value: string | null | undefined): string | null {
  const match = value?.match(/^(\d{1,2}):(\d{2})/);
  return match ? `${match[1].padStart(2, "0")}:${match[2]}` : null;
}

function formatDuration(fromIso: string, toIso: string): string | null {
  const minutes = Math.round((parseLocal(toIso).getTime() - parseLocal(fromIso).getTime()) / 60000);
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m}`;
}

const TYPE_ICONS: Record<TaskType, typeof IconSparkles> = {
  cleaning: IconSparkles,
  maintenance: IconTools,
  pool: IconBucketDroplet,
  gardening: IconPlant,
};

function LanguageToggle() {
  const { i18n } = useTranslation();
  const fetcher = useFetcher();
  const current = i18n.language?.startsWith("es") ? "es" : "en";

  const select = (value: string) => {
    if (value === current) return;
    i18n.changeLanguage(value);
    fetcher.submit({ locale: value }, { method: "post", action: "/api/set-locale" });
  };

  return (
    <div className={classes.lang} role="group" aria-label="Language">
      {(["es", "en"] as const).map((lng) => (
        <button
          key={lng}
          type="button"
          className={classes.langBtn}
          data-active={current === lng || undefined}
          aria-pressed={current === lng}
          lang={lng}
          onClick={() => select(lng)}
        >
          {lng.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

function ErrorState({ status }: { status: number | null }) {
  const { t } = useTranslation();
  const expired = status === 403;
  return (
    <section className={classes.card}>
      <div className={classes.state}>
        <div className={classes.stateArt}>
          <img
            src={expired ? "/icons/task-done.svg" : "/icons/task-not-found.svg"}
            alt=""
            width={64}
            height={64}
          />
        </div>
        <h1 className={classes.stateTitle}>
          {expired ? t("publicTask.linkExpiredTitle") : t("publicTask.taskNotFound")}
        </h1>
        <p className={classes.stateText}>
          {expired ? t("publicTask.linkExpired") : t("publicTask.taskNotFoundHint")}
        </p>
      </div>
    </section>
  );
}

function TaskHero({ task }: { task: Task }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;

  const TYPE_LABELS: Record<TaskType, string> = {
    cleaning: t("tasks.type.cleaning"),
    maintenance: t("tasks.type.maintenance"),
    pool: t("tasks.type.pool"),
    gardening: t("tasks.type.gardening"),
  };
  const STATUS_LABELS = {
    pending: t("cleaningDetails.statusPending"),
    in_progress: t("cleaningDetails.statusInProgress"),
    completed: t("cleaningDetails.statusCompleted"),
  };

  const TypeIcon = task.task_type ? TYPE_ICONS[task.task_type] : IconCalendarTime;
  const property = task.property;
  const addressLine = [property?.address, [property?.zip_code, property?.city].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
  const mapsUrl = addressLine
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressLine)}`
    : null;

  const sameDay = task.from.slice(0, 10) === task.to.slice(0, 10);
  const duration = formatDuration(task.from, task.to);

  return (
    <section className={classes.card}>
      {property?.cover_image_url && (
        <img className={classes.cover} src={property.cover_image_url} alt="" />
      )}
      <div className={classes.hero}>
        <div className={classes.kicker}>
          {task.task_type && (
            <span className={classes.typePill}>
              <TypeIcon size={15} stroke={2} />
              {TYPE_LABELS[task.task_type]}
            </span>
          )}
          {task.status && (
            <span className={classes.statusPill} data-status={task.status}>
              {STATUS_LABELS[task.status]}
            </span>
          )}
        </div>

        <h1 className={classes.propertyName}>{property?.name}</h1>

        {addressLine && (
          <div className={classes.addressRow}>
            <div className={classes.address}>
              <IconMapPin size={17} stroke={1.9} />
              <span>{addressLine}</span>
            </div>
            {mapsUrl && (
              <a className={classes.mapsBtn} href={mapsUrl} target="_blank" rel="noopener noreferrer">
                <IconNavigation size={16} stroke={2} />
                {t("publicTask.directions")}
              </a>
            )}
          </div>
        )}
      </div>

      <div className={classes.ticket}>
        <div className={classes.eyebrow}>{t("publicTask.scheduledAt")}</div>
        <div className={classes.ticketDate}>
          {formatDate(task.from, locale)}
          {!sameDay && ` – ${formatDate(task.to, locale)}`}
        </div>
        <div className={classes.ticketTimes}>
          <div className={classes.timeBox}>
            <span className={classes.timeLabel}>{t("publicTask.start")}</span>
            <span className={classes.timeValue}>{formatTime(task.from, locale)}</span>
          </div>
          {duration && (
            <span className={classes.duration}>
              <IconClockHour4 size={13} stroke={2.2} />
              {duration}
            </span>
          )}
          <div className={classes.timeBox}>
            <span className={classes.timeLabel}>{t("publicTask.end")}</span>
            <span className={classes.timeValue}>{formatTime(task.to, locale)}</span>
          </div>
        </div>
      </div>
    </section>
  );
}

function NotesCard({ notes }: { notes: string }) {
  const { t } = useTranslation();
  return (
    <section className={classes.card}>
      <div className={classes.section}>
        <div className={classes.sectionHead}>
          <span className={classes.sectionIcon}>
            <IconNotes size={18} stroke={1.9} />
          </span>
          <h2 className={classes.sectionTitle}>{t("publicTask.notes")}</h2>
        </div>
        <p className={classes.notes}>{notes}</p>
      </div>
    </section>
  );
}

function NextBookingCard({ booking }: { booking: Booking }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const checkIn = parseLocal(`${booking.from.slice(0, 10)}T00:00:00`);
  const validDate = !isNaN(checkIn.getTime());
  const arrival = formatClock(booking.arrival_time);

  const guests = [
    booking.adults_count
      ? { icon: IconUser, label: t("publicTask.adults", { count: booking.adults_count }) }
      : null,
    booking.children_count
      ? { icon: IconMoodKid, label: t("publicTask.children", { count: booking.children_count }) }
      : null,
    booking.infants_count
      ? { icon: IconBabyCarriage, label: t("publicTask.infants", { count: booking.infants_count }) }
      : null,
  ].filter((g): g is NonNullable<typeof g> => g !== null);

  const requests = booking.special_requests?.trim();

  return (
    <section className={classes.card}>
      <div className={classes.section}>
        <div className={classes.sectionHead}>
          <span className={classes.sectionIcon}>
            <IconCalendarEvent size={18} stroke={1.9} />
          </span>
          <h2 className={classes.sectionTitle}>{t("publicTask.nextBooking")}</h2>
        </div>

        <div className={classes.arrival}>
          {validDate && (
            <div className={classes.dateTile} aria-hidden>
              <span className={classes.dateTileMonth}>
                {checkIn.toLocaleDateString(locale, { month: "short" }).replace(".", "")}
              </span>
              <span className={classes.dateTileDay}>{checkIn.getDate()}</span>
            </div>
          )}
          <div className={classes.arrivalText}>
            <span className={classes.arrivalMain}>
              {validDate
                ? checkIn.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" })
                : booking.from}
            </span>
            <span className={classes.arrivalSub}>
              <IconDoorEnter size={15} stroke={2} />
              {arrival
                ? t("publicTask.checkInAt", { time: arrival })
                : t("publicTask.checkIn")}
              {booking.guest_first_name ? ` · ${booking.guest_first_name}` : ""}
            </span>
          </div>
        </div>

        <div className={classes.subLabel}>{t("publicTask.guestsInfo")}</div>
        {guests.length > 0 ? (
          <div className={classes.chips}>
            {guests.map(({ icon: Icon, label }) => (
              <span key={label} className={classes.chip}>
                <Icon size={15} stroke={2} />
                {label}
              </span>
            ))}
          </div>
        ) : (
          <span className={classes.chipMuted}>{t("publicTask.unknownGuests")}</span>
        )}

        <div className={classes.subLabel}>{t("publicTask.specialRequests")}</div>
        <div className={classes.requests} data-empty={!requests || undefined}>
          <IconMessageCircle size={17} stroke={1.9} />
          <span>{requests || t("publicTask.noSpecialRequests")}</span>
        </div>
      </div>
    </section>
  );
}

export default function PublicTaskPage() {
  const { task, error, errorStatus } = useLoaderData<typeof loader>();
  const { t } = useTranslation();

  return (
    <div className={classes.page}>
      <header className={classes.topbar}>
        <div className={classes.topbarInner}>
          <img className={classes.logo} src="/logo.svg" alt="Kasify" />
          <LanguageToggle />
        </div>
      </header>

      <main className={classes.main}>
        {error || !task ? (
          <ErrorState status={errorStatus} />
        ) : (
          <>
            <TaskHero task={task} />
            {task.notes && <NotesCard notes={task.notes} />}
            {task.next_booking && <NextBookingCard booking={task.next_booking} />}
          </>
        )}
      </main>

      <footer className={classes.footer}>
        <img src="/logo-symbol.svg" alt="" />
        {t("publicTask.poweredBy")}
      </footer>
    </div>
  );
}
