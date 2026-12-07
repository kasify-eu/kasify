import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import {
  IconAlertCircle,
  IconArrowLeft,
  IconBulb,
  IconExternalLink,
  IconEye,
  IconEyeOff,
  IconKey,
  IconLock,
  IconShieldCheck,
} from "@tabler/icons-react";
import { ApiClient, ApiClientError, createApiConfig } from "~/lib/api-client";
import { ListPage } from "~/components/list-kit";
import classes from "./nuki-connect.module.css";

export function meta() {
  return [{ title: "Kasify | Nuki" }];
}

const NUKI_WEB_URL = "https://web.nuki.io";
const SCOPES = ["smartlock", "smartlock.action", "smartlock.auth"] as const;

function Step({ n, title, children }: { n: number; title: string; children?: React.ReactNode }) {
  return (
    <li className={classes.step}>
      <span className={classes.stepNumber} aria-hidden="true">
        {n}
      </span>
      <div className={classes.stepBody}>
        <h3 className={classes.stepTitle}>{title}</h3>
        {children}
      </div>
    </li>
  );
}

export default function NukiIntegration() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [token, setToken] = useState("");
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const value = token.trim();
    if (!value) {
      setError(t("nukiConnect.tokenRequired"));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const apiClient = ApiClient.createFromBrowser(createApiConfig());
      const response = await apiClient.createNukiIntegration(value);
      navigate(`/integrations/nuki/${response.data.id}`);
    } catch (err) {
      const code = err instanceof ApiClientError ? err.code : null;
      const key = code ? `nukiConnect.error.${code}` : null;
      setError(key && t(key) !== key ? t(key) : t("nukiConnect.connectError"));
      setLoading(false);
    }
  };

  return (
    <ListPage>
      <Link to="/integrations" className={classes.back}>
        <IconArrowLeft size={16} stroke={2} />
        {t("nukiConnect.back")}
      </Link>

      <header className={classes.header}>
        <span className={classes.logo}>
          <img src="/imgs/brands/nuki.svg" alt="" />
        </span>
        <div className={classes.headerText}>
          <p className={classes.eyebrow}>{t("nukiConnect.eyebrow")}</p>
          <h1 className={classes.title}>{t("nukiConnect.title")}</h1>
          <p className={classes.summary}>{t("nukiConnect.summary")}</p>
        </div>
      </header>

      <div className={classes.layout}>
        <section className={classes.card} aria-labelledby="nuki-guide">
          <div className={classes.cardHead}>
            <h2 id="nuki-guide" className={classes.cardTitle}>
              {t("nukiConnect.guide.title")}
            </h2>
            <span className={classes.cardMeta}>{t("nukiConnect.guide.time")}</span>
          </div>

          <ol className={classes.steps}>
            <Step n={1} title={t("nukiConnect.guide.step1.title")}>
              <p className={classes.stepText}>{t("nukiConnect.guide.step1.text")}</p>
              <a href={NUKI_WEB_URL} target="_blank" rel="noreferrer" className={classes.external}>
                web.nuki.io
                <IconExternalLink size={14} stroke={2} />
              </a>
            </Step>
            <Step n={2} title={t("nukiConnect.guide.step2.title")}>
              <p className={classes.stepText}>{t("nukiConnect.guide.step2.text")}</p>
              <figure className={classes.shot}>
                <img src="/imgs/nuki_1.jpg" alt={t("nukiConnect.guide.step2.alt")} loading="lazy" />
              </figure>
            </Step>
            <Step n={3} title={t("nukiConnect.guide.step3.title")}>
              <p className={classes.stepText}>{t("nukiConnect.guide.step3.text")}</p>
              <figure className={classes.shot}>
                <img src="/imgs/nuki_2.jpg" alt={t("nukiConnect.guide.step3.alt")} loading="lazy" />
              </figure>
            </Step>
            <Step n={4} title={t("nukiConnect.guide.step4.title")}>
              <p className={classes.stepText}>{t("nukiConnect.guide.step4.text")}</p>
              <ul className={classes.scopes}>
                {SCOPES.map((scope) => (
                  <li key={scope} className={classes.scope}>
                    <code>{scope}</code>
                    <span>{t(`nukiConnect.scope.${scope}`)}</span>
                  </li>
                ))}
              </ul>
            </Step>
            <Step n={5} title={t("nukiConnect.guide.step5.title")}>
              <p className={classes.stepText}>{t("nukiConnect.guide.step5.text")}</p>
            </Step>
          </ol>
        </section>

        <aside className={classes.side}>
          <form className={classes.card} onSubmit={handleSubmit} noValidate>
            <div className={classes.formIcon} aria-hidden="true">
              <IconKey size={22} stroke={1.75} />
            </div>
            <h2 className={classes.cardTitle}>{t("nukiConnect.form.title")}</h2>
            <p className={classes.formText}>{t("nukiConnect.form.text")}</p>

            <label className={classes.label} htmlFor="nuki-token">
              {t("nukiConnect.form.label")}
            </label>
            <div className={classes.inputWrap} data-error={error ? "" : undefined}>
              <input
                id="nuki-token"
                className={classes.input}
                type={visible ? "text" : "password"}
                autoComplete="off"
                spellCheck={false}
                placeholder={t("nukiConnect.form.placeholder")}
                value={token}
                onChange={(e) => {
                  setToken(e.currentTarget.value);
                  if (error) setError(null);
                }}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "nuki-token-error" : undefined}
              />
              <button
                type="button"
                className={classes.reveal}
                onClick={() => setVisible((v) => !v)}
                aria-label={visible ? t("nukiConnect.form.hide") : t("nukiConnect.form.show")}
              >
                {visible ? <IconEyeOff size={18} stroke={1.75} /> : <IconEye size={18} stroke={1.75} />}
              </button>
            </div>
            {error && (
              <p id="nuki-token-error" className={classes.error} role="alert">
                <IconAlertCircle size={16} stroke={2} />
                {error}
              </p>
            )}

            <button type="submit" className={classes.submit} disabled={loading || !token.trim()}>
              {loading ? t("nukiConnect.form.connecting") : t("nukiConnect.form.connect")}
            </button>
            <Link to="/integrations" className={classes.cancel}>
              {t("nukiConnect.form.cancel")}
            </Link>
          </form>

          <ul className={classes.notes}>
            <li className={classes.note}>
              <IconShieldCheck size={18} stroke={1.75} />
              <div>
                <strong>{t("nukiConnect.notes.use.title")}</strong>
                <span>{t("nukiConnect.notes.use.text")}</span>
              </div>
            </li>
            <li className={classes.note}>
              <IconLock size={18} stroke={1.75} />
              <div>
                <strong>{t("nukiConnect.notes.secret.title")}</strong>
                <span>{t("nukiConnect.notes.secret.text")}</span>
              </div>
            </li>
            <li className={classes.note} data-tone="warning">
              <IconBulb size={18} stroke={1.75} />
              <div>
                <strong>{t("nukiConnect.notes.password.title")}</strong>
                <span>{t("nukiConnect.notes.password.text")}</span>
              </div>
            </li>
          </ul>
        </aside>
      </div>
    </ListPage>
  );
}
