import {
  IconArrowRight,
  IconCalendar,
  IconFileInvoice,
  IconKey,
  IconShieldCheck,
  type Icon,
} from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { redirect, useFetcher } from "react-router";
import type { Route } from "./+types/home";
import { userContext } from "~/context";
import { authMiddleware } from "~/middleware/auth";
import { getDocsUrl, getLegalUrl } from "~/lib/public-url";
import classes from "./home.module.css";

export const middleware = [authMiddleware];

// The marketing site is a separate project; this is the entry point of the app
// itself: signed-in visitors go straight to the timeline, everyone else gets the
// welcome page whose buttons start the Kinde login or sign-up flow.
export async function loader({ context }: Route.LoaderArgs) {
  const user = context.get(userContext);
  if (user) throw redirect("/timeline");
  return null;
}

const LANGUAGES = [
  { code: "es", label: "ES", name: "Español" },
  { code: "en", label: "EN", name: "English" },
] as const;

const BENEFITS: { icon: Icon; key: string }[] = [
  { icon: IconCalendar, key: "calendar" },
  { icon: IconShieldCheck, key: "checkin" },
  { icon: IconKey, key: "locks" },
  { icon: IconFileInvoice, key: "invoices" },
];

export default function Home() {
  const { t, i18n } = useTranslation();
  const fetcher = useFetcher();
  const docsBase = getDocsUrl();
  const docsUrl = i18n.language?.startsWith("es") ? `${docsBase}/es` : docsBase;
  const privacyUrl = `${getLegalUrl()}/privacy-policy`;

  const changeLanguage = (code: string) => {
    i18n.changeLanguage(code);
    fetcher.submit({ locale: code }, { method: "post", action: "/api/set-locale" });
  };

  return (
    <div className={classes.page}>
      <section className={classes.brand} aria-label="Kasify">
        <img src="/logo-dark.svg" alt="Kasify" height={28} style={{ width: "auto", height: 28 }} />

        <div className={classes.brandBody}>
          <h2 className={classes.headline}>
            <span>{t("login.headline.line1")}</span>
            <span>{t("login.headline.line2")}</span>
            <span className={classes.headlineAccent}>{t("login.headline.line3")}</span>
          </h2>

          <ul className={classes.benefits}>
            {BENEFITS.map((benefit) => (
              <li key={benefit.key} className={classes.benefit}>
                <span className={classes.benefitIcon} aria-hidden="true">
                  <benefit.icon size={17} stroke={1.9} />
                </span>
                <span>
                  <span className={classes.benefitTitle}>
                    {t(`login.benefit.${benefit.key}.title`)}
                  </span>
                  <span className={classes.benefitBody}>
                    {t(`login.benefit.${benefit.key}.body`)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <main className={classes.panel}>
        <div aria-hidden="true" />

        <div className={classes.form}>
          <div>
            <h1 className={classes.title}>{t("login.title")}</h1>
            <p className={classes.subtitle}>{t("login.subtitle")}</p>
          </div>

          <div className={classes.actions}>
            <a href="/kinde-auth/login" className={`${classes.button} ${classes.primary}`}>
              {t("login.signIn")}
              <IconArrowRight size={18} stroke={2} aria-hidden="true" />
            </a>
            <a href="/kinde-auth/register" className={`${classes.button} ${classes.secondary}`}>
              {t("login.createAccountFree")}
            </a>
          </div>
        </div>

        <div className={classes.footer}>
          <div className={classes.languages} role="radiogroup" aria-label={t("language.label")}>
            {LANGUAGES.map((lang) => {
              const selected = !!i18n.language?.startsWith(lang.code);
              return (
                <button
                  key={lang.code}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={lang.name}
                  className={classes.language}
                  onClick={() => changeLanguage(lang.code)}
                >
                  {lang.label}
                </button>
              );
            })}
          </div>
          <nav className={classes.links} aria-label={t("login.linksLabel")}>
            <a href={docsUrl} target="_blank" rel="noopener noreferrer">
              {t("nav.documentation")}
            </a>
            <a href={privacyUrl} target="_blank" rel="noopener noreferrer">
              {t("login.privacy")}
            </a>
          </nav>
          <p className={classes.legalNote}>{t("login.euHosted")}</p>
        </div>
      </main>
    </div>
  );
}
