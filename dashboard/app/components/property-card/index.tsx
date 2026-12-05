/**
 * Alojamientos page: a property card, the dashed "add" card and the empty state.
 *
 * The whole card opens the property through a stretched link on its name, so the few
 * links inside it (add photo, complete address, SES) stay real, separate links.
 */
import {
  IconArrowRight,
  IconCheck,
  IconClock,
  IconHome,
  IconPlayerPause,
  IconPlus,
  IconTicket,
} from "@tabler/icons-react";
import dayjs from "dayjs";
import "dayjs/locale/es";
import type React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { PropertyStats } from "~/lib/property-stats";
import { isManagerOrAbove, PropertyAccessLevel, type Property } from "~/types/properties";
import classes from "./index.module.css";

interface PropertyCardProps {
  property: Property;
  color: string;
  /** Undefined when the bookings couldn't be loaded: the booking parts are left out. */
  stats: PropertyStats | null | undefined;
  statsLoaded: boolean;
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const hhmm = (value?: string | null) => (value ? value.slice(0, 5) : null);

function roleOf(property: Property): PropertyAccessLevel {
  return property.role ?? PropertyAccessLevel.Owner;
}

export function PropertyCard({ property, color, stats, statsLoaded }: PropertyCardProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("es") ? "es" : "en";
  const role = roleOf(property);
  const canManage = isManagerOrAbove(property.role);
  // Contractors have no booking access at all; staff see bookings without personal data.
  const seesBookings = role !== PropertyAccessLevel.Contractor && statsLoaded;
  const seesGuests = role !== PropertyAccessLevel.Staff;
  const href = `/properties/${property.id}`;
  const settingsHref = `${href}/settings`;

  const location = [property.city, property.country].filter(Boolean).join(", ") || property.address || "";
  const checkin = hhmm(property.checkin_time);
  const checkout = hhmm(property.checkout_time);
  const occupied = !!stats?.current;
  const occupancy = stats ? Math.round((stats.bookedNights / stats.days) * 100) : 0;

  const fmt = (date: string) => dayjs(date).locale(lang).format(lang === "es" ? "ddd D MMM" : "ddd, MMM D");
  const who = (guest: string | null) => (seesGuests && guest ? `${guest} · ` : "");

  return (
    <article className={classes.card} style={{ ["--property-color" as string]: color }}>
      <div className={classes.cover}>
        {property.cover_image_url ? (
          <img src={property.cover_image_url} alt="" className={classes.photo} loading="lazy" />
        ) : (
          <div className={classes.noPhoto}>
            <IconHome size={30} stroke={1.5} aria-hidden="true" />
            {canManage && (
              <Link to={settingsHref} className={classes.addPhoto}>
                <IconPlus size={14} stroke={2.25} />
                {t("properties.card.addPhoto")}
              </Link>
            )}
          </div>
        )}
        {seesBookings && (
          <span className={classes.statusPill} data-occupied={occupied || undefined}>
            <span className={classes.statusDot} aria-hidden="true" />
            {occupied ? t("properties.card.guestsNow") : t("properties.card.free")}
          </span>
        )}
        <span className={classes.rolePill}>{t(`properties.role.${role}`)}</span>
      </div>

      <div className={classes.body}>
        <div className={classes.heading}>
          <span className={classes.dot} aria-hidden="true" />
          <Link to={href} className={classes.name}>
            {property.name}
          </Link>
        </div>
        <p className={classes.location}>
          {location || (
            <>
              {t("properties.card.noAddress")}
              {canManage && (
                <>
                  {" · "}
                  <Link to={settingsHref} className={classes.inlineLink}>
                    {t("properties.card.complete")}
                  </Link>
                </>
              )}
            </>
          )}
        </p>

        {seesBookings && (
          <div className={classes.info}>
            {stats?.current ? (
              <>
                <span className={classes.infoLabel}>{t("properties.card.now")}</span>
                <span className={classes.infoMain}>
                  {seesGuests && stats.current.guest
                    ? `${stats.current.guest} · ${t("properties.card.leaves", { date: fmt(stats.current.to) })}`
                    : capitalize(t("properties.card.leaves", { date: fmt(stats.current.to) }))}
                </span>
                {stats.next && (
                  <span className={classes.infoSub}>
                    {t("properties.card.nextOn", { date: fmt(stats.next.from) })}
                  </span>
                )}
              </>
            ) : (
              <>
                <span className={classes.infoLabel}>{t("properties.card.nextBooking")}</span>
                <span className={classes.infoMain} data-muted={!stats?.next || undefined}>
                  {stats?.next
                    ? `${who(stats.next.guest)}${fmt(stats.next.from)}`
                    : t("properties.card.noneSoon", { count: 30 })}
                </span>
              </>
            )}
          </div>
        )}

        {seesBookings && (
          <div className={classes.occupancy}>
            <div className={classes.occupancyHead}>
              <span>{t("properties.card.occupancy", { count: 30 })}</span>
              <strong>{occupancy}%</strong>
            </div>
            <div
              className={classes.bar}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={occupancy}
              aria-label={t("properties.card.occupancy", { count: 30 })}
            >
              <span style={{ width: `${occupancy}%` }} />
            </div>
          </div>
        )}

        {(canManage || checkin || checkout) && (
          <div className={classes.pills}>
            {canManage && <SesPill property={property} />}
            {(checkin || checkout) && (
              <span className={classes.pill}>
                <IconClock size={13} stroke={2} />
                {[
                  checkin && t("properties.card.checkin", { time: checkin }),
                  checkout && t("properties.card.checkout", { time: checkout }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

function SesPill({ property }: { property: Property }) {
  const { t } = useTranslation();
  const status = property.ses_status ?? (property.ses_enabled ? "ok" : "not_configured");
  if (status === "ok") {
    return (
      <span className={classes.pill} data-tone="ok">
        <IconCheck size={13} stroke={2.4} />
        {t("properties.card.sesActive")}
      </span>
    );
  }
  if (status === "paused_config" || status === "paused_credentials") {
    const title =
      status === "paused_config"
        ? property.ses_config_error_message || t("properties.card.sesPausedConfig")
        : t("properties.card.sesPausedCredentials");
    return (
      <span className={classes.pill} data-tone="warn" title={title}>
        <IconPlayerPause size={13} stroke={2.2} />
        {t("properties.card.sesPaused")}
      </span>
    );
  }
  return (
    <Link to="/integrations" className={`${classes.pill} ${classes.pillLink}`} data-tone="warn">
      {t("properties.card.sesSetup")}
      <IconArrowRight size={13} stroke={2.4} />
    </Link>
  );
}

/** No property yet. */
export function PropertiesEmpty({ onJoin }: { onJoin: () => void }) {
  const { t } = useTranslation();
  return (
    <section className={classes.empty} aria-labelledby="properties-empty-title">
      <span className={classes.emptyIcon} aria-hidden="true">
        <IconHome size={28} stroke={1.75} />
      </span>
      <div className={classes.emptyText}>
        <h2 id="properties-empty-title" className={classes.emptyTitle}>
          {t("properties.empty.title")}
        </h2>
        <p className={classes.emptySubtitle}>{t("properties.empty.subtitle")}</p>
      </div>
      <div className={classes.emptyActions}>
        <Link to="/properties/new" className={classes.emptyPrimary}>
          <IconPlus size={18} stroke={2.25} />
          {t("properties.add")}
        </Link>
        <button type="button" className={classes.emptySecondary} onClick={onJoin}>
          <IconTicket size={18} stroke={2} />
          {t("properties.join")}
        </button>
      </div>
    </section>
  );
}

export function PropertyGrid({ children }: { children: React.ReactNode }) {
  return <div className={classes.grid}>{children}</div>;
}
