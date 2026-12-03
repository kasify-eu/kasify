import { Outlet } from "react-router";
import { AppShell, Box } from "@mantine/core";
import { useLocalStorage } from "@mantine/hooks";
import { MainMenu, type NavCounts } from "~/components/menu";
import { MobileNav } from "~/components/mobile-nav";
import { NavigationProgress } from "~/components/navigation-progress";
import { useLoaderData } from "react-router";
import { userContext } from "~/context";
import { authMiddleware } from "~/middleware/auth";
import { ApiClient, createApiConfig } from "~/lib/api-client";
import type { Route } from "./+types/dashboard";

export const middleware = [authMiddleware];

export async function loader({ context, request }: Route.LoaderArgs) {
  const user = context.get(userContext);
  // Not awaited: the menu streams its counters in so they never delay the page.
  return { user: user, navCounts: loadNavCounts(request) };
}

const NAV_WIDTH = 264;
const NAV_WIDTH_COLLAPSED = 76;

/**
 * Counters for the side menu badges. Any failure (no token, contractor without
 * booking access, API down) hides the badge instead of breaking the page.
 * "Today" is the UTC date.
 */
async function loadNavCounts(request: Request): Promise<NavCounts> {
  const empty: NavCounts = { checkinsToday: null, pendingTasks: null };
  const today = new Date().toISOString().slice(0, 10);
  try {
    const apiClient = await ApiClient.createAuthenticated(request, createApiConfig());
    const [bookings, tasks] = await Promise.allSettled([
      // Sorted by check-in date ascending, so today's check-ins come first.
      apiClient.getBookings({ from: today, size: 100 }),
      apiClient.getTasks({ status: "pending", scheduled_to: today, size: 100 }),
    ]);
    return {
      checkinsToday:
        bookings.status === "fulfilled"
          ? bookings.value.data.bookings.filter((b) => b.from?.slice(0, 10) === today).length
          : null,
      pendingTasks:
        tasks.status === "fulfilled"
          ? (tasks.value.data.total ?? tasks.value.data.tasks.length)
          : null,
    };
  } catch {
    return empty;
  }
}

export default function DashboardLayout() {
  const { user, navCounts } = useLoaderData<typeof loader>();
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
          navCounts={navCounts}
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
          <Outlet />
        </Box>
      </AppShell.Main>
      <MobileNav />
    </AppShell>
  );
}
