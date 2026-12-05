import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import type { Guest } from "~/types/bookings";
import { avatarTint, guestInitials, type StayState } from "./guest-row";
import classes from "./guests.module.css";

export function GuestAvatar({ guest, size }: { guest: Guest; size?: "sm" }) {
  return (
    <span className={classes.avatar} data-tint={avatarTint(guest)} data-size={size} aria-hidden="true">
      {guestInitials(guest)}
    </span>
  );
}

/** "En curso", "Próxima", "Pasada" or "Cancelada" under the stay dates. */
export function StayHint({ state, inline }: { state: StayState | null; inline?: boolean }) {
  const { t } = useTranslation();
  if (!state) return null;
  return (
    <span className={classes.stayHint} data-state={state} data-inline={inline || undefined}>
      {t(`guests.stayState.${state}`)}
    </span>
  );
}

export interface PagerProps {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}

/** "1–15 de 24" with previous / next buttons; nothing when everything fits one page. */
export function GuestsPager({ page, pageSize, total, onPage }: PagerProps) {
  const { t } = useTranslation();
  const pages = Math.ceil(total / pageSize);
  if (total === 0) return null;
  const from = page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  return (
    <div className={classes.pager}>
      <span className={classes.pagerLabel}>{t("guests.pager", { from, to, total })}</span>
      {pages > 1 && (
        <>
          <button
            type="button"
            className={classes.pagerButton}
            aria-label={t("guests.pagerPrev")}
            disabled={page <= 0}
            onClick={() => onPage(page - 1)}
          >
            <IconChevronLeft size={16} stroke={2} />
          </button>
          <button
            type="button"
            className={classes.pagerButton}
            aria-label={t("guests.pagerNext")}
            disabled={page >= pages - 1}
            onClick={() => onPage(page + 1)}
          >
            <IconChevronRight size={16} stroke={2} />
          </button>
        </>
      )}
    </div>
  );
}
