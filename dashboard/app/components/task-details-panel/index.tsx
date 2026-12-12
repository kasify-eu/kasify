import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert } from "@mantine/core";
import {
  IconCalendarEvent,
  IconClipboardText,
  IconLink,
  IconTrash,
  IconUsers,
} from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import {
  ApiClient,
  ApiClientError,
  createApiConfig,
  handleApiError,
} from "~/lib/api-client";
import { showErrorToast, showSuccessToast } from "~/lib/toast";
import {
  BookingModal,
  type BookingCardSpec,
} from "~/components/booking-details-panel/BookingModal";
import type { Task } from "~/types/tasks";
import type { PropertyMember } from "~/types/properties";
import { PropertyAccessLevel } from "~/types/properties";
import { CheckoutReportSection } from "./CheckoutReportSection";
import { CrewAssignmentSection } from "./CrewAssignmentSection";
import { NextBookingSection } from "./NextBookingSection";
import { PublicLinkSection } from "./PublicLinkSection";
import { TaskModalHeader } from "./TaskModalHeader";
import { ConfirmModal } from "~/components/modal-kit";

interface TaskDetailsPanelProps {
  taskId: string | null;
  opened: boolean;
  onClose: () => void;
  onUpdate?: () => void;
}

export function TaskDetailsPanel({
  taskId,
  opened,
  onClose,
  onUpdate,
}: TaskDetailsPanelProps) {
  const [task, setTask] = useState<Task | null>(null);
  const [ownerNotes, setOwnerNotes] = useState("");
  const [checkoutNotes, setCheckoutNotes] = useState("");
  const [assignedTo, setAssignedTo] = useState<string | null>(null);
  const [team, setTeam] = useState<PropertyMember[]>([]);
  const [propertyRole, setPropertyRole] = useState<PropertyAccessLevel | null | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteConfirmOpened, setDeleteConfirmOpened] = useState(false);

  const { t } = useTranslation();

  const apiClient = useMemo(
    () => ApiClient.createFromBrowser(createApiConfig()),
    [],
  );

  const fetchTask = useCallback(
    async (id: string) => {
      setLoading(true);
      setError(null);
      try {
        const response = await apiClient.get<Task>(`/tasks/${id}`);
        const fetchedTask = response.data;
        setTask(fetchedTask);
        setOwnerNotes(fetchedTask.notes || "");
        setCheckoutNotes(fetchedTask.job_report || "");
        setAssignedTo(fetchedTask.assigned_to ?? null);

        const propertyResponse = await apiClient.getProperty(
          fetchedTask.property.id,
        );
        setTeam(propertyResponse.data.team ?? []);
        setPropertyRole(propertyResponse.data.role ?? null);
      } catch (err) {
        const apiError = handleApiError(err);
        setError(apiError.message);
      } finally {
        setLoading(false);
      }
    },
    [apiClient],
  );

  useEffect(() => {
    if (taskId && opened) {
      setTask(null);
      setOwnerNotes("");
      setCheckoutNotes("");
      setAssignedTo(null);
      void fetchTask(taskId);
    }
    if (!opened) {
      setError(null);
    }
  }, [taskId, opened, fetchTask]);

  const showSaveError = useCallback(
    (err: unknown) => {
      const code = err instanceof ApiClientError ? err.code : null;
      const key = code ? `bookingDetails.error.${code}` : null;
      const translated =
        key && t(key) !== key ? t(key) : handleApiError(err).message;
      showErrorToast(translated);
    },
    [t],
  );

  const handleSaveCheckoutNotes = useCallback(async () => {
    if (!taskId) return;
    try {
      await apiClient.patch(`/tasks/${taskId}`, { job_report: checkoutNotes });
    } catch (err) {
      showSaveError(err);
      return;
    }
    setTask((prev) => (prev ? { ...prev, job_report: checkoutNotes } : prev));
    showSuccessToast(t("cleaningDetails.toast.checkoutReportSaved"));
    onUpdate?.();
  }, [taskId, apiClient, checkoutNotes, t, onUpdate, showSaveError]);

  const handleSaveCrewAssignment = useCallback(async () => {
    if (!task || !taskId) return;
    const assignedDirty = assignedTo !== task.assigned_to;
    const notesDirty = ownerNotes !== (task.notes ?? "");
    const payload: { assigned_to?: string; notes?: string } = {};
    if (assignedDirty && assignedTo) payload.assigned_to = assignedTo;
    if (notesDirty) payload.notes = ownerNotes;
    if (Object.keys(payload).length === 0) return;
    try {
      await apiClient.patch(`/tasks/${taskId}`, payload);
    } catch (err) {
      showSaveError(err);
      return;
    }
    const member =
      assignedDirty && assignedTo
        ? team.find((m) => m.id === assignedTo)
        : null;
    setTask((prev) =>
      prev
        ? {
            ...prev,
            ...(assignedDirty && assignedTo
              ? {
                  assigned_to: assignedTo,
                  assigned_to_name: member
                    ? `${member.name} ${member.last_name}`
                    : prev.assigned_to_name,
                }
              : {}),
            ...(notesDirty ? { notes: ownerNotes } : {}),
          }
        : prev,
    );
    showSuccessToast(
      t(
        notesDirty
          ? "cleaningDetails.toast.notesSaved"
          : "cleaningDetails.toast.cleanerSaved",
      ),
    );
    onUpdate?.();
  }, [task, taskId, apiClient, assignedTo, ownerNotes, team, t, onUpdate, showSaveError]);

  const handleSaveSchedule = useCallback(
    async (from: string | null, to: string | null) => {
      if (!task || !taskId) return;
      const payload: { from?: string; to?: string } = {};
      if (from !== task.from && from) payload.from = from;
      if (to !== task.to && to) payload.to = to;
      if (Object.keys(payload).length === 0) return;
      try {
        const response = await apiClient.updateTask(taskId, payload);
        setTask(response.data);
        showSuccessToast(t("cleaningDetails.toast.scheduleSaved"));
        onUpdate?.();
      } catch (err) {
        showSaveError(err);
      }
    },
    [task, taskId, apiClient, t, onUpdate, showSaveError],
  );

  const handleDeleteTask = async () => {
    if (!taskId) return;
    setLoading(true);
    try {
      await apiClient.deleteTask(taskId);
      showSuccessToast(t("cleaningDetails.toast.taskDeleted"));
      setDeleteConfirmOpened(false);
      onClose();
      onUpdate?.();
    } catch (err) {
      const apiError = handleApiError(err);
      setError(apiError.message);
    } finally {
      setLoading(false);
    }
  };

  const canEdit =
    propertyRole === null
      || propertyRole === PropertyAccessLevel.Manager
      || propertyRole === PropertyAccessLevel.Owner;

  const nextBooking = task?.next_booking ?? null;

  const guestSummary = nextBooking
    ? [
        nextBooking.adults_count ? t("cleaningDetails.adultsCount", { count: nextBooking.adults_count }) : null,
        nextBooking.children_count
          ? t("cleaningDetails.childrenCount", { count: nextBooking.children_count })
          : null,
        nextBooking.infants_count
          ? t("cleaningDetails.infantsCount", { count: nextBooking.infants_count })
          : null,
      ]
        .filter(Boolean)
        .join(", ")
    : "";


  const isRedacted = !!task && !task.task_type;
  const isCompleted = task?.status === "completed";

  const cards: BookingCardSpec[] = [];
  if (task && !isRedacted) {
    const assignee = task.assigned_to
      ? (() => {
          const member = team.find((m) => m.id === task.assigned_to);
          return member
            ? `${member.name} ${member.last_name}`
            : task.assigned_to_name || null;
        })()
      : null;
    const savedNotes = firstLine(task.notes);
    cards.push({
      id: "crew",
      title: t("cleaningDetails.crewSection") as string,
      icon: <IconUsers stroke={1.9} />,
      tone: "hue",
      summary:
        [
          assignee,
          savedNotes,
          canEdit ? null : (t("bookingDetails.readOnly") as string),
        ]
          .filter(Boolean)
          .join(" · ") || undefined,
      pending:
        !task.assigned_to && canEdit && !isCompleted
          ? (t("bookingModal.summary.unassigned") as string)
          : null,
      content: (
        <CrewAssignmentSection
          team={team}
          assignedTo={assignedTo}
          originalAssignedTo={task.assigned_to ?? null}
          notes={ownerNotes}
          originalNotes={task.notes || ""}
          onAssignedToChange={setAssignedTo}
          onNotesChange={setOwnerNotes}
          onSave={handleSaveCrewAssignment}
          canEdit={canEdit}
          disabled={isCompleted}
        />
      ),
    });

    cards.push({
      id: "report",
      title: t("cleaningDetails.checkoutReport") as string,
      icon: <IconClipboardText stroke={1.9} />,
      tone: "resu",
      summary:
        firstLine(task.job_report) ??
        (t("taskModal.summary.noReport") as string),
      content: (
        <CheckoutReportSection
          notes={checkoutNotes}
          originalNotes={task.job_report || ""}
          onChange={setCheckoutNotes}
          onSave={handleSaveCheckoutNotes}
          disabled={isCompleted}
          taskType={task.task_type}
        />
      ),
    });

    if (nextBooking) {
      const guestName =
        nextBooking.guest_first_name || (t("cleaningDetails.nextGuest") as string);
      const dateRange = `${nextBooking.from} → ${nextBooking.to}`;
      cards.push({
        id: "nextBooking",
        title: t("cleaningDetails.nextBooking") as string,
        icon: <IconCalendarEvent stroke={1.9} />,
        tone: "res",
        summary: `${guestName} · ${dateRange}`,
        content: (
          <NextBookingSection
            guestName={guestName}
            guestSummary={guestSummary}
            dateRange={dateRange}
            arrivalTime={nextBooking.arrival_time}
            channel={nextBooking.channel}
            specialRequests={nextBooking.special_requests ?? null}
          />
        ),
      });
    }

    if (task.public_token) {
      cards.push({
        id: "publicLink",
        title: t("cleaningDetails.publicLink") as string,
        icon: <IconLink stroke={1.9} />,
        tone: "acc",
        summary: t("taskModal.summary.publicLink") as string,
        content: <PublicLinkSection publicToken={task.public_token} />,
      });
    }
  }

  return (
    <>
      <BookingModal
        opened={opened}
        onClose={onClose}
        loading={loading}
        size={960}
        resetKey={task?.id ?? null}
        header={(requestClose) =>
          task && (
            <TaskModalHeader
              task={task}
              canEdit={canEdit}
              onSaveSchedule={handleSaveSchedule}
              onClose={requestClose}
              onDelete={() => setDeleteConfirmOpened(true)}
            />
          )
        }
        notices={
          (error || isRedacted) && (
            <>
              {error && (
                <Alert
                  color="red"
                  radius="lg"
                  title={t("cleaningDetails.error")}
                >
                  {error}
                </Alert>
              )}
              {isRedacted && (
                <Alert
                  color="gray"
                  radius="lg"
                  title={t("taskDetails.foreignTask.title")}
                >
                  {t("taskDetails.foreignTask.body")}
                </Alert>
              )}
            </>
          )
        }
        cards={cards}
      />

      <ConfirmModal
        opened={deleteConfirmOpened}
        onClose={() => setDeleteConfirmOpened(false)}
        onConfirm={handleDeleteTask}
        loading={loading}
        zIndex={400}
        icon={<IconTrash size={20} />}
        title={t("cleaningDetails.deleteTaskConfirmTitle")}
        body={t("cleaningDetails.deleteTaskConfirmBody")}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("cleaningDetails.deleteTask")}
      />
    </>
  );
}

/** First non-empty line of a free-text field, for a closed card's summary. */
function firstLine(text: string | null | undefined): string | null {
  const line = text
    ?.split("\n")
    .map((l) => l.trim())
    .find(Boolean);
  return line || null;
}
