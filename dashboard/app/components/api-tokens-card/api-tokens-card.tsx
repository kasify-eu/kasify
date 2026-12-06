import { useMemo, useState } from "react";
import { Tooltip } from "@mantine/core";
import { IconCode, IconKey, IconPlus, IconTrash } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import classes from "~/components/account-settings/account.module.css";
import { FormSection } from "~/components/form-kit";
import type { ApiToken } from "~/types/api-tokens";
import { CreateTokenModal } from "./create-token-modal";
import { RevokeTokenModal } from "./revoke-token-modal";

type ApiTokensCardProps = {
  tokens: ApiToken[];
  onChanged: () => void;
};

export function ApiTokensCard({ tokens, onChanged }: ApiTokensCardProps) {
  const { t, i18n } = useTranslation();
  const [createOpen, setCreateOpen] = useState(false);
  const [revoking, setRevoking] = useState<ApiToken | null>(null);

  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.language, {
        year: "numeric",
        month: "short",
        day: "numeric",
      }),
    [i18n.language],
  );

  return (
    <FormSection
      icon={IconCode}
      title={t("account.apiTokens.title")}
      description={t("account.apiTokens.description")}
      action={
        <button type="button" className={classes.btn} data-variant="primary" data-size="sm" onClick={() => setCreateOpen(true)}>
          <IconPlus size={16} stroke={2.25} />
          {t("account.apiTokens.newToken")}
        </button>
      }
    >
      {tokens.length === 0 ? (
        <div className={classes.empty}>
          <span className={classes.tokenIcon} aria-hidden="true">
            <IconKey size={18} stroke={1.75} />
          </span>
          <p className={classes.muted}>{t("account.apiTokens.empty")}</p>
        </div>
      ) : (
        <ul className={classes.tokens}>
          {tokens.map((token) => (
            <TokenRow
              key={token.id}
              token={token}
              dateFormatter={dateFormatter}
              onRevokeClick={() => setRevoking(token)}
            />
          ))}
        </ul>
      )}

      <CreateTokenModal
        opened={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => {
          setCreateOpen(false);
          onChanged();
        }}
      />

      <RevokeTokenModal
        token={revoking}
        onClose={() => setRevoking(null)}
        onRevoked={() => {
          setRevoking(null);
          onChanged();
        }}
      />
    </FormSection>
  );
}

function TokenRow({
  token,
  dateFormatter,
  onRevokeClick,
}: {
  token: ApiToken;
  dateFormatter: Intl.DateTimeFormat;
  onRevokeClick: () => void;
}) {
  const { t } = useTranslation();

  const lastUsed = token.last_used_at
    ? t("account.apiTokens.lastUsed", {
        date: dateFormatter.format(new Date(token.last_used_at)),
      })
    : t("account.apiTokens.neverUsed");

  const expires = token.expires_at
    ? t("account.apiTokens.expiresOn", {
        date: dateFormatter.format(new Date(token.expires_at)),
      })
    : t("account.apiTokens.neverExpires");

  return (
    <li className={classes.token}>
      <span className={classes.tokenIcon} aria-hidden="true">
        <IconKey size={18} stroke={1.75} />
      </span>
      <div className={classes.tokenText}>
        <p className={classes.tokenName}>{token.name}</p>
        <p className={classes.tokenMeta}>
          <span className={classes.prefix}>{token.token_prefix}…</span>
          <span>{lastUsed}</span>
          <span aria-hidden="true">·</span>
          <span>{expires}</span>
        </p>
      </div>
      <Tooltip label={t("account.apiTokens.revokeAction")} withArrow>
        <button
          type="button"
          className={classes.iconButton}
          aria-label={`${t("account.apiTokens.revokeAction")}: ${token.name}`}
          onClick={onRevokeClick}
        >
          <IconTrash size={18} stroke={1.75} />
        </button>
      </Tooltip>
    </li>
  );
}
