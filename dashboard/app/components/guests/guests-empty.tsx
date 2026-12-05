import { IconArrowRight, IconId, IconPlus, IconSearch, IconUsers } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import classes from "./guests-empty.module.css";

/** Placeholder rows of the preview: widths of the name and detail bars, avatar tint. */
const PREVIEW_ROWS = [
  { name: 132, detail: 196, tint: "#E0E7FF" },
  { name: 108, detail: 164, tint: "#DCFCE7" },
  { name: 148, detail: 182, tint: "#FEF3C7" },
];

/** /guests with no guest yet: what will show up here, and where guests come from. */
export function GuestsEmpty() {
  const { t } = useTranslation();
  return (
    <section className={classes.empty} aria-labelledby="guests-empty-title">
      <div className={classes.previewWrap} aria-hidden="true">
        <div className={classes.preview}>
        {PREVIEW_ROWS.map((row, i) => (
          <div key={i} className={classes.previewRow}>
            <span className={classes.avatar} style={{ background: row.tint }} />
            <span className={classes.previewText}>
              <span className={classes.bar} style={{ width: row.name }} />
              <span className={`${classes.bar} ${classes.barSoft}`} style={{ width: row.detail }} />
            </span>
            <span className={classes.pill} />
          </div>
        ))}
        </div>
        <span className={classes.badge}>
          <IconUsers size={26} stroke={1.75} />
        </span>
      </div>

      <div className={classes.text}>
        <h2 id="guests-empty-title" className={classes.title}>
          {t("guests.empty.title")}
        </h2>
        <p className={classes.subtitle}>{t("guests.empty.subtitle")}</p>
      </div>

      <div className={classes.actions}>
        <Link to="/bookings/new" className={classes.primary}>
          <IconPlus size={18} stroke={2.25} />
          {t("guests.empty.createBooking")}
        </Link>
        <Link to="/bookings" className={classes.secondary}>
          {t("guests.empty.viewBookings")}
          <IconArrowRight size={16} stroke={2} />
        </Link>
      </div>

      <p className={classes.note}>
        <IconId size={18} stroke={1.75} />
        <span>
          {t("guests.empty.sesNote")}{" "}
          <Link to="/integrations/ses-hospedajes">{t("guests.empty.sesLink")}</Link>
        </span>
      </p>
    </section>
  );
}

/** Lighter state when the filters leave no guest. */
export function GuestsNoResults() {
  const { t } = useTranslation();
  return (
    <div className={classes.noResults} role="status">
      <span className={classes.noResultsIcon} aria-hidden="true">
        <IconSearch size={20} stroke={1.75} />
      </span>
      <p className={classes.noResultsTitle}>{t("guests.noResults.title")}</p>
      <p className={classes.noResultsText}>{t("guests.noResults.text")}</p>
    </div>
  );
}
