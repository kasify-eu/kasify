import { useTranslation } from "react-i18next";
import { Modal } from "@mantine/core";
import { IconCalendarX, IconX } from "@tabler/icons-react";
import { MainButton } from "~/components/main-button/main-button";
import shared from "~/components/details-drawer/details-drawer.module.css";
import local from "./booking-details-panel.module.css";

const classes = { ...shared, ...local };

interface CancelBookingModalProps {
  opened: boolean;
  onClose: () => void;
  onConfirm: () => void;
  loading?: boolean;
}

export function CancelBookingModal({
  opened,
  onClose,
  onConfirm,
  loading = false,
}: CancelBookingModalProps) {
  const { t } = useTranslation();

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      withCloseButton={false}
      centered
      size={400}
      padding={0}
      radius={20}
      styles={{ content: { borderRadius: 20, overflow: "hidden" } }}
    >
      <div className={`${classes.panel} ${classes.modalCard}`}>
        <button
          type="button"
          className="x"
          onClick={onClose}
          aria-label={t("bookingDetails.close") as string}
        >
          <IconX />
        </button>
        <div className={classes.modalIcon}><IconCalendarX /></div>
        <h3>{t("bookingDetails.cancelModal.title") as string}</h3>
        <p>{t("bookingDetails.cancelModal.confirm") as string}</p>
        <div className={classes.modalActions}>
          <MainButton variant="ghost" onClick={onClose} disabled={loading}>
            {t("bookingDetails.cancelModal.keep") as string}
          </MainButton>
          <MainButton variant="danger" onClick={onConfirm} loading={loading}>
            {t("bookingDetails.cancelBooking") as string}
          </MainButton>
        </div>
      </div>
    </Modal>
  );
}
