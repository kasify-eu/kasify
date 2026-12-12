import {
  IconApps,
  IconBook,
  IconBrandGithub,
  IconBrandTelegram,
  IconCalendar,
  IconCalendarMonth,
  IconChecklist,
  IconChevronRight,
  IconDots,
  IconHome,
  IconLanguage,
  IconLogout,
  IconFileInvoice,
  IconReportMoney,
  IconTicket,
  IconUsers,
  type Icon,
} from "@tabler/icons-react";
import { Link, useFetcher, useLocation } from "react-router";
import { useEffect, useState } from "react";
import { Avatar, Drawer } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { useMediaQuery } from "@mantine/hooks";
import type { SessionUser } from "~/types/user";
import { clearPreferences } from "~/lib/preferences";
import { getDocsUrl, getGithubUrl, getHelpTelegramUrl } from "~/lib/public-url";
import classes from "./index.module.css";

interface NavItem {
  labelKey: string;
  icon: Icon;
  path: string;
}

// Same icons as the desktop sidebar (components/menu).
const TAB_ITEMS: NavItem[] = [
  { labelKey: "nav.timeline", icon: IconCalendar, path: "/timeline" },
  { labelKey: "nav.calendar", icon: IconCalendarMonth, path: "/calendar" },
  { labelKey: "nav.bookings", icon: IconTicket, path: "/bookings" },
];

// "Más" sheet, grouped like the sidebar.
const MORE_SECTIONS: { labelKey: string; items: NavItem[] }[] = [
  { labelKey: "nav.section.daily", items: [{ labelKey: "nav.tasks", icon: IconChecklist, path: "/tasks" }] },
  {
    labelKey: "nav.section.manage",
    items: [
      { labelKey: "nav.properties", icon: IconHome, path: "/properties" },
      { labelKey: "nav.guests", icon: IconUsers, path: "/guests" },
    ],
  },
  {
    labelKey: "nav.section.finance",
    items: [
      { labelKey: "nav.revenue", icon: IconReportMoney, path: "/reports/revenue" },
      { labelKey: "nav.invoicing", icon: IconFileInvoice, path: "/invoicing" },
    ],
  },
  { labelKey: "nav.section.settings", items: [{ labelKey: "nav.integrations", icon: IconApps, path: "/integrations" }] },
];

const MORE_PATHS = [...MORE_SECTIONS.flatMap((s) => s.items.map((i) => i.path)), "/account"];

const LANGUAGES = [
  { code: "es", label: "ES" },
  { code: "en", label: "EN" },
] as const;

export function MobileNav({ user }: { user?: SessionUser | null }) {
  const location = useLocation();
  const [sheetOpen, setSheetOpen] = useState(false);
  const { t, i18n } = useTranslation();
  const fetcher = useFetcher();

  // Close the sheet whenever the route changes.
  useEffect(() => {
    setSheetOpen(false);
  }, [location.pathname]);

  // ...and when the window grows past the phone layout (the bar is hidden there).
  const isDesktop = useMediaQuery("(min-width: 48em)");
  useEffect(() => {
    if (isDesktop) setSheetOpen(false);
  }, [isDesktop]);

  const isActive = (path: string) =>
    location.pathname === path || location.pathname.startsWith(path + "/");
  const moreActive = sheetOpen || MORE_PATHS.some(isActive);

  const docsBase = getDocsUrl();
  const docsUrl = i18n.language?.startsWith("es") ? `${docsBase}/es` : docsBase;
  const helpTelegramUrl = getHelpTelegramUrl();
  const githubUrl = getGithubUrl();
  const changeLanguage = (code: string) => {
    i18n.changeLanguage(code);
    fetcher.submit({ locale: code }, { method: "post", action: "/api/set-locale" });
  };

  const displayName =
    user?.given_name && user?.family_name
      ? `${user.given_name} ${user.family_name}`
      : user?.username || user?.email || "";
  const initials =
    user?.given_name && user?.family_name
      ? `${user.given_name[0]}${user.family_name[0]}`
      : displayName.substring(0, 2).toUpperCase();

  return (
    <>
      <nav className={classes.mobileNav} aria-label={t("nav.mainNavigation")}>
        {TAB_ITEMS.map((item) => {
          const active = !sheetOpen && isActive(item.path);
          return (
            <Link
              key={item.path}
              to={item.path}
              className={classes.tab}
              data-active={active || undefined}
              aria-current={active ? "page" : undefined}
            >
              <span className={classes.tabIcon}>
                <item.icon size={22} stroke={1.75} />
              </span>
              <span className={classes.tabLabel}>{t(item.labelKey)}</span>
            </Link>
          );
        })}
        <button
          type="button"
          className={classes.tab}
          onClick={() => setSheetOpen((o) => !o)}
          data-active={moreActive || undefined}
          aria-expanded={sheetOpen}
          aria-haspopup="dialog"
        >
          <span className={classes.tabIcon}>
            <IconDots size={22} stroke={1.75} />
          </span>
          <span className={classes.tabLabel}>{t("nav.more")}</span>
        </button>
      </nav>

      <Drawer
        opened={sheetOpen}
        onClose={() => setSheetOpen(false)}
        position="bottom"
        size="auto"
        zIndex={150}
        withCloseButton={false}
        title={t("nav.more")}
        overlayProps={{ color: "#0F172A", backgroundOpacity: 0.32 }}
        classNames={{ content: classes.sheet, body: classes.sheetBody, header: classes.sheetHeader, title: classes.sheetTitle }}
      >
        <div className={classes.grabber} aria-hidden="true" />

        {MORE_SECTIONS.map((section) => (
          <div key={section.labelKey} className={classes.sheetSection} role="group" aria-label={t(section.labelKey)}>
            <p className={classes.sheetSectionLabel}>{t(section.labelKey)}</p>
            {section.items.map((item) => {
              const active = isActive(item.path);
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={classes.sheetRow}
                  data-active={active || undefined}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setSheetOpen(false)}
                >
                  <item.icon size={22} stroke={1.75} className={classes.sheetRowIcon} />
                  <span>{t(item.labelKey)}</span>
                </Link>
              );
            })}
          </div>
        ))}

        <div className={classes.sheetUser}>
          <Link to="/account" className={classes.userRow} onClick={() => setSheetOpen(false)}>
            <Avatar
              size={36}
              radius="xl"
              styles={{ placeholder: { background: "#E0E7FF", color: "#3730A3", fontSize: 13 } }}
            >
              {initials}
            </Avatar>
            <span className={classes.userInfo}>
              <span className={classes.userName}>{displayName || t("nav.account")}</span>
              {user?.email && <span className={classes.userEmail}>{user.email}</span>}
            </span>
            <IconChevronRight size={18} stroke={1.75} className={classes.sheetRowIcon} />
          </Link>

          <div className={classes.sheetRow} data-static>
            <IconLanguage size={22} stroke={1.75} className={classes.sheetRowIcon} />
            <span className={classes.rowGrow}>{t("language.label")}</span>
            <div className={classes.langToggle} role="radiogroup" aria-label={t("language.label")}>
              {LANGUAGES.map((lang) => {
                const selected = i18n.language?.startsWith(lang.code) ?? false;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    data-selected={selected || undefined}
                    onClick={() => changeLanguage(lang.code)}
                  >
                    {lang.label}
                  </button>
                );
              })}
            </div>
          </div>
          {helpTelegramUrl && (
            <a href={helpTelegramUrl} target="_blank" rel="noopener noreferrer" className={classes.sheetRow}>
              <IconBrandTelegram size={22} stroke={1.75} className={classes.sheetRowIcon} />
              <span className={classes.rowGrow}>{t("nav.help")}</span>
              <span className={classes.rowHint}>{t("nav.helpHint")}</span>
            </a>
          )}
          {githubUrl && (
            <a href={githubUrl} target="_blank" rel="noopener noreferrer" className={classes.sheetRow}>
              <IconBrandGithub size={22} stroke={1.75} className={classes.sheetRowIcon} />
              <span>{t("nav.github")}</span>
            </a>
          )}
          <a href={docsUrl} target="_blank" rel="noopener noreferrer" className={classes.sheetRow}>
            <IconBook size={22} stroke={1.75} className={classes.sheetRowIcon} />
            <span>{t("nav.documentation")}</span>
          </a>
          <a href="/kinde-auth/logout" className={classes.sheetRow} onClick={() => clearPreferences(user?.id)}>
            <IconLogout size={22} stroke={1.75} className={classes.sheetRowIcon} />
            <span>{t("nav.logout")}</span>
          </a>
        </div>
      </Drawer>
    </>
  );
}
