import { Container } from "@mantine/core";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconArrowLeft,
  IconBook,
  IconExternalLink,
  IconEye,
  IconEyeOff,
  IconServer,
  IconShieldCheck,
  IconTrash,
  IconUserShield,
} from "@tabler/icons-react";
import { ApiClient, ApiClientError, createApiConfig } from "~/lib/api-client";
import { ListPage } from "~/components/list-kit";
import { connectClasses as classes, Field, Step } from "./connect-kit";

export function meta() {
  return [{ title: "Kasify | UniFi Access" }];
}

type UnifiIntegrationResponse = { id: string };

export default function UnifiIntegration() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const docsUrl = `https://docs.kasify.eu/${i18n.language === "es" ? "es" : "en"}/setup/smart-locks#unifi-access`;
  const [consoleUrl, setConsoleUrl] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const url = consoleUrl.trim();
  const user = username.trim();
  // Soft checks for the usual mix-ups; they don't block the submit.
  const urlWarning = !url
    ? null
    : /unifi\.ui\.com/i.test(url)
      ? t("unifiConnect.form.url.cloudWarning")
      : !/^https?:\/\//i.test(url)
        ? t("unifiConnect.form.url.schemeWarning")
        : null;
  const userWarning = user.includes("@") ? t("unifiConnect.form.user.warning") : null;
  const complete = Boolean(url && user && password);

  const edit = (setter: (v: string) => void) => (value: string) => {
    setter(value);
    if (error) setError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!complete) {
      setError(t("unifiConnect.form.required"));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const apiClient = ApiClient.createFromBrowser(createApiConfig());
      const response = await apiClient.post<UnifiIntegrationResponse>("/integrations/unifi", {
        unifi_username: user,
        unifi_password: password,
        unifi_console_url: url.replace(/\/+$/, ""),
      });
      navigate(`/integrations/unifi/${response.data.id}`);
    } catch (err) {
      const code = err instanceof ApiClientError ? err.code : null;
      const key = code ? `unifiConnect.error.${code}` : null;
      setError(key && t(key) !== key ? t(key) : t("unifiConnect.connectError"));
      setLoading(false);
    }
  };

  return (
    <Container fluid={true}>
    <ListPage>
      <Link to="/integrations" className={classes.back}>
        <IconArrowLeft size={16} stroke={2} />
        {t("unifiConnect.back")}
      </Link>

      <header className={classes.header}>
        <span className={classes.logo}>
          <span className={classes.logoMark} data-brand="unifi" aria-hidden="true">
            UniFi
          </span>
        </span>
        <div className={classes.headerText}>
          <p className={classes.eyebrow}>{t("unifiConnect.eyebrow")}</p>
          <h1 className={classes.title}>{t("unifiConnect.title")}</h1>
          <p className={classes.summary}>{t("unifiConnect.summary")}</p>
        </div>
      </header>

      <div className={classes.layout}>
        <div className={classes.guide}>
          <section className={classes.card} aria-labelledby="unifi-guide">
            <div className={classes.cardHead}>
              <h2 id="unifi-guide" className={classes.cardTitle}>
                {t("unifiConnect.guide.title")}
              </h2>
              <span className={classes.cardMeta}>{t("unifiConnect.guide.time")}</span>
            </div>

            <ol className={classes.steps}>
              <Step n={1} title={t("unifiConnect.guide.step1.title")}>
                <p className={classes.stepText}>{t("unifiConnect.guide.step1.text")}</p>
              </Step>
              <Step n={2} title={t("unifiConnect.guide.step2.title")}>
                <p className={classes.stepText}>{t("unifiConnect.guide.step2.text")}</p>
                <ul className={classes.mapping}>
                  {(["role", "local", "access"] as const).map((k) => (
                    <li key={k} className={classes.mapRow}>
                      <div className={classes.mapField}>
                        <strong>{t(`unifiConnect.guide.setting.${k}.label`)}</strong>
                        <span>{t(`unifiConnect.guide.setting.${k}.text`)}</span>
                      </div>
                      <code className={classes.mapExample}>{t(`unifiConnect.guide.setting.${k}.value`)}</code>
                    </li>
                  ))}
                </ul>
              </Step>
              <Step n={3} title={t("unifiConnect.guide.step3.title")}>
                <p className={classes.stepText}>{t("unifiConnect.guide.step3.text")}</p>
              </Step>
            </ol>
          </section>

          <p className={classes.callout} data-tone="warning">
            <IconAlertTriangle size={16} stroke={2} />
            <span>{t("unifiConnect.sso")}</span>
          </p>

          <a href={docsUrl} target="_blank" rel="noreferrer" className={classes.guideLink}>
            <IconBook size={18} stroke={1.75} />
            <span>
              <strong>{t("unifiConnect.docs.title")}</strong>
              {t("unifiConnect.docs.text")}
            </span>
            <IconExternalLink size={16} stroke={2} />
          </a>
        </div>

        <aside className={classes.side}>
          <form className={classes.card} onSubmit={handleSubmit} noValidate>
            <div className={classes.formIcon} aria-hidden="true">
              <IconServer size={22} stroke={1.75} />
            </div>
            <h2 className={classes.cardTitle}>{t("unifiConnect.form.title")}</h2>
            <p className={classes.formText}>{t("unifiConnect.form.text")}</p>

            <div className={classes.fields}>
              <Field id="unifi-url" label={t("unifiConnect.form.url.label")} hint={t("unifiConnect.form.url.hint")} warning={urlWarning}>
                <div className={classes.inputWrap}>
                  <input
                    id="unifi-url"
                    className={classes.input}
                    type="url"
                    inputMode="url"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={t("unifiConnect.form.url.placeholder")}
                    value={consoleUrl}
                    onChange={(e) => edit(setConsoleUrl)(e.currentTarget.value)}
                  />
                </div>
              </Field>
              <Field id="unifi-user" label={t("unifiConnect.form.user.label")} hint={t("unifiConnect.form.user.hint")} warning={userWarning}>
                <div className={classes.inputWrap}>
                  <input
                    id="unifi-user"
                    className={classes.input}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="kasify"
                    value={username}
                    onChange={(e) => edit(setUsername)(e.currentTarget.value)}
                  />
                </div>
              </Field>
              <Field id="unifi-password" label={t("unifiConnect.form.password.label")}>
                <div className={classes.inputWrap}>
                  <input
                    id="unifi-password"
                    className={classes.input}
                    type={visible ? "text" : "password"}
                    autoComplete="new-password"
                    spellCheck={false}
                    placeholder={t("unifiConnect.form.password.placeholder")}
                    value={password}
                    onChange={(e) => edit(setPassword)(e.currentTarget.value)}
                  />
                  <button
                    type="button"
                    className={classes.reveal}
                    onClick={() => setVisible((v) => !v)}
                    aria-label={visible ? t("unifiConnect.form.password.hide") : t("unifiConnect.form.password.show")}
                  >
                    {visible ? <IconEyeOff size={18} stroke={1.75} /> : <IconEye size={18} stroke={1.75} />}
                  </button>
                </div>
              </Field>
            </div>

            {error && (
              <p className={classes.error} role="alert">
                <IconAlertCircle size={16} stroke={2} />
                {error}
              </p>
            )}

            <button type="submit" className={classes.submit} disabled={loading || !complete}>
              {loading ? t("unifiConnect.form.connecting") : t("unifiConnect.form.connect")}
            </button>
            <Link to="/integrations" className={classes.cancel}>
              {t("unifiConnect.form.cancel")}
            </Link>
          </form>

          <ul className={classes.notes}>
            <li className={classes.note}>
              <IconShieldCheck size={18} stroke={1.75} />
              <div>
                <strong>{t("unifiConnect.notes.use.title")}</strong>
                <span>{t("unifiConnect.notes.use.text")}</span>
              </div>
            </li>
            <li className={classes.note}>
              <IconUserShield size={18} stroke={1.75} />
              <div>
                <strong>{t("unifiConnect.notes.dedicated.title")}</strong>
                <span>{t("unifiConnect.notes.dedicated.text")}</span>
              </div>
            </li>
            <li className={classes.note} data-tone="warning">
              <IconTrash size={18} stroke={1.75} />
              <div>
                <strong>{t("unifiConnect.notes.remove.title")}</strong>
                <span>{t("unifiConnect.notes.remove.text")}</span>
              </div>
            </li>
          </ul>
        </aside>
      </div>
    </ListPage>
    </Container>
  );
}
