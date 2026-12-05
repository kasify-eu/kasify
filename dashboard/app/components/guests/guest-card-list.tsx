import { IconChevronRight } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { StatusPill } from "~/components/list-kit";
import { ChannelMark } from "~/components/list-kit/channel";
import type { Guest } from "~/types/bookings";
import { GuestAvatar, GuestsPager, StayHint, type PagerProps } from "./guest-parts";
import { guestName, hostAgain, nationalityOf, stayLabel, stayState } from "./guest-row";
import classes from "./guests.module.css";

interface GuestCardListProps {
  guests: Guest[];
  propertyName: (propertyId: string) => string;
  isOwnProperty: (propertyId: string) => boolean;
  today: string;
  selectedId: string | null;
  onGuestClick: (guest: Guest) => void;
  pager: PagerProps;
}

/** Phone guests list: one card per guest and stay; a tap opens the guest. */
export function GuestCardList({
  guests,
  propertyName,
  isOwnProperty,
  today,
  selectedId,
  onGuestClick,
  pager,
}: GuestCardListProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("es") ? "es" : "en";

  return (
    <div className={classes.cards}>
      {guests.map((guest) => {
        const nationality = nationalityOf(guest, lang);
        const host = hostAgain(guest, t);
        const stay = stayLabel(guest, today, lang);
        return (
          <button
            key={guest.id}
            type="button"
            className={classes.card}
            data-selected={guest.id === selectedId || undefined}
            onClick={() => onGuestClick(guest)}
          >
            <span className={classes.cardTop}>
              <GuestAvatar guest={guest} />
              <span className={classes.guestText}>
                <span className={classes.cardName}>
                  <span className={classes.ellipsis}>{guestName(guest) || "—"}</span>
                  {nationality.flag && (
                    <span className={classes.flag} title={nationality.name ?? undefined}>
                      {nationality.flag}
                    </span>
                  )}
                </span>
                <span className={classes.cardMeta}>
                  <ChannelMark channel={guest.channel} />
                  <span className={classes.ellipsis}>· {propertyName(guest.property_id)}</span>
                </span>
              </span>
              <IconChevronRight size={18} className={classes.chevron} aria-hidden="true" />
            </span>
            <span className={classes.cardBottom}>
              <span className={classes.cardStay}>
                {stay && <span className={classes.stay}>{stay}</span>}
                <StayHint state={stayState(guest, today)} inline />
              </span>
              {isOwnProperty(guest.property_id) && (
                <StatusPill tone={host.tone} size="sm">
                  {host.label}
                </StatusPill>
              )}
            </span>
          </button>
        );
      })}
      <div className={classes.cardsPager}>
        <GuestsPager {...pager} />
      </div>
    </div>
  );
}
