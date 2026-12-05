import { useState } from "react";
import { CopyButton, Modal, Select, TextInput } from "@mantine/core";
import {
  IconAlertTriangle,
  IconCheck,
  IconCircleCheck,
  IconCopy,
  IconKey,
} from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { ApiClient, ApiClientError, createApiConfig } from "~/lib/api-client";
import { KitButton, ModalHead, kitInputClassNames, kitModalProps, modalClasses as classes } from "~/components/modal-kit";
import type { CreateApiTokenResponse } from "~/types/api-tokens";

type CreateTokenModalProps = {
  opened: boolean;
  onClose: () => void;
  onCreated: () => void;
};

const NEVER_EXPIRES = "never";

export function CreateTokenModal({
  opened,
  onClose,
  onCreated,
}: CreateTokenModalProps) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [expiration, setExpiration] = useState<string>("365");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreateApiTokenResponse | null>(null);

  const reset = () => {
    setName("");
    setExpiration("365");
    setError(null);
    setLoading(false);
    setCreated(null);
  };

  const handleClose = () => {
    if (created) {
      onCreated();
    }
    reset();
    onClose();
  };

  const handleSubmit = async () => {
    setError(null);
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t("account.apiTokens.error.api_token.invalid_name"));
      return;
    }
    setLoading(true);
    try {
      const apiClient = ApiClient.createFromBrowser(createApiConfig());
      const response = await apiClient.createApiToken({
        name: trimmed,
        expires_in_days:
          expiration === NEVER_EXPIRES ? null : parseInt(expiration, 10),
      });
      setCreated(response.data);
    } catch (err) {
      const code = err instanceof ApiClientError ? err.code : null;
      const key = code ? `account.apiTokens.error.${code}` : null;
      const translated =
        key && t(key) !== key ? t(key) : t("account.apiTokens.createError");
      setError(translated);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal {...kitModalProps} opened={opened} onClose={handleClose} size="md">
      {created ? (
        <div className={`${classes.body} ${classes.result}`}>
          <span className={classes.resultIcon} data-tone="success" aria-hidden="true">
            <IconCircleCheck size={30} />
          </span>
          <h2 className={classes.resultTitle}>{t("account.apiTokens.createdTitle")}</h2>
          <p className={classes.caution} style={{ marginBottom: 16, textAlign: "left" }}>
            <IconAlertTriangle size={18} aria-hidden="true" />
            {t("account.apiTokens.copyWarning")}
          </p>
          <div className={`${classes.note} ${classes.code}`} style={{ letterSpacing: 0, fontSize: 13 }}>
            {created.token}
          </div>
          <div className={classes.actions}>
            <CopyButton value={created.token}>
              {({ copied, copy }) => (
                <KitButton onClick={copy}>
                  {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
                  {copied ? t("account.apiTokens.copied") : t("account.apiTokens.copyToken")}
                </KitButton>
              )}
            </CopyButton>
            <KitButton variant="secondary" onClick={handleClose}>
              {t("account.apiTokens.done")}
            </KitButton>
          </div>
        </div>
      ) : (
        <div className={classes.body}>
          <ModalHead title={t("account.apiTokens.createTitle")} icon={<IconKey size={20} />} onClose={handleClose} />
          <div className={classes.form}>
            <TextInput
              label={t("account.apiTokens.nameLabel")}
              placeholder={t("account.apiTokens.namePlaceholder")}
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
              data-autofocus
              classNames={kitInputClassNames}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  handleSubmit();
                }
              }}
            />
            <Select
              label={t("account.apiTokens.expirationLabel")}
              value={expiration}
              onChange={(value) => setExpiration(value ?? "365")}
              allowDeselect={false}
              classNames={kitInputClassNames}
              data={[
                { value: "30", label: t("account.apiTokens.expiration.30d") },
                { value: "90", label: t("account.apiTokens.expiration.90d") },
                { value: "180", label: t("account.apiTokens.expiration.180d") },
                { value: "365", label: t("account.apiTokens.expiration.365d") },
                { value: NEVER_EXPIRES, label: t("account.apiTokens.expiration.never") },
              ]}
            />
            {error && (
              <p className={classes.formError} role="alert">
                {error}
              </p>
            )}
          </div>
          <div className={classes.footer}>
            <KitButton variant="secondary" onClick={handleClose} disabled={loading}>
              {t("common.cancel")}
            </KitButton>
            <KitButton onClick={handleSubmit} loading={loading}>
              {t("account.apiTokens.create")}
            </KitButton>
          </div>
        </div>
      )}
    </Modal>
  );
}
