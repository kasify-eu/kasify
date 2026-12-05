import { useEffect, useRef, useState } from "react";
import { Box, Select, SimpleGrid, Stack, Textarea } from "@mantine/core";
import { DateTimePicker } from "@mantine/dates";
import { useTranslation } from "react-i18next";
import dayjs from "dayjs";
import "dayjs/locale/es";
import {
  IconBucketDroplet,
  IconChecklist,
  IconClock,
  IconPlant,
  IconSparkles,
  IconTool,
  IconUserCheck,
} from "@tabler/icons-react";
import { ChoiceGroup, FieldNote, FieldRow, FormSection } from "~/components/form-kit";
import { ApiClient, createApiConfig } from "~/lib/api-client";
import type { CrewMember } from "~/types/crew";

export type TaskFormValues = {
  propertyId: string | null;
  taskType: string | null;
  assignedTo: string | null;
  /** Mantine picker string, e.g. "2026-07-03 10:00:00". */
  from: string | null;
  to: string | null;
  notes: string;
};

export type PropertyOption = { id: string; name: string };

function pad(n: number): string {
  return n.toString().padStart(2, "0");
}

function pickerString(d: Date, hour: number, minute: number): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(hour)}:${pad(minute)}:00`;
}

/** Default from/to picker strings for a given day (defaults to today): 10:00 → 12:00. */
export function defaultTaskTimes(date: Date = new Date()): {
  from: string;
  to: string;
} {
  return { from: pickerString(date, 10, 0), to: pickerString(date, 12, 0) };
}

/** A fresh set of form values, optionally seeded with a day and property. */
export function emptyTaskFormValues(
  date: Date = new Date(),
  propertyId: string | null = null,
): TaskFormValues {
  const { from, to } = defaultTaskTimes(date);
  return {
    propertyId,
    taskType: "cleaning",
    assignedTo: null,
    from,
    to,
    notes: "",
  };
}

// "YYYY-MM-DD HH:mm:ss" (Mantine) → "YYYY-MM-DDTHH:mm:ss.000Z"
export function pickerToIso(value: string): string {
  const trimmed = value.length === 16 ? `${value}:00` : value;
  return `${trimmed.replace(" ", "T")}.000Z`;
}

export type TaskFormField = "propertyId" | "taskType" | "assignedTo" | "from" | "to";

/** DOM ids of the fields in the "sections" layout, for scroll-to-error. */
export const TASK_FIELD_IDS: Record<TaskFormField, string> = {
  propertyId: "task-form-property",
  taskType: "task-form-type",
  assignedTo: "task-form-assignee",
  from: "task-form-from",
  to: "task-form-to",
};

const PICKER_FORMAT = "YYYY-MM-DD HH:mm:ss";
const QUICK_DURATIONS_HOURS = [1, 2, 3, 4];

/** Minutes between two picker strings, or null when either is missing or invalid. */
export function taskDurationMinutes(from: string | null, to: string | null): number | null {
  if (!from || !to) return null;
  const a = dayjs(from, PICKER_FORMAT);
  const b = dayjs(to, PICKER_FORMAT);
  if (!a.isValid() || !b.isValid()) return null;
  return b.diff(a, "minute");
}

interface TaskFormFieldsProps {
  properties: PropertyOption[];
  values: TaskFormValues;
  onChange: (patch: Partial<TaskFormValues>) => void;
  /**
   * "plain" (default): a flat list of fields, used by the calendar's quick-create drawer.
   * "sections": form-kit cards with pill choices and quick durations, used by /tasks/new.
   */
  variant?: "plain" | "sections";
  /** Inline errors per field ("sections" layout). */
  errors?: Partial<Record<TaskFormField, string>>;
}

/**
 * Controlled task-creation form body, shared by the standalone `/tasks/new`
 * page and the calendar's quick-create modal. The parent owns `values`; this
 * component owns the per-property crew fetch and default-cleaner preselection.
 *
 * It renders named inputs (plus hidden inputs for the date pickers) so a server
 * `<Form>` action can read the values by name; clients that submit
 * programmatically (the modal) simply read `values` and ignore the names.
 */
export function TaskFormFields({
  properties,
  values,
  onChange,
  variant = "plain",
  errors = {},
}: TaskFormFieldsProps) {
  const { t, i18n } = useTranslation();
  const [crew, setCrew] = useState<CrewMember[]>([]);
  const [defaultCleanerId, setDefaultCleanerId] = useState<string | null>(null);
  const [crewLoading, setCrewLoading] = useState(false);

  const { propertyId, taskType, assignedTo } = values;

  // Keep the latest onChange without making it an effect dependency.
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // (Re)fetch crew whenever the property changes. The assignee is reset at the
  // source (the property Select's onChange), so this effect only fetches.
  useEffect(() => {
    setCrew([]);
    setDefaultCleanerId(null);
    if (!propertyId) return;

    let cancelled = false;
    setCrewLoading(true);
    const apiClient = ApiClient.createFromBrowser(createApiConfig());
    apiClient
      .getPropertyCrew(propertyId)
      .then((response) => {
        if (cancelled) return;
        setCrew(response.data.crew);
        setDefaultCleanerId(response.data.default_cleaner_id ?? null);
      })
      .catch(() => {
        if (!cancelled) setCrew([]);
      })
      .finally(() => {
        if (!cancelled) setCrewLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [propertyId]);

  // Pre-select the property's default cleaner for cleaning tasks, unless the
  // user has already picked someone. The field stays editable and required.
  useEffect(() => {
    if (assignedTo) return;
    if (taskType !== "cleaning") return;
    if (!defaultCleanerId) return;
    if (!crew.some((member) => member.id === defaultCleanerId)) return;
    onChangeRef.current({ assignedTo: defaultCleanerId });
  }, [assignedTo, taskType, defaultCleanerId, crew]);

  const propertyOptions = properties.map((p) => ({ value: p.id, label: p.name }));

  const crewOptions = crew.map((member) => {
    const fullName = `${member.name} ${member.last_name}`.trim();
    const serviceLabel = member.service
      ? t(`tasks.type.${member.service}`, { defaultValue: member.service })
      : null;
    return {
      value: member.id,
      label: serviceLabel ? `${fullName} · ${serviceLabel}` : fullName,
    };
  });

  const assigneePlaceholder = !propertyId
    ? t("tasksNew.fieldAssigneeSelectPropertyFirst")
    : crewLoading
      ? t("tasksNew.fieldAssigneeLoading")
      : t("tasksNew.fieldAssigneePlaceholder");

  if (variant === "sections") {
    const lang = i18n.language?.startsWith("es") ? "es" : "en";
    const duration = taskDurationMinutes(values.from, values.to);
    const typeOptions = [
      { value: "cleaning", label: t("tasks.type.cleaning"), icon: <IconSparkles size={18} stroke={1.75} /> },
      { value: "maintenance", label: t("tasks.type.maintenance"), icon: <IconTool size={18} stroke={1.75} /> },
      { value: "pool", label: t("tasks.type.pool"), icon: <IconBucketDroplet size={18} stroke={1.75} /> },
      { value: "gardening", label: t("tasks.type.gardening"), icon: <IconPlant size={18} stroke={1.75} /> },
    ];
    const durationValue =
      duration !== null && duration % 60 === 0 && QUICK_DURATIONS_HOURS.includes(duration / 60)
        ? String(duration / 60)
        : "";
    const pickerStyles = { input: { height: 44, minHeight: 44 } } as const;

    return (
      <>
        <FormSection
          icon={IconChecklist}
          title={t("tasksNew.sectionWhat")}
          description={t("tasksNew.sectionWhatDescription")}
        >
          <div id={TASK_FIELD_IDS.taskType} tabIndex={-1}>
            <ChoiceGroup
              label={t("tasksNew.fieldType")}
              name="taskType"
              value={taskType ?? ""}
              onChange={(value) => onChange({ taskType: value })}
              options={typeOptions}
            />
            {errors.taskType && <p className="mt-1.5 text-[12.5px] text-red-600">{errors.taskType}</p>}
          </div>

          <Select
            id={TASK_FIELD_IDS.propertyId}
            label={t("tasksNew.fieldProperty")}
            placeholder={t("tasksNew.fieldPropertyPlaceholder")}
            data={propertyOptions}
            value={propertyId}
            onChange={(value) => onChange({ propertyId: value, assignedTo: null })}
            required
            searchable
            allowDeselect={false}
            name="propertyId"
            error={errors.propertyId}
          />
        </FormSection>

        <FormSection
          icon={IconClock}
          title={t("tasksNew.sectionWhen")}
          description={t("tasksNew.sectionWhenDescription")}
        >
          <Stack gap={10}>
            <FieldRow>
              <Box>
                <DateTimePicker
                  id={TASK_FIELD_IDS.from}
                  label={t("tasksNew.fieldStartTime")}
                  value={values.from}
                  onChange={(value) => {
                    // Keep the same duration when the start moves.
                    if (value && duration !== null && duration > 0) {
                      const end = dayjs(value, PICKER_FORMAT).add(duration, "minute").format(PICKER_FORMAT);
                      onChange({ from: value, to: end });
                    } else {
                      onChange({ from: value });
                    }
                  }}
                  valueFormat="D MMM YYYY · HH:mm"
                  locale={lang}
                  leftSection={<IconClock size={18} stroke={1.5} />}
                  styles={pickerStyles}
                  required
                  error={errors.from}
                />
                <input type="hidden" name="from" value={values.from ?? ""} />
              </Box>
              <Box>
                <DateTimePicker
                  id={TASK_FIELD_IDS.to}
                  label={t("tasksNew.fieldEndTime")}
                  value={values.to}
                  onChange={(value) => onChange({ to: value })}
                  valueFormat="D MMM YYYY · HH:mm"
                  locale={lang}
                  leftSection={<IconClock size={18} stroke={1.5} />}
                  styles={pickerStyles}
                  minDate={values.from ? dayjs(values.from, PICKER_FORMAT).format("YYYY-MM-DD") : undefined}
                  required
                  error={errors.to}
                />
                <input type="hidden" name="to" value={values.to ?? ""} />
              </Box>
            </FieldRow>
            {duration !== null && duration > 0 && (
              <FieldNote>
                <IconClock size={14} stroke={2} />
                {duration % 60 === 0
                  ? t("tasksNew.durationHours", { count: duration / 60 })
                  : t("tasksNew.duration", {
                      hours: Math.floor(duration / 60),
                      minutes: duration % 60,
                    })}
              </FieldNote>
            )}
          </Stack>

          <ChoiceGroup
            label={t("tasksNew.fieldQuickDuration")}
            value={durationValue}
            onChange={(hours) => {
              if (!values.from) return;
              const end = dayjs(values.from, PICKER_FORMAT).add(Number(hours), "hour").format(PICKER_FORMAT);
              onChange({ to: end });
            }}
            options={QUICK_DURATIONS_HOURS.map((h) => ({
              value: String(h),
              label: t("tasksNew.hours", { count: h }),
            }))}
            disabled={!values.from}
          />
        </FormSection>

        <FormSection
          icon={IconUserCheck}
          title={t("tasksNew.sectionWho")}
          description={
            taskType === "cleaning"
              ? t("tasksNew.sectionWhoCleaningDescription")
              : t("tasksNew.sectionWhoDescription")
          }
        >
          <Select
            id={TASK_FIELD_IDS.assignedTo}
            label={t("tasksNew.fieldAssignee")}
            placeholder={assigneePlaceholder}
            data={crewOptions}
            value={assignedTo}
            onChange={(value) => onChange({ assignedTo: value })}
            required
            searchable
            name="assignedTo"
            disabled={!propertyId || crewLoading}
            nothingFoundMessage={t("tasksNew.fieldAssigneeEmpty")}
            error={errors.assignedTo}
          />

          <Textarea
            label={t("tasksNew.fieldNotes")}
            placeholder={t("tasksNew.fieldNotesPlaceholder")}
            name="notes"
            value={values.notes}
            onChange={(e) => onChange({ notes: e.currentTarget.value })}
            minRows={3}
            autosize
          />
        </FormSection>
      </>
    );
  }

  return (
    <>
      <Select
        label={t("tasksNew.fieldProperty")}
        placeholder={t("tasksNew.fieldPropertyPlaceholder")}
        data={propertyOptions}
        value={propertyId}
        onChange={(value) => onChange({ propertyId: value, assignedTo: null })}
        required
        searchable
        name="propertyId"
      />

      <Select
        label={t("tasksNew.fieldType")}
        placeholder={t("tasksNew.fieldTypePlaceholder")}
        data={[
          { value: "cleaning", label: t("tasks.type.cleaning") },
          { value: "maintenance", label: t("tasks.type.maintenance") },
          { value: "pool", label: t("tasks.type.pool") },
          { value: "gardening", label: t("tasks.type.gardening") },
        ]}
        value={taskType}
        onChange={(value) => onChange({ taskType: value })}
        required
        name="taskType"
      />

      <Select
        label={t("tasksNew.fieldAssignee")}
        placeholder={assigneePlaceholder}
        data={crewOptions}
        value={assignedTo}
        onChange={(value) => onChange({ assignedTo: value })}
        required
        searchable
        name="assignedTo"
        disabled={!propertyId || crewLoading}
        nothingFoundMessage={t("tasksNew.fieldAssigneeEmpty")}
      />

      <SimpleGrid cols={2} spacing="md">
        <Box>
          <DateTimePicker
            label={t("tasksNew.fieldStartTime")}
            value={values.from}
            onChange={(value) => onChange({ from: value })}
            valueFormat="MMM D, YYYY HH:mm"
            required
          />
          <input type="hidden" name="from" value={values.from ?? ""} />
        </Box>
        <Box>
          <DateTimePicker
            label={t("tasksNew.fieldEndTime")}
            value={values.to}
            onChange={(value) => onChange({ to: value })}
            valueFormat="MMM D, YYYY HH:mm"
            required
          />
          <input type="hidden" name="to" value={values.to ?? ""} />
        </Box>
      </SimpleGrid>

      <Textarea
        label={t("tasksNew.fieldNotes")}
        placeholder={t("tasksNew.fieldNotesPlaceholder")}
        name="notes"
        value={values.notes}
        onChange={(e) => onChange({ notes: e.currentTarget.value })}
        minRows={3}
      />
    </>
  );
}
