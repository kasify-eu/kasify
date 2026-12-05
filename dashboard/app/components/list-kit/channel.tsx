import { IconBrandAirbnb, IconBrandBooking, IconHome } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import classes from "./index.module.css";

const CHANNEL_LABEL_KEYS: Record<string, string> = {
  airbnb: "timeline.channelAirbnb",
  booking: "timeline.channelBooking",
  direct: "timeline.channelDirect",
  vrbo: "timeline.channelVrbo",
  google: "timeline.channelGoogle",
  owner: "timeline.channelOwner",
};

const DOT_COLORS: Record<string, string> = {
  direct: "#0F172A",
  vrbo: "#0E7490",
  google: "#16A34A",
};

function brandOf(channel: string): string {
  const c = channel.toLowerCase();
  if (c.includes("airbnb")) return "airbnb";
  if (c.includes("booking")) return "booking";
  return c;
}

export function channelLabel(channel: string, t: (key: string) => string): string {
  const key = CHANNEL_LABEL_KEYS[brandOf(channel)];
  return key ? t(key) : channel;
}

/** Channel icon (brand colour) + translated name. */
export function ChannelMark({ channel }: { channel: string | null | undefined }) {
  const { t } = useTranslation();
  if (!channel) return null;
  const brand = brandOf(channel);
  const icon =
    brand === "airbnb" ? (
      <IconBrandAirbnb size={16} stroke={2} color="#FF385C" aria-hidden="true" />
    ) : brand === "booking" ? (
      <IconBrandBooking size={16} stroke={2} color="#003B95" aria-hidden="true" />
    ) : brand === "owner" ? (
      <IconHome size={15} stroke={2} color="#D97706" aria-hidden="true" />
    ) : (
      <span className={classes.dot} style={{ background: DOT_COLORS[brand] ?? "#94A3B8", borderRadius: 2 }} />
    );
  return (
    <span className={classes.channel}>
      {icon}
      {channelLabel(channel, t)}
    </span>
  );
}
