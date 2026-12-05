import { useTranslation } from "react-i18next";
import { IconTrash } from "@tabler/icons-react";
import { ConfirmModal } from "~/components/modal-kit";

interface DeleteAccessCodeModalProps {
  opened: boolean;
  onClose: () => void;
  onConfirm: () => void;
  loading?: boolean;
}

export function DeleteAccessCodeModal({
  opened,
  onClose,
  onConfirm,
  loading = false,
}: DeleteAccessCodeModalProps) {
  const { t } = useTranslation();

  return (
    <ConfirmModal
      opened={opened}
      onClose={onClose}
      onConfirm={onConfirm}
      loading={loading}
      icon={<IconTrash size={20} />}
      title={t("bookingDetails.deleteModal.title") as string}
      body={t("bookingDetails.deleteModal.confirm") as string}
      cancelLabel={t("bookingDetails.cancel") as string}
      confirmLabel={t("bookingDetails.delete") as string}
    />
  );
}
