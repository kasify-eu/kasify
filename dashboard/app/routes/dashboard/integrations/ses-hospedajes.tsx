import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconArrowLeft,
  IconBook,
  IconCheck,
  IconExternalLink,
  IconEye,
  IconEyeOff,
  IconMail,
  IconRefresh,
  IconSend,
  IconShieldCheck,
} from "@tabler/icons-react";
import { ApiClient, createApiConfig } from "~/lib/api-client";
import { ListPage } from "~/components/list-kit";
import { translateSesHospedajesError } from "~/components/ses-hospedajes-credentials-card";
import { showSuccessToast } from "~/lib/toast";
import classes from "./connect.module.css";

export function meta() {
  return [{ title: "Kasify | SES Hospedajes" }];
}

const SEDE_URL = "https://sede.interior.gob.es";
const AUTOFIRMA_URL = "https://firmaelectronica.gob.es/Home/Descargas.html";
const GUIDE_URL = "https://docs.kasify.eu/es/setup/ses-hospedajes/registration";

function Step({ n, title, children }: { n: number; title: string; children?: ReactNode }) {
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

function Field({
  id,
  label,
  hint,
  warning,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  warning?: string | null;
  children: ReactNode;
}) {
  return (
    <div className={classes.field}>
      <label className={classes.label} htmlFor={id}>
        {label}
      </label>
      {children}
      {warning ? (
        <p className={classes.fieldWarning}>
          <IconAlertTriangle size={14} stroke={2} />
          {warning}
        </p>
      ) : (
        hint && <p className={classes.fieldHint}>{hint}</p>
      )}
    </div>
  );
}

export default function SesHospedajesIntegrationNew() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [arrendadorCode, setArrendadorCode] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const code = arrendadorCode.trim();
  const user = username.trim();
  // Soft checks: the usual mix-ups, shown as hints without blocking the submit.
  const codeWarning = code && !/^\d{10}$/.test(code) ? t("sesConnect.form.code.warning") : null;
  const userWarning = user.length > 3 && !/ws$/i.test(user) ? t("sesConnect.form.user.warning") : null;
  const complete = Boolean(code && user && password);

  const edit = (setter: (v: string) => void) => (value: string) => {
    setter(value);
    if (error) setError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!complete) {
      setError(t("sesConnect.form.required"));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const apiClient = ApiClient.createFromBrowser(createApiConfig());
      await apiClient.createSesHospedajesIntegration({
        arrendador_code: code,
        ses_username: user,
        ses_password: password,
      });
      showSuccessToast(t("sesHospedajesNew.toast.added"));
      navigate("/integrations");
    } catch (err) {
      setError(translateSesHospedajesError(err, t, "sesHospedajesNew.error"));
      setLoading(false);
    }
  };

  const credentials = [
    { key: "code", example: "0000123456" },
    { key: "user", example: "12345678ZWS" },
    { key: "password", example: "••••••••" },
  ] as const;

  return (
    <ListPage>
      <Link to="/integrations" className={classes.back}>
        <IconArrowLeft size={16} stroke={2} />
        {t("sesConnect.back")}
      </Link>

      <header className={classes.header}>
        <span className={classes.logo}>
          <span className={classes.logoMark} aria-hidden="true">
            SES
          </span>
        </span>
        <div className={classes.headerText}>
          <p className={classes.eyebrow}>{t("sesConnect.eyebrow")}</p>
          <h1 className={classes.title}>{t("sesConnect.title")}</h1>
          <p className={classes.summary}>{t("sesConnect.summary")}</p>
        </div>
      </header>

      <div className={classes.layout}>
        <div className={classes.guide}>
          <section className={classes.card} aria-labelledby="ses-where">
            <div className={classes.cardHead}>
              <h2 id="ses-where" className={classes.cardTitle}>
                {t("sesConnect.where.title")}
              </h2>
            </div>
            <div className={classes.mail}>
              <span className={classes.mailIcon} aria-hidden="true">
                <IconMail size={18} stroke={1.75} />
              </span>
              <div>
                <p className={classes.mailSubject}>{t("sesConnect.where.subject")}</p>
                <p className={classes.mailFrom}>no-reply_hospedajes@ses.mir.es</p>
              </div>
            </div>
            <p className={classes.stepText}>{t("sesConnect.where.text")}</p>
            <ul className={classes.mapping}>
              {credentials.map(({ key, example }) => (
                <li key={key} className={classes.mapRow}>
                  <div className={classes.mapField}>
                    <strong>{t(`sesConnect.where.${key}.label`)}</strong>
                    <span>{t(`sesConnect.where.${key}.text`)}</span>
                  </div>
                  <code className={classes.mapExample}>{example}</code>
                </li>
              ))}
            </ul>
            <p className={classes.callout} data-tone="warning">
              <IconAlertTriangle size={16} stroke={2} />
              <span>{t("sesConnect.where.portalUser")}</span>
            </p>
          </section>

          <section className={classes.card} aria-labelledby="ses-register">
            <div className={classes.cardHead}>
              <h2 id="ses-register" className={classes.cardTitle}>
                {t("sesConnect.register.title")}
              </h2>
              <span className={classes.cardMeta}>{t("sesConnect.register.time")}</span>
            </div>

            <div className={classes.prereq}>
              <p className={classes.prereqTitle}>{t("sesConnect.register.before")}</p>
              <ul className={classes.checklist}>
                {(["id", "autofirma", "email", "data"] as const).map((k) => (
                  <li key={k}>
                    <IconCheck size={16} stroke={2.25} />
                    <span>{t(`sesConnect.register.need.${k}`)}</span>
                  </li>
                ))}
              </ul>
            </div>

            <ol className={classes.steps}>
              <Step n={1} title={t("sesConnect.register.step1.title")}>
                <p className={classes.stepText}>{t("sesConnect.register.step1.text")}</p>
                <a href={SEDE_URL} target="_blank" rel="noreferrer" className={classes.external}>
                  sede.interior.gob.es
                  <IconExternalLink size={14} stroke={2} />
                </a>
              </Step>
              <Step n={2} title={t("sesConnect.register.step2.title")}>
                <p className={classes.stepText}>{t("sesConnect.register.step2.text")}</p>
              </Step>
              <Step n={3} title={t("sesConnect.register.step3.title")}>
                <p className={classes.stepText}>{t("sesConnect.register.step3.text")}</p>
                <p className={classes.callout} data-tone="danger">
                  <IconAlertCircle size={16} stroke={2} />
                  <span>{t("sesConnect.register.step3.webservice")}</span>
                </p>
              </Step>
              <Step n={4} title={t("sesConnect.register.step4.title")}>
                <p className={classes.stepText}>{t("sesConnect.register.step4.text")}</p>
                <a href={AUTOFIRMA_URL} target="_blank" rel="noreferrer" className={classes.external}>
                  AutoFirma
                  <IconExternalLink size={14} stroke={2} />
                </a>
              </Step>
              <Step n={5} title={t("sesConnect.register.step5.title")}>
                <p className={classes.stepText}>{t("sesConnect.register.step5.text")}</p>
              </Step>
            </ol>

            <p className={classes.callout}>
              <IconAlertCircle size={16} stroke={2} />
              <span>{t("sesConnect.register.regions")}</span>
            </p>

            <a href={GUIDE_URL} target="_blank" rel="noreferrer" className={classes.guideLink}>
              <IconBook size={18} stroke={1.75} />
              <span>
                <strong>{t("sesConnect.register.guide.title")}</strong>
                {t("sesConnect.register.guide.text")}
              </span>
              <IconExternalLink size={16} stroke={2} />
            </a>
          </section>
        </div>

        <aside className={classes.side}>
          <form className={classes.card} onSubmit={handleSubmit} noValidate>
            <div className={classes.formIcon} aria-hidden="true">
              <IconShieldCheck size={22} stroke={1.75} />
            </div>
            <h2 className={classes.cardTitle}>{t("sesConnect.form.title")}</h2>
            <p className={classes.formText}>{t("sesConnect.form.text")}</p>

            <div className={classes.fields}>
              <Field
                id="ses-code"
                label={t("sesConnect.form.code.label")}
                hint={t("sesConnect.form.code.hint")}
                warning={codeWarning}
              >
                <div className={classes.inputWrap}>
                  <input
                    id="ses-code"
                    className={classes.input}
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={10}
                    placeholder="0000123456"
                    value={arrendadorCode}
                    onChange={(e) => edit(setArrendadorCode)(e.currentTarget.value)}
                  />
                </div>
              </Field>
              <Field
                id="ses-user"
                label={t("sesConnect.form.user.label")}
                hint={t("sesConnect.form.user.hint")}
                warning={userWarning}
              >
                <div className={classes.inputWrap}>
                  <input
                    id="ses-user"
                    className={classes.input}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    placeholder="12345678ZWS"
                    value={username}
                    onChange={(e) => edit(setUsername)(e.currentTarget.value)}
                  />
                </div>
              </Field>
              <Field id="ses-password" label={t("sesConnect.form.password.label")} hint={t("sesConnect.form.password.hint")}>
                <div className={classes.inputWrap}>
                  <input
                    id="ses-password"
                    className={classes.input}
                    type={visible ? "text" : "password"}
                    autoComplete="new-password"
                    spellCheck={false}
                    placeholder={t("sesConnect.form.password.placeholder")}
                    value={password}
                    onChange={(e) => edit(setPassword)(e.currentTarget.value)}
                  />
                  <button
                    type="button"
                    className={classes.reveal}
                    onClick={() => setVisible((v) => !v)}
                    aria-label={visible ? t("sesConnect.form.password.hide") : t("sesConnect.form.password.show")}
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
              {loading ? t("sesConnect.form.connecting") : t("sesConnect.form.connect")}
            </button>
            <Link to="/integrations" className={classes.cancel}>
              {t("sesConnect.form.cancel")}
            </Link>
          </form>

          <ul className={classes.notes}>
            <li className={classes.note}>
              <IconSend size={18} stroke={1.75} />
              <div>
                <strong>{t("sesConnect.notes.send.title")}</strong>
                <span>{t("sesConnect.notes.send.text")}</span>
              </div>
            </li>
            <li className={classes.note}>
              <IconShieldCheck size={18} stroke={1.75} />
              <div>
                <strong>{t("sesConnect.notes.secure.title")}</strong>
                <span>{t("sesConnect.notes.secure.text")}</span>
              </div>
            </li>
            <li className={classes.note} data-tone="warning">
              <IconRefresh size={18} stroke={1.75} />
              <div>
                <strong>{t("sesConnect.notes.change.title")}</strong>
                <span>{t("sesConnect.notes.change.text")}</span>
              </div>
            </li>
          </ul>
        </aside>
      </div>
    </ListPage>
  );
}
