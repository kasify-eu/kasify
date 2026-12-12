import {
  IconApps,
  IconBook,
  IconBrandGithub,
  IconBrandTelegram,
  IconCalendar,
  IconCalendarMonth,
  IconCheck,
  IconChecklist,
  IconChevronDown,
  IconFileInvoice,
  IconReportMoney,
  IconHome,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconLogout,
  IconSelector,
  IconTicket,
  IconUser,
  IconUsers,
  type Icon,
} from "@tabler/icons-react";
import { Link, useFetcher, useLocation } from "react-router";
import {
  ActionIcon,
  Avatar,
  Image,
  Menu,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { SessionUser } from "~/types/user";
import classes from "./index.module.css";
import { getDocsUrl, getGithubUrl, getHelpTelegramUrl } from "~/lib/public-url";
import { clearPreferences, usePreferences } from "~/lib/preferences";

type NavItem = {
  label: string;
  icon: Icon;
  path: string;
};

type NavSection = {
  key: string;
  label: string;
  items: NavItem[];
};

interface MainMenuProps {
  user: SessionUser | null;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

const LANGUAGES = [
  { code: "es", label: "Español" },
  { code: "en", label: "English" },
] as const;

export function MainMenu({
  user,
  collapsed = false,
  onToggleCollapsed,
}: MainMenuProps) {
  const location = useLocation();
  const { t, i18n } = useTranslation();
  const fetcher = useFetcher();
  const docsBase = getDocsUrl();
  const docsUrl = i18n.language?.startsWith("es") ? `${docsBase}/es` : docsBase;
  const helpTelegramUrl = getHelpTelegramUrl();
  const githubUrl = getGithubUrl();
  const [prefs, updatePrefs] = usePreferences();
  const foldedSections = prefs.collapsedNavSections;

  const toggleSection = (key: string) => {
    updatePrefs({
      collapsedNavSections: foldedSections.includes(key)
        ? foldedSections.filter((k) => k !== key)
        : [...foldedSections, key],
    });
  };

  const sections: NavSection[] = [
    {
      key: "daily",
      label: t("nav.section.daily"),
      items: [
        { label: t("nav.timeline"), icon: IconCalendar, path: "/timeline" },
        { label: t("nav.calendar"), icon: IconCalendarMonth, path: "/calendar" },
        { label: t("nav.tasks"), icon: IconChecklist, path: "/tasks" },
      ],
    },
    {
      key: "manage",
      label: t("nav.section.manage"),
      items: [
        { label: t("nav.properties"), icon: IconHome, path: "/properties" },
        { label: t("nav.bookings"), icon: IconTicket, path: "/bookings" },
        { label: t("nav.guests"), icon: IconUsers, path: "/guests" },
      ],
    },
    {
      key: "finance",
      label: t("nav.section.finance"),
      items: [
        { label: t("nav.revenue"), icon: IconReportMoney, path: "/reports/revenue" },
        { label: t("nav.invoicing"), icon: IconFileInvoice, path: "/invoicing" },
      ],
    },
    {
      key: "settings",
      label: t("nav.section.settings"),
      items: [{ label: t("nav.integrations"), icon: IconApps, path: "/integrations" }],
    },
  ];

  const isActive = (path: string) =>
    location.pathname === path || location.pathname.startsWith(path + "/");

  const changeLanguage = (code: string) => {
    i18n.changeLanguage(code);
    fetcher.submit({ locale: code }, { method: "post", action: "/api/set-locale" });
  };

  const renderLink = (item: NavItem) => {
    const active = isActive(item.path);
    const link = (
      <Link
        key={item.path}
        to={item.path}
        className={classes.link}
        data-active={active || undefined}
        data-collapsed={collapsed || undefined}
        aria-current={active ? "page" : undefined}
        aria-label={collapsed ? item.label : undefined}
      >
        <item.icon className={classes.linkIcon} stroke={1.75} />
        {!collapsed && <span className={classes.linkLabel}>{item.label}</span>}
        {active && !collapsed && <span className={classes.activeDot} aria-hidden="true" />}
      </Link>
    );
    return collapsed ? (
      <Tooltip key={item.path} label={item.label} position="right" withArrow openDelay={150}>
        {link}
      </Tooltip>
    ) : (
      link
    );
  };

  const userDisplayName =
    user?.given_name && user?.family_name
      ? `${user.given_name} ${user.family_name}`
      : user?.username || user?.email || "User";

  const userInitials =
    user?.given_name && user?.family_name
      ? `${user.given_name[0]}${user.family_name[0]}`
      : userDisplayName.substring(0, 2).toUpperCase();

  const toggleLabel = collapsed ? t("nav.expand") : t("nav.collapse");

  return (
    <nav className={classes.navbar} aria-label={t("nav.mainNavigation")}>
      <div className={classes.navbarLogo} data-collapsed={collapsed || undefined}>
        <Link to="/timeline" className={classes.logoLink} aria-label="Kasify">
          {collapsed ? (
            <Image src="/logo-symbol.svg" w={36} h={36} alt="" />
          ) : (
            <Image src="/logo.svg" h={28} w="auto" alt="" />
          )}
        </Link>
        {onToggleCollapsed && (
          <Tooltip label={toggleLabel} position="right" withArrow openDelay={300}>
            <ActionIcon
              variant="subtle"
              color="gray"
              size={32}
              radius="md"
              className={classes.collapseButton}
              onClick={onToggleCollapsed}
              aria-label={toggleLabel}
            >
              {collapsed ? (
                <IconLayoutSidebarLeftExpand size={18} stroke={1.75} />
              ) : (
                <IconLayoutSidebarLeftCollapse size={18} stroke={1.75} />
              )}
            </ActionIcon>
          </Tooltip>
        )}
      </div>

      <div className={classes.navbarMain}>
        {sections.map((section, index) => {
          // The icon-only sidebar has no headers to unfold a section with: it shows everything.
          const folded = !collapsed && foldedSections.includes(section.key);
          // A folded section still shows the page you are on.
          const items = folded ? section.items.filter((item) => isActive(item.path)) : section.items;
          const itemsId = `nav-section-${section.key}`;
          return (
            <div key={section.key} className={classes.section} role="group" aria-label={section.label}>
              {collapsed ? (
                index > 0 && <div className={classes.sectionDivider} aria-hidden="true" />
              ) : (
                <UnstyledButton
                  className={classes.sectionToggle}
                  onClick={() => toggleSection(section.key)}
                  aria-expanded={!folded}
                  aria-controls={itemsId}
                >
                  <span className={classes.sectionLabel}>{section.label}</span>
                  <IconChevronDown
                    size={14}
                    stroke={2}
                    className={classes.sectionChevron}
                    data-folded={folded || undefined}
                    aria-hidden="true"
                  />
                </UnstyledButton>
              )}
              <div id={itemsId} className={classes.sectionItems}>
                {items.map(renderLink)}
              </div>
            </div>
          );
        })}
      </div>

      <div className={classes.navbarBottom}>
        <Menu
          position={collapsed ? "right-end" : "top"}
          width={collapsed ? 240 : "target"}
          offset={8}
          radius="md"
          shadow="md"
          withinPortal
        >
          <Menu.Target>
            <UnstyledButton
              className={classes.userButton}
              data-collapsed={collapsed || undefined}
              aria-label={t("nav.userMenu")}
            >
              <Avatar
                size={36}
                radius="xl"
                styles={{ placeholder: { background: "#E0E7FF", color: "#3730A3", fontSize: 13 } }}
              >
                {userInitials}
              </Avatar>
              {!collapsed && (
                <>
                  <div className={classes.userInfo}>
                    <div className={classes.userName}>{userDisplayName}</div>
                    {user?.email && <div className={classes.userEmail}>{user.email}</div>}
                  </div>
                  <IconSelector size={16} stroke={1.75} className={classes.userChevron} />
                </>
              )}
            </UnstyledButton>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item component={Link} to="/account" leftSection={<IconUser size={18} stroke={1.75} />}>
              {t("nav.account")}
            </Menu.Item>
            <Menu.Item
              component="a"
              href={docsUrl}
              target="_blank"
              rel="noopener noreferrer"
              leftSection={<IconBook size={18} stroke={1.75} />}
            >
              {t("nav.documentation")}
            </Menu.Item>
            {(helpTelegramUrl || githubUrl) && (
              <>
                <Menu.Divider />
                <Menu.Label>{t("nav.help")}</Menu.Label>
                {helpTelegramUrl && (
                  <Menu.Item
                    component="a"
                    href={helpTelegramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    leftSection={<IconBrandTelegram size={18} stroke={1.75} />}
                  >
                    {t("nav.helpHint")}
                  </Menu.Item>
                )}
                {githubUrl && (
                  <Menu.Item
                    component="a"
                    href={githubUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    leftSection={<IconBrandGithub size={18} stroke={1.75} />}
                  >
                    {t("nav.github")}
                  </Menu.Item>
                )}
              </>
            )}
            <Menu.Divider />
            <Menu.Label>{t("language.label")}</Menu.Label>
            {LANGUAGES.map((lang) => {
              const selected = i18n.language?.startsWith(lang.code);
              return (
                <Menu.Item
                  key={lang.code}
                  onClick={() => changeLanguage(lang.code)}
                  rightSection={selected ? <IconCheck size={16} stroke={2} color="#4F46E5" /> : null}
                  aria-checked={selected}
                  role="menuitemradio"
                >
                  {lang.label}
                </Menu.Item>
              );
            })}
            <Menu.Divider />
            <Menu.Item
              component="a"
              href="/kinde-auth/logout"
              onClick={() => clearPreferences(user?.id)}
              leftSection={<IconLogout size={18} stroke={1.75} />}>
              {t("nav.logout")}
            </Menu.Item>
            <div className={classes.menuFooter}>Kasify {__APP_VERSION__}</div>
          </Menu.Dropdown>
        </Menu>
      </div>
    </nav>
  );
}
