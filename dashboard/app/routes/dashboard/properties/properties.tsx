import {useEffect, useState} from "react";
import {Container} from "@mantine/core";
import {redirect, useLoaderData, useSearchParams} from "react-router";
import { useTranslation } from "react-i18next";
import dayjs from "dayjs";
import {IconTicket} from "@tabler/icons-react";
import {ApiClient, createApiConfig, handleApiError} from "~/lib/api-client";
import type {Route} from "./+types/properties";
import {LoaderError} from "~/components/loader-error";
import {ListHeader, ListPage} from "~/components/list-kit";
import {PropertiesEmpty, PropertyCard, PropertyGrid} from "~/components/property-card";
import {PropertyJoinModal, type PropertyJoinInitialState} from "~/components/property-join-modal";
import {propertyColor} from "~/lib/agenda";
import {ISO} from "~/lib/list-periods";
import {computePropertyStats, OCCUPANCY_DAYS, type PropertyStats} from "~/lib/property-stats";
import type {Booking} from "~/types/bookings";

const BOOKINGS_PAGE_SIZE = 100;
const MAX_BOOKING_PAGES = 5;

/**
 * Bookings of the next OCCUPANCY_DAYS for every property, in one paged GET /bookings.
 * Best-effort: the cards still render (without the booking parts) if it fails.
 */
async function loadStats(apiClient: ApiClient, today: string): Promise<Record<string, PropertyStats> | null> {
  const to = dayjs(today).add(OCCUPANCY_DAYS, "day").format(ISO);
  try {
    const fetchPage = (page: number) =>
      apiClient.getBookings({from: today, to, page, size: BOOKINGS_PAGE_SIZE});
    const first = await fetchPage(0);
    const pages = Math.min(MAX_BOOKING_PAGES, Math.ceil(first.data.total / BOOKINGS_PAGE_SIZE));
    const rest = await Promise.all(Array.from({length: Math.max(0, pages - 1)}, (_, i) => fetchPage(i + 1)));
    const bookings: Booking[] = [first, ...rest].flatMap((r) => r.data.bookings);
    return computePropertyStats(bookings, today);
  } catch {
    return null;
  }
}

export async function loader({ request }: Route.LoaderArgs) {
  const apiClient = await ApiClient.createAuthenticated(
    request,
    createApiConfig(),
  );

  const url = new URL(request.url);
  const invitationToken = url.searchParams.get("invitation");

  let invitationResult: PropertyJoinInitialState | null = null;
  if (invitationToken) {
    try {
      const res = await apiClient.acceptInvitation(invitationToken);
      invitationResult = {
        status: "success",
        propertyName: res.data.propertyName,
        propertyId: res.data.propertyId,
      };
    } catch (error) {
      const apiError = handleApiError(error);
      invitationResult = {
        status: "error",
        code: apiError.code ?? null,
        message: apiError.message,
      };
    }
  }

  const today = dayjs().format(ISO);
  try {
    const [response, stats] = await Promise.all([apiClient.getProperties(), loadStats(apiClient, today)]);
    return { data: response.data, stats, error: null, invitationResult };
  } catch (error) {
    const apiError = handleApiError(error);
    return { data: null, stats: null, error: apiError.message, invitationResult };
  }
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Kasify | Properties" }];
}

export async function action({ request }: Route.ActionArgs) {
  try {
    const formData = await request.formData();
    const intent = formData.get("intent");

    if (intent === "delete") {
      const propertyId = formData.get("propertyId") as string;

      if (!propertyId) {
        return { error: "Property ID is required", success: false };
      }

      const apiClient = await ApiClient.createAuthenticated(
        request,
        createApiConfig(),
      );
      await apiClient.deleteProperty(propertyId);

      return redirect("/properties");
    }

    return { error: "Unknown action", success: false };
  } catch (error) {
    const apiError = handleApiError(error);
    return { error: apiError.message, success: false };
  }
}

export default function DashboardProperties() {
  const { data, stats, error, invitationResult } = useLoaderData<typeof loader>();
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [joinModalOpened, setJoinModalOpened] = useState(!!invitationResult);

  useEffect(() => {
    if (invitationResult && searchParams.has("invitation")) {
      const next = new URLSearchParams(searchParams);
      next.delete("invitation");
      setSearchParams(next, { replace: true });
    }
    // Only runs once per loader response; subsequent searchParams changes are irrelevant.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invitationResult]);

  if (error || !data) {
    return <LoaderError title={t("properties.title")} />;
  }

  const properties = data.properties;
  const propertyIds = properties.map((p) => p.id);
  const occupiedNow = stats ? properties.filter((p) => stats[p.id]?.current).length : 0;
  const openJoin = () => setJoinModalOpened(true);

  const summary =
    properties.length === 0
      ? undefined
      : [
          t("properties.count", { count: properties.length }),
          occupiedNow > 0 ? t("properties.occupiedNow", { count: occupiedNow }) : null,
        ]
          .filter(Boolean)
          .join(" · ");

  return (
    <Container fluid={true}>
      <ListPage>
        <ListHeader
          title={t("properties.title")}
          summary={summary}
          secondaryAction={{ label: t("properties.join"), icon: <IconTicket size={18} stroke={2} />, onClick: openJoin }}
          action={{ label: t("properties.add"), to: "/properties/new" }}
        />

        {properties.length === 0 ? (
          <PropertiesEmpty onJoin={openJoin} />
        ) : (
          <PropertyGrid>
            {properties.map((property) => (
              <PropertyCard
                key={property.id}
                property={property}
                color={propertyColor(property.id, propertyIds)}
                stats={stats?.[property.id]}
                statsLoaded={!!stats}
              />
            ))}
          </PropertyGrid>
        )}
      </ListPage>

      <PropertyJoinModal
          opened={joinModalOpened}
          onClose={() => setJoinModalOpened(false)}
          initialState={invitationResult}
      />
    </Container>
  );
}
