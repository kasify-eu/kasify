import { Container } from "@mantine/core";
import { ApiClient, createApiConfig, handleApiError } from "~/lib/api-client";
import {
  redirect,
  useLoaderData,
  useRevalidator,
  useRouteLoaderData,
} from "react-router";
import { ActivityTimeline } from "~/components/activity-timeline";
import { BookingDetailsPanel } from "~/components/booking-details-panel";
import { TaskDetailsPanel } from "~/components/task-details-panel";
import { LoaderError } from "~/components/loader-error";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Route } from "./+types/timeline";
import { AgendaHeader } from "~/components/agenda-header";
import { TaskCreateDrawer } from "~/components/task-create-drawer";
import { computeAgendaCounts } from "~/lib/agenda";
import type { loader as dashboardLoader } from "~/layouts/dashboard";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Kasify | Timeline" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  try {
    const apiClient = await ApiClient.createAuthenticated(
      request,
      createApiConfig(),
    );

    const [activities, properties] = await Promise.all([
      apiClient.getTimeline(),
      apiClient.getProperties(),
    ]);

    if (properties.data.properties.length === 0) {
      return redirect("/welcome");
    }

    return {
      timeline: activities.data.timeline,
      // Stable order for the per-property colour dot (first property = indigo).
      properties: properties.data.properties.map((p) => ({ id: p.id, name: p.name })),
      // One instant for SSR and hydration so the greeting/date never mismatch.
      now: new Date().toISOString(),
      error: null,
    };
  } catch (error) {
    const apiError = handleApiError(error);
    return {
      timeline: [],
      properties: [],
      now: new Date().toISOString(),
      error: apiError.message,
    };
  }
}

export default function DashboardHome() {
  const { timeline, properties, now, error } = useLoaderData<typeof loader>();
  const layoutData = useRouteLoaderData<typeof dashboardLoader>("layouts/dashboard");
  const revalidator = useRevalidator();
  const { t } = useTranslation();
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(
    null,
  );
  const [panelOpened, setPanelOpened] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [taskPanelOpened, setTaskPanelOpened] = useState(false);
  const [cleaningDraft, setCleaningDraft] = useState<{
    propertyId: string;
    date: Date;
  } | null>(null);
  const counts = useMemo(
    () => computeAgendaCounts(timeline, new Date(now)),
    [timeline, now],
  );
  const propertyIds = useMemo(() => properties.map((p) => p.id), [properties]);

  if (error) {
    return <LoaderError title={t("timeline.title")} />;
  }

  return (
    <Container fluid={true}>
      <AgendaHeader
        now={now}
        firstName={layoutData?.user?.given_name}
        counts={counts}
      />

      {/* Timeline - always full width */}
      <ActivityTimeline
        timeline={timeline}
        now={now}
        propertyIds={propertyIds}
        onBookingClick={(bookingId) => {
          setSelectedBookingId(bookingId);
          setPanelOpened(true);
        }}
        onTaskClick={(taskId) => {
          setSelectedTaskId(taskId);
          setTaskPanelOpened(true);
        }}
        onAssignCleaning={(propertyId, date) => {
          setCleaningDraft({ propertyId, date: new Date(date + "T12:00:00") });
        }}
      />

      {/* Details Panel - drawer overlay */}
      <BookingDetailsPanel
        bookingId={selectedBookingId}
        opened={panelOpened}
        onClose={() => {
          setPanelOpened(false);
          setSelectedBookingId(null);
        }}
        onUpdate={() => revalidator.revalidate()}
      />

      <TaskDetailsPanel
        taskId={selectedTaskId}
        opened={taskPanelOpened}
        onClose={() => {
          setTaskPanelOpened(false);
          setSelectedTaskId(null);
        }}
        onUpdate={() => revalidator.revalidate()}
      />

      <TaskCreateDrawer
        opened={cleaningDraft !== null}
        onClose={() => setCleaningDraft(null)}
        properties={properties}
        initialPropertyId={cleaningDraft?.propertyId ?? null}
        initialDate={cleaningDraft?.date ?? null}
        onCreated={() => revalidator.revalidate()}
      />
    </Container>
  );
}
