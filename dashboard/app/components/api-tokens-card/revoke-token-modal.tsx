import { useState } from "react";
import { IconTrash } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { ApiClient, ApiClientError, createApiConfig } from "~/lib/api-client";
import { showErrorToast, showSuccessToast } from "~/lib/toast";
import { ConfirmModal, modalClasses } from "~/components/modal-kit";
import type { ApiToken } from "~/types/api-tokens";

type RevokeTokenModalProps = {
  token: ApiToken | null;
  onClose: () => void;
  onRevoked: () => void;
};

export function RevokeTokenModal({
  token,
  onClose,
  onRevoked,
}: RevokeTokenModalProps) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const apiClient = ApiClient.createFromBrowser(createApiConfig());
      await apiClient.revokeApiToken(token.id);
      showSuccessToast(
        t("account.apiTokens.revokeSuccess", { name: token.name }),
        "🗝️",
      );
      onRevoked();
    } catch (err) {
      const code = err instanceof ApiClientError ? err.code : null;
      const key = code ? `account.apiTokens.error.${code}` : null;
      const translated =
        key && t(key) !== key ? t(key) : t("account.apiTokens.revokeError");
      setError(translated);
      showErrorToast(translated);
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    if (loading) return;
    setError(null);
    onClose();
  };

  return (
    <ConfirmModal
      opened={token !== null}
      onClose={handleClose}
      onConfirm={handleConfirm}
      loading={loading}
      error={error}
      icon={<IconTrash size={20} />}
      title={t("account.apiTokens.revokeTitle")}
      body={
        token
          ? t("account.apiTokens.revokeConfirm", { name: token.name, prefix: token.token_prefix })
          : null
      }
      cancelLabel={t("common.cancel")}
      confirmLabel={t("account.apiTokens.revokeAction")}
    >
      <p className={modalClasses.hint} style={{ margin: 0 }}>
        {t("account.apiTokens.revokeWarning")}
      </p>
    </ConfirmModal>
  );
}
