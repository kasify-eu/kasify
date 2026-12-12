import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  IconBucketDroplet,
  IconCalendarTime,
  IconCopy,
  IconDotsVertical,
  IconLink,
  IconPlant,
  IconSparkles,
  IconTools,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { Menu } from "@mantine/core";
import { getPublicAppUrl } from "~/lib/public-url";
import { showErrorToast, showSuccessToast } from "~/lib/toast";
import { ScheduleEditor } from "~/components/schedule-editor/schedule-editor";
import { useUnsavedEdit } from "~/components/booking-details-panel/unsaved-edits";
import type { Task, TaskType } from "~/types/tasks";
import modal from "~/components/booking-details-panel/booking-modal.module.css";
import local from "./task-modal.module.css";

const classes = { ...modal, ...local };

interface TaskModalHeaderProps {
  task: Task;
  canEdit: boolean;
  onSaveSchedule: (from: string | null, to: string | null) => Promise<void>;
  onClose: () => void;
  onDelete: () => void;
}

/** Pinned header of the task modal: type, property, status and the editable schedule. */
export function TaskModalHeader({
  task,
  canEdit,
  onSaveSchedule,
  onClose,
  onDelete,
}: TaskModalHeaderProps) {
  const { t } = useTranslation();

  const TYPE_LABELS: Record<TaskType, string> = {
    cleaning: t("cleaningDetails.taskTypeCleaning") as string,
    maintenance: t("cleaningDetails.taskTypeMaintenance") as string,
    pool: t("tasks.type.pool") as string,
    gardening: t("tasks.type.gardening") as string,
  };
  // task_type is absent when the backend redacted a foreign-task response.
  const typeLabel = task.task_type
    ? TYPE_LABELS[task.task_type]
    : (t("taskDetails.foreignTask.kicker") as string);
  const TypeIcon = (() => {
    switch (task.task_type) {
      case "cleaning":
        return IconSparkles;
      case "maintenance":
        return IconTools;
      case "pool":
        return IconBucketDroplet;
      case "gardening":
        return IconPlant;
      default:
        return IconCalendarTime;
    }
  })();

  const STATUS_LABELS = {
    pending: t("cleaningDetails.statusPending") as string,
    in_progress: t("cleaningDetails.statusInProgress") as string,
    completed: t("cleaningDetails.statusCompleted") as string,
  };

  const [from, setFrom] = useState<string | null>(task.from);
  const [to, setTo] = useState<string | null>(task.to);
  const [saving, setSaving] = useState(false);
  useEffect(() => setFrom(task.from), [task.from]);
  useEffect(() => setTo(task.to), [task.to]);

  const isCompleted = task.status === "completed";
  const scheduleEditable = canEdit && !isCompleted;
  const dirty = from !== task.from || to !== task.to;
  const valid = !!from && !!to && new Date(from) < new Date(to);

  // The schedule is saved with the modal's single save bar, like every other field.
  useUnsavedEdit("schedule", {
    label: t("taskModal.schedule") as string,
    dirty: scheduleEditable && dirty,
    canSave: valid && !saving,
    saving,
    save: async () => {
      setSaving(true);
      try {
        await onSaveSchedule(from, to);
      } finally {
        setSaving(false);
      }
    },
    discard: () => {
      setFrom(task.from);
      setTo(task.to);
    },
  });

  const publicLink = task.public_token
    ? `${getPublicAppUrl()}/tasks/public?token=${task.public_token}`
    : null;

  const copyPublicLink = async () => {
    if (!publicLink) return;
    try {
      await navigator.clipboard.writeText(publicLink);
      showSuccessToast(t("cleaningDetails.copied") as string);
    } catch {
      showErrorToast(t("bookingDetails.failedToCopy") as string);
    }
  };

  return (
    <header className={classes.header}>
      <div className={classes.headTop}>
        <div className={classes.avatar} aria-hidden>
          <TypeIcon size={20} stroke={1.9} />
        </div>
        <div className={classes.identity}>
          <h2 className={classes.name} title={task.property?.name || ""}>
            {task.property?.name || ""}
          </h2>
          <div className={classes.meta}>
            <span className={classes.channelPill}>
              <TypeIcon size={14} stroke={2} />
              {typeLabel}
            </span>
            {task.status && (
              <span className={classes.statusPill} data-status={task.status}>
                {STATUS_LABELS[task.status]}
              </span>
            )}
            {publicLink && (
              <button
                type="button"
                className={classes.codePill}
                onClick={copyPublicLink}
                title={t("taskModal.copyPublicLink") as string}
              >
                <IconLink size={13} stroke={2} />
                <span className={classes.codeLabel}>
                  {t("cleaningDetails.publicLink") as string}
                </span>
                <IconCopy size={13} stroke={2} />
              </button>
            )}
          </div>
        </div>
        <div className={classes.actions}>
          {canEdit && (
            <Menu position="bottom-end" withinPortal zIndex={350}>
              <Menu.Target>
                <button
                  type="button"
                  className={classes.menuBtn}
                  aria-label={t("cleaningDetails.taskOptions") as string}
                >
                  <IconDotsVertical size={18} stroke={2} />
                </button>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item
                  color="red"
                  leftSection={<IconTrash size={16} />}
                  onClick={onDelete}
                >
                  {t("cleaningDetails.deleteTask") as string}
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          )}
          <button
            type="button"
            className={classes.closeBtn}
            onClick={onClose}
            aria-label={t("common.close") as string}
          >
            <IconX size={18} stroke={2.2} />
          </button>
        </div>
      </div>

      {task.task_type && (
        <div className={classes.schedule}>
          <ScheduleEditor
            from={from}
            to={to}
            onFromChange={setFrom}
            onToChange={setTo}
            disabled={!scheduleEditable}
            startLabel={t("cleaningDetails.scheduleStart") as string}
            endLabel={t("cleaningDetails.scheduleEnd") as string}
            errorText={
              dirty && !valid
                ? (t("bookingDetails.error.task.invalid_schedule") as string)
                : undefined
            }
          />
        </div>
      )}
    </header>
  );
}
