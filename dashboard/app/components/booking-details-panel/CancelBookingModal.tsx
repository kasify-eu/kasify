import { useTranslation } from "react-i18next";
import { IconCalendarX } from "@tabler/icons-react";
import { ConfirmModal } from "~/components/modal-kit";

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
    <ConfirmModal
      opened={opened}
      onClose={onClose}
      onConfirm={onConfirm}
      loading={loading}
      icon={<IconCalendarX size={20} />}
      title={t("bookingDetails.cancelModal.title") as string}
      body={t("bookingDetails.cancelModal.confirm") as string}
      cancelLabel={t("bookingDetails.cancelModal.keep") as string}
      confirmLabel={t("bookingDetails.cancelBooking") as string}
    />
  );
}
