import { useEffect, useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import {
  IconBrandAirbnb,
  IconBrandBooking,
  IconClock,
  IconCircleCheck,
  IconCopy,
  IconLink,
  IconHome,
  IconUsers,
  IconWorld,
  IconX,
} from "@tabler/icons-react";
import { getPublicAppUrl } from "~/lib/public-url";
import { showErrorToast, showSuccessToast } from "~/lib/toast";
import { isOwnerStay, type Booking } from "~/types/bookings";
import classes from "./booking-modal.module.css";
import { useUnsavedEdit } from "./unsaved-edits";

interface ChannelVisual {
  icon: ReactElement;
  name: string;
}

function getChannelVisual(
  channel: string | null,
  ownerStayLabel: string,
): ChannelVisual {
  const ch = (channel || "").toLowerCase();
  if (ch.includes("airbnb")) {
    return {
      icon: (
        <IconBrandAirbnb size={14} color="var(--brand-airbnb)" stroke={2} />
      ),
      name: "Airbnb",
    };
  }
  if (ch.includes("booking")) {
    return {
      icon: (
        <IconBrandBooking size={14} color="var(--brand-booking)" stroke={2} />
      ),
      name: "Booking.com",
    };
  }
  if (ch === "owner") {
    return { icon: <IconHome size={14} stroke={2} />, name: ownerStayLabel };
  }
  return {
    icon: <IconWorld size={14} stroke={2} />,
    name: channel || "Direct",
  };
}

/** "YYYY-MM-DD" (or an ISO timestamp) read as a local calendar day. */
function parseDay(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function formatDay(
  value: string,
  lang: string,
): { weekday: string; day: string; short: string } {
  const d = parseDay(value);
  if (!d) return { weekday: "", day: value, short: value };
  const weekday = d.toLocaleDateString(lang, { weekday: "long" });
  const short = d.toLocaleDateString(lang, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  const day = d.toLocaleDateString(lang, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return {
    weekday: weekday.charAt(0).toUpperCase() + weekday.slice(1),
    day,
    short,
  };
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "—";
}

function normaliseTime(value: string | null): string {
  if (!value) return "";
  const [h = "", m = ""] = value.split(":");
  if (!h || !m) return "";
  return `${h.padStart(2, "0")}:${m.padStart(2, "0")}`;
}

interface TimeBoxProps {
  label: string;
  date: string;
  /** Current (possibly unsaved) value, "HH:MM" or "". */
  value: string;
  /** Saved value, "HH:MM" or "". */
  saved: string;
  canEdit: boolean;
  align?: "start" | "end";
  onChange: (value: string) => void;
}

function TimeBox({
  label,
  date,
  value,
  saved,
  canEdit,
  align = "start",
  onChange,
}: TimeBoxProps) {
  const { t, i18n } = useTranslation();
  const { weekday, day, short } = formatDay(date, i18n.language);

  return (
    <div className={classes.timeBox} data-align={align}>
      <div className={classes.timeDate}>
        <span className={classes.eyebrow}>{label}</span>
        <span className={classes.timeDay}>{weekday}</span>
        <span className={classes.timeDaySub}>{day}</span>
        <span className={classes.timeShort}>{short}</span>
      </div>
      {canEdit ? (
        <label className={classes.timeField}>
          <IconClock size={18} stroke={2} />
          <input
            type="time"
            value={value}
            aria-label={`${label} · ${t("bookingDetails.editTime") as string}`}
            data-changed={value !== saved || undefined}
            onChange={(e) => onChange(e.currentTarget.value)}
          />
        </label>
      ) : (
        saved && (
          <span className={classes.timeField} data-readonly>
            <IconClock size={18} stroke={2} />
            <span>{saved}</span>
          </span>
        )
      )}
    </div>
  );
}

interface BookingModalHeaderProps {
  booking: Booking;
  guestFullName: string;
  totalNights: number;
  totalGuests: number;
  canEditTimes: boolean;
  onSaveTimes: (
    checkinTime: string | null,
    checkoutTime: string | null,
  ) => Promise<void> | void;
  onClose: () => void;
}

export function BookingModalHeader({
  booking,
  guestFullName,
  totalNights,
  totalGuests,
  canEditTimes,
  onSaveTimes,
  onClose,
}: BookingModalHeaderProps) {
  const { t } = useTranslation();
  const savedIn = normaliseTime(booking.checkin_time);
  const savedOut = normaliseTime(booking.checkout_time);
  const [arrival, setArrival] = useState(savedIn);
  const [departure, setDeparture] = useState(savedOut);
  useEffect(() => setArrival(savedIn), [savedIn]);
  useEffect(() => setDeparture(savedOut), [savedOut]);
  const [savingTimes, setSavingTimes] = useState(false);
  const timesDirty = arrival !== savedIn || departure !== savedOut;
  // A saved time can't be cleared (the API ignores nulls).
  const timesValid = (!savedIn || !!arrival) && (!savedOut || !!departure);

  // Times are saved with the modal's single save bar, like every other field.
  useUnsavedEdit("times", {
    label: t("bookingModal.stayTimes") as string,
    dirty: canEditTimes && timesDirty,
    canSave: timesValid && !savingTimes,
    saving: savingTimes,
    save: async () => {
      setSavingTimes(true);
      try {
        await onSaveTimes(arrival || null, departure || null);
      } finally {
        setSavingTimes(false);
      }
    },
    discard: () => {
      setArrival(savedIn);
      setDeparture(savedOut);
    },
  });
  const channel = getChannelVisual(
    booking.channel,
    t("bookings.ownerStay") as string,
  );
  // Owner stays have no guest check-in, so there's no link to share.
  const checkinLink =
    !isOwnerStay(booking.channel) && booking.checkin_code
      ? `${getPublicAppUrl()}/checkin/${booking.checkin_code}`
      : null;

  const copyCheckinLink = async () => {
    if (!checkinLink) return;
    try {
      await navigator.clipboard.writeText(checkinLink);
      showSuccessToast(t("bookingDetails.toast.linkCopied") as string);
    } catch {
      showErrorToast(t("bookingDetails.failedToCopy") as string);
    }
  };

  return (
    <header className={classes.header}>
      <div className={classes.headTop}>
        <div className={classes.avatar}>{initials(guestFullName)}</div>
        <div className={classes.identity}>
          <h2 className={classes.name} title={guestFullName}>
            {guestFullName}
          </h2>
          <div className={classes.meta}>
            {booking.property?.name && (
              <span className={classes.property}>{booking.property.name}</span>
            )}
            {/* Staff don't get the channel from the API: show nothing rather than a guess. */}
            {booking.channel != null && (
              <span className={classes.channelPill}>
                {channel.icon}
                {channel.name}
              </span>
            )}
            {checkinLink && booking.checkin_completed_at && (
              <span className={classes.checkinDonePill}>
                <IconCircleCheck size={14} stroke={2} />
                {t("bookingDetails.checkinCompleted") as string}
              </span>
            )}
            {checkinLink && !booking.checkin_completed_at && (
              <button
                type="button"
                className={classes.codePill}
                onClick={copyCheckinLink}
                title={t("bookingModal.copyCheckinLink") as string}
              >
                <IconLink size={13} stroke={2} />
                <span className={classes.codeLabel}>
                  {t("bookingModal.checkinLink") as string}
                </span>
                <IconCopy size={13} stroke={2} />
              </button>
            )}
          </div>
        </div>
        <button
          type="button"
          className={classes.closeBtn}
          onClick={onClose}
          aria-label={t("bookingDetails.close") as string}
        >
          <IconX size={18} stroke={2.2} />
        </button>
      </div>

      <div className={classes.ticket}>
        <TimeBox
          label={t("bookingDetails.checkIn") as string}
          date={booking.from}
          value={arrival}
          saved={savedIn}
          canEdit={canEditTimes}
          onChange={setArrival}
        />
        <div className={classes.ticketMid}>
          <span className={classes.nightsPill}>
            {totalNights} {t("bookingDetails.nights") as string}
          </span>
          {totalGuests > 0 && (
            <span className={classes.peopleLine}>
              <IconUsers size={14} stroke={2} />
              {t("bookingModal.guestsCount", { count: totalGuests }) as string}
            </span>
          )}
        </div>
        <TimeBox
          label={t("bookingDetails.checkOut") as string}
          date={booking.to}
          value={departure}
          saved={savedOut}
          canEdit={canEditTimes}
          align="end"
          onChange={setDeparture}
        />
      </div>
    </header>
  );
}
