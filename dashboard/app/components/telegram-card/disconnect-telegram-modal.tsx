import { useState } from "react";
import { IconPlugConnectedX } from "@tabler/icons-react";
import { ConfirmModal } from "~/components/modal-kit";
import { useTranslation } from "react-i18next";
import {
  ApiClient,
  ApiClientError,
  createApiConfig,
} from "~/lib/api-client";
import { showErrorToast, showSuccessToast } from "~/lib/toast";

type DisconnectTelegramModalProps = {
  opened: boolean;
  onClose: () => void;
  onDisconnected: () => void;
};

export function DisconnectTelegramModal({
  opened,
  onClose,
  onDisconnected,
}: DisconnectTelegramModalProps) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);

  const handleConfirm = async () => {
    setLoading(true);
    try {
      const apiClient = ApiClient.createFromBrowser(createApiConfig());
      await apiClient.unlinkTelegram();
      showSuccessToast(t("telegram.disconnectedToast"));
      onDisconnected();
    } catch (err) {
      const code = err instanceof ApiClientError ? err.code : null;
      const key = code ? `telegram.error.${code}` : null;
      const translated =
        key && t(key) !== key ? t(key) : t("telegram.disconnectError");
      showErrorToast(translated);
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    if (loading) return;
    onClose();
  };

  return (
    <ConfirmModal
      opened={opened}
      onClose={handleClose}
      onConfirm={handleConfirm}
      loading={loading}
      icon={<IconPlugConnectedX size={20} />}
      title={t("telegram.disconnectTitle")}
      body={t("telegram.disconnectBody")}
      cancelLabel={t("common.cancel")}
      confirmLabel={t("telegram.disconnectConfirm")}
    />
  );
}
