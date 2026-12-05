import { useEffect, type ReactNode } from "react";
import { Outlet, redirect, useLocation, useNavigate, useRouteLoaderData } from "react-router";
import { AppShell, Box, Container } from "@mantine/core";
import { useLocalStorage } from "@mantine/hooks";
import { MainMenu } from "~/components/menu";
import { MobileNav } from "~/components/mobile-nav";
import { NavigationProgress } from "~/components/navigation-progress";
import { ErrorMessage } from "~/components/error-message";
import { getRateLimitError, RateLimitNotice } from "~/components/rate-limit-notice";
import { useLoaderData } from "react-router";
import { useTranslation } from "react-i18next";
import { userContext } from "~/context";
import { authMiddleware } from "~/middleware/auth";
import {
  preferencesUser,
  readPreferences,
  setPreferencesUser,
  urlWithPreferences,
} from "~/lib/preferences";
import type { Route } from "./+types/dashboard";

export const middleware = [authMiddleware];

/**
 * Opening a dashboard page from another page restores the saved preferences (calendar
 * view, property filter) into its URL before its loader runs, so it fetches once with
 * them. Changes within the same page are the user's own: they are left alone.
 */
export const clientMiddleware: Route.ClientMiddlewareFunction[] = [
  async ({ request }) => {
    const url = new URL(request.url);
    if (request.method !== "GET" || url.pathname === window.location.pathname) return;
    const target = urlWithPreferences(url, readPreferences(preferencesUser()));
    if (target) throw redirect(target);
  },
];

export async function loader({ context }: Route.LoaderArgs) {
  const user = context.get(userContext);
  return { user: user };
}

const NAV_WIDTH = 264;
const NAV_WIDTH_COLLAPSED = 76;

export default function DashboardLayout() {
  const { user } = useLoaderData<typeof loader>();
  // Known to the client middleware from the first client render on.
  if (typeof window !== "undefined") setPreferencesUser(user?.id);
  useRestorePreferencesOnLoad(user?.id ?? null);
  return (
    <DashboardShell user={user}>
      <Outlet />
    </DashboardShell>
  );
}

/**
 * A full page load (or a first visit before the user was known) is not seen by the client
 * middleware: apply the saved preferences once the page has hydrated.
 */
function useRestorePreferencesOnLoad(userId: string | null) {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (!userId) return;
    const url = new URL(location.pathname + location.search + location.hash, window.location.origin);
    const target = urlWithPreferences(url, readPreferences(userId));
    if (target) navigate(target, { replace: true, preventScrollReset: true });
    // Only on arrival at a page, not on every change of its params.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, location.pathname]);
}

/**
 * Errors thrown by the dashboard pages render here, inside the shell, so the
 * menu stays usable. Before this the page went blank on the root boundary.
 */
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const { t } = useTranslation();
  const layoutData = useRouteLoaderData<typeof loader>("layouts/dashboard");
  const rateLimit = getRateLimitError(error);
  const details =
    import.meta.env.DEV && error instanceof Error ? error.message : undefined;

  return (
    <DashboardShell user={layoutData?.user ?? null}>
      {rateLimit ? (
        <RateLimitNotice retryAfter={rateLimit.retryAfter} />
      ) : (
        <Container fluid={true}>
          <ErrorMessage
            title={t("common.loaderErrorTitle")}
            message={details ?? t("common.loaderErrorMessage")}
          />
        </Container>
      )}
    </DashboardShell>
  );
}

function DashboardShell({
  user,
  children,
}: {
  user: Route.ComponentProps["loaderData"]["user"] | null;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useLocalStorage<boolean>({
    key: "kasify-nav-collapsed",
    defaultValue: false,
  });

  return (
    <AppShell
      navbar={{
        width: collapsed ? NAV_WIDTH_COLLAPSED : NAV_WIDTH,
        breakpoint: "sm",
        collapsed: { mobile: true },
      }}
      withBorder={false}
    >
      <NavigationProgress />
      <AppShell.Navbar
        style={{
          backgroundColor: "#FFF",
          borderRight: "1px solid #E2E8F0",
          display: "flex",
          flexDirection: "column",
          height: "100vh",
        }}
      >
        <MainMenu
          user={user}
          collapsed={collapsed}
          onToggleCollapsed={() => setCollapsed((c) => !c)}
        />
      </AppShell.Navbar>

      <AppShell.Main
        style={{
          backgroundColor: "#F8FAFC",
          minHeight: "100vh",
        }}
      >
        <Box
          pt="24px"
          pb={{ base: 80, sm: "xl" }}
          pl={{ base: 0, sm: "xl" }}
          pr={{ base: 0, sm: "xl" }}
        >
          {children}
        </Box>
      </AppShell.Main>
      <MobileNav user={user} />
    </AppShell>
  );
}
