import { useTranslation } from "react-i18next";
import { StatusPill, listClasses } from "~/components/list-kit";
import { ChannelMark } from "~/components/list-kit/channel";
import type { Guest } from "~/types/bookings";
import { GuestAvatar, GuestsPager, StayHint, type PagerProps } from "./guest-parts";
import { guestName, hostAgain, nationalityOf, stayLabel, stayState } from "./guest-row";
import classes from "./guests.module.css";

interface GuestsTableProps {
  guests: Guest[];
  propertyName: (propertyId: string) => string;
  /** "Would host again" is owner-private: shown only for the viewer's own properties. */
  isOwnProperty: (propertyId: string) => boolean;
  today: string;
  selectedId: string | null;
  onGuestClick: (guest: Guest) => void;
  onBookingClick: (bookingId: string) => void;
  pager: PagerProps;
}

/** Desktop guests list: one row per guest and stay. The whole row opens the guest. */
export function GuestsTable({
  guests,
  propertyName,
  isOwnProperty,
  today,
  selectedId,
  onGuestClick,
  onBookingClick,
  pager,
}: GuestsTableProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("es") ? "es" : "en";
  // Managers never see the column: no row of theirs could have a value.
  const showHostAgain = guests.some((g) => isOwnProperty(g.property_id));

  return (
    <div className={listClasses.card}>
      <div className={listClasses.tableWrap}>
        <table className={`${listClasses.table} ${classes.table}`}>
          <thead>
            <tr>
              {/* Fixed layout: the small columns have set widths, guest and property share the rest. */}
              <th>{t("guests.col.guest")}</th>
              <th className={`${classes.colNationality} ${classes.nationalityCol}`}>{t("guests.col.nationality")}</th>
              <th>{t("guests.col.property")}</th>
              <th className={classes.colStay}>{t("guests.col.stay")}</th>
              {showHostAgain && <th className={classes.colHostAgain}>{t("guests.col.hostAgain")}</th>}
            </tr>
          </thead>
          <tbody>
            {guests.map((guest) => {
              const nationality = nationalityOf(guest, lang);
              const host = hostAgain(guest, t);
              const stay = stayLabel(guest, today, lang);
              const open = () => onGuestClick(guest);
              return (
                <tr
                  key={guest.id}
                  tabIndex={0}
                  data-selected={guest.id === selectedId || undefined}
                  onClick={open}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      open();
                    }
                  }}
                >
                  <td>
                    <span className={classes.guest}>
                      <GuestAvatar guest={guest} />
                      <span className={classes.guestText}>
                        <span className={classes.nameLine}>
                          <span className={`${listClasses.cellStrong} ${classes.name}`}>{guestName(guest) || "—"}</span>
                          {/* Shown only when the nationality column is hidden (narrow cards). */}
                          {nationality.flag && (
                            <span className={`${classes.flag} ${classes.nameFlag}`} title={nationality.name ?? undefined}>
                              {nationality.flag}
                            </span>
                          )}
                        </span>
                        {guest.email && <span className={classes.email}>{guest.email}</span>}
                      </span>
                    </span>
                  </td>
                  <td className={classes.nationalityCol}>
                    {nationality.name ? (
                      <span className={classes.nationality} title={nationality.name}>
                        {nationality.flag && <span className={classes.flag} aria-hidden="true">{nationality.flag}</span>}
                        <span className={classes.ellipsis}>{nationality.name}</span>
                      </span>
                    ) : (
                      <span className={classes.none}>—</span>
                    )}
                  </td>
                  <td>
                    <span className={`${classes.ellipsis} ${classes.property}`} title={propertyName(guest.property_id)}>
                      {propertyName(guest.property_id)}
                    </span>
                    <span className={classes.booking}>
                      <ChannelMark channel={guest.channel} />
                      <button
                        type="button"
                        className={classes.ref}
                        title={`${t("guests.openBooking")} · #${guest.channel_id || guest.booking_id.slice(0, 8)}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onBookingClick(guest.booking_id);
                        }}
                        onKeyDown={(e) => e.stopPropagation()}
                      >
                        #{guest.channel_id || guest.booking_id.slice(0, 8)}
                      </button>
                    </span>
                  </td>
                  <td>
                    {stay ? (
                      <>
                        <span className={classes.stay}>{stay}</span>
                        <StayHint state={stayState(guest, today)} />
                      </>
                    ) : (
                      <span className={classes.none}>—</span>
                    )}
                  </td>
                  {showHostAgain && (
                    <td>
                      {isOwnProperty(guest.property_id) ? (
                        <StatusPill tone={host.tone}>{host.label}</StatusPill>
                      ) : (
                        <span className={classes.none}>—</span>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <GuestsPager {...pager} />
    </div>
  );
}
