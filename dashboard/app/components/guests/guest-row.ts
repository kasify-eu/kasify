/**
 * What a row of the guests list shows, shared by the desktop table and the phone cards.
 */
import dayjs from "dayjs";
import "dayjs/locale/es";
import type { TFunction } from "i18next";
import type { StatusTone } from "~/components/list-kit";
import { countryFlag, tintFor } from "~/components/guest-details-drawer/guest-utils";
import { isCancelledStatus } from "~/lib/booking-tabs";
import type { Guest } from "~/types/bookings";

/** The avatar colour follows the guest id (the same tint letter as the drawer). */
export const avatarTint = (guest: Guest) => tintFor(guest.id);

export function guestInitials(guest: Guest): string {
  const first = guest.first_name?.trim()[0] ?? "";
  // "Ruiz Ortega" → R: the first surname.
  const last = guest.last_name?.trim()[0] ?? "";
  return (first + last).toUpperCase() || "—";
}

export function guestName(guest: Guest): string {
  return [guest.first_name, guest.last_name, guest.second_last_name].filter((p) => p?.trim()).join(" ");
}

export function nationalityOf(guest: Guest, lang: string): { flag: string | null; name: string | null } {
  const n = guest.nationality;
  return {
    flag: countryFlag(n?.alpha_2),
    name: (lang === "es" ? n?.name_es : n?.name) ?? n?.name ?? null,
  };
}

const short = (d: dayjs.Dayjs, lang: string) => d.locale(lang).format("D MMM").replace(".", "");

/** "5–8 dic", "28 nov – 3 dic", with the year when the stay isn't in this year. */
export function stayLabel(guest: Guest, today: string, lang: string): string | null {
  if (!guest.check_in || !guest.check_out) return null;
  const a = dayjs(guest.check_in);
  const z = dayjs(guest.check_out);
  const year = z.year() !== dayjs(today).year() ? ` ${z.year()}` : "";
  if (a.year() === z.year() && a.month() === z.month()) {
    return `${a.date()}–${short(z, lang)}${year}`;
  }
  const left = a.year() === z.year() ? short(a, lang) : `${short(a, lang)} ${a.year()}`;
  return `${left} – ${short(z, lang)}${year}`;
}

export type StayState = "current" | "upcoming" | "past" | "cancelled";

export function stayState(guest: Guest, today: string): StayState | null {
  if (guest.booking_status && isCancelledStatus(guest.booking_status)) return "cancelled";
  if (!guest.check_in || !guest.check_out) return null;
  if (today < guest.check_in) return "upcoming";
  if (today > guest.check_out) return "past";
  return "current";
}


export function hostAgain(guest: Guest, t: TFunction): { tone: StatusTone; label: string } {
  if (guest.would_host_again === true) return { tone: "success", label: `👍 ${t("guests.hostAgain.yes")}` };
  if (guest.would_host_again === false) return { tone: "danger", label: `👎 ${t("guests.hostAgain.no")}` };
  return { tone: "neutral", label: t("guests.hostAgain.unset") };
}
