import type React from "react";
import { useTranslation } from "react-i18next";
import { Grid } from "@mantine/core";
import { IconCopy } from "@tabler/icons-react";
import { TextLabel } from "~/components/text-label";
import textLabel from "~/components/text-label/index.module.css";
import { showErrorToast, showSuccessToast } from "~/lib/toast";
import { isOwnerStay } from "~/types/bookings";
import shared from "~/components/details-drawer/details-drawer.module.css";
import local from "./booking-details-panel.module.css";
import {
  SesBanner,
  SesClockIcon,
  SesShieldAlertIcon,
  SesShieldCheckIcon,
  type SesBannerVariant,
} from "./SesBanner";
import {
  communicationStatus,
  type SesCommunicationDto,
} from "~/types/ses-monitoring";

const classes = { ...shared, ...local };

interface BookingInfoSectionProps {
  bookedAt: string;
  channel: string | null;
  channelId: string | null;
  totalNights: number;
}

function formatSesDateTime(iso: string, lang: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const date = d.toLocaleDateString(lang, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const time = d.toLocaleTimeString(lang, {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${date} · ${time}`;
}

export function BookingInfoSection({
  bookedAt,
  channel,
  channelId,
  totalNights,
}: BookingInfoSectionProps) {
  const { t } = useTranslation();

  return (
    <div className={classes.section}>
      <Grid gutter={{ base: 14, sm: 20 }}>
        {bookedAt && (
          <Grid.Col span={6}>
            <TextLabel
              label={t("bookingDetails.bookedAt") as string}
              text={bookedAt}
            />
          </Grid.Col>
        )}
        {channelId && (
          <Grid.Col span={6}>
            <div className={textLabel.wrapper}>
              <div className={textLabel.label}>{t("bookingDetails.confirmationCode") as string}</div>
              <button
                type="button"
                className={classes.codeCopy}
                title={t("bookingModal.copyCode") as string}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(channelId);
                    showSuccessToast(t("bookingModal.codeCopied") as string);
                  } catch {
                    showErrorToast(t("bookingDetails.failedToCopy") as string);
                  }
                }}
              >
                <span>{channelId}</span>
                <IconCopy size={13} stroke={2} />
              </button>
            </div>
          </Grid.Col>
        )}
        {channel && (
          <Grid.Col span={6}>
            <TextLabel
              label={t("bookingDetails.channel") as string}
              text={
                isOwnerStay(channel)
                  ? (t("bookings.ownerStay") as string)
                  : channel
              }
            />
          </Grid.Col>
        )}
        <Grid.Col span={6}>
          <TextLabel
            label={t("bookingDetails.totalNights") as string}
            text={String(totalNights)}
          />
        </Grid.Col>
      </Grid>
    </div>
  );
}

/** SES Hospedajes RH (reserva de hospedaje) status banner; renders nothing when nothing was filed. */
export function RhSesBanner({
  sesCommunications,
}: {
  sesCommunications?: SesCommunicationDto[];
}) {
  const { t, i18n } = useTranslation();
  const comms = sesCommunications ?? [];
  const rhStatus = communicationStatus(comms, "rh");

  if (!rhStatus) return null;
  const alta = comms.find((c) => c.type === "rh" && c.operation === "alta");

  const variant: SesBannerVariant =
    rhStatus === "success"
      ? "ok"
      : rhStatus === "rejected" ||
          rhStatus === "error" ||
          rhStatus === "cancelled"
        ? "fail"
        : "pending";
  const icon =
    variant === "ok"
      ? SesShieldCheckIcon
      : variant === "fail"
        ? SesShieldAlertIcon
        : SesClockIcon;

  let meta: React.ReactNode;
  if (rhStatus === "success") {
    meta = (
      <>
        {alta?.submitted_at
          ? t("bookingDetails.ses.submittedOn", {
              date: formatSesDateTime(alta.submitted_at, i18n.language),
            })
          : ""}
        {alta?.lote && (
          <>
            {" "}
            · {t("bookingDetails.ses.ref")}{" "}
            <span className={classes.sesRef}>{alta.lote}</span>
          </>
        )}
      </>
    );
  } else if (rhStatus === "rejected" || rhStatus === "error") {
    meta =
      alta?.last_error ??
      alta?.estado_desc ??
      (t("bookingDetails.ses.genericError") as string);
  } else if (rhStatus === "cancelled") {
    meta = t("bookingDetails.rh.cancelledMeta") as string;
  } else if (rhStatus === "cancelling") {
    meta = t("bookingDetails.rh.cancellingMeta") as string;
  } else {
    meta = t("bookingDetails.ses.awaitingConfirmation") as string;
  }

  return (
    <SesBanner
      variant={variant}
      icon={icon}
      title={t(`bookingDetails.rh.status.${rhStatus}`) as string}
      meta={meta}
    />
  );
}
