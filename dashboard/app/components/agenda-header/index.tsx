import { useTranslation } from "react-i18next";
import type { AgendaCounts } from "~/lib/agenda";
import { dayPart, formatTodayEyebrow } from "~/lib/agenda";
import classes from "./index.module.css";

interface AgendaHeaderProps {
  /** ISO instant from the loader, so server and client render the same date. */
  now: string;
  firstName?: string | null;
  counts: AgendaCounts;
}

export function AgendaHeader({ now, firstName, counts }: AgendaHeaderProps) {
  const { t, i18n } = useTranslation();
  const date = new Date(now);
  const name = firstName?.trim();
  const title = name
    ? t(`timeline.greeting.${dayPart(date)}`, { name })
    : t("timeline.title");

  return (
    <header className={classes.root}>
      <p className={classes.eyebrow}>{formatTodayEyebrow(date, i18n.language)}</p>
      <h1 className={classes.title}>{title}</h1>
      <div className={classes.chips}>
        {counts.checkinsTomorrow > 0 && (
          <span className={classes.chip} data-tone="accent">
            {t("timeline.chips.checkinsTomorrow", { count: counts.checkinsTomorrow })}
          </span>
        )}
        {counts.checkoutsThisWeek > 0 && (
          <span className={classes.chip} data-tone="neutral">
            {t("timeline.chips.checkoutsThisWeek", { count: counts.checkoutsThisWeek })}
          </span>
        )}
        {counts.cleaningsScheduled > 0 && (
          <span className={classes.chip} data-tone="neutral">
            {t("timeline.chips.cleaningsScheduled", { count: counts.cleaningsScheduled })}
          </span>
        )}
      </div>
    </header>
  );
}
