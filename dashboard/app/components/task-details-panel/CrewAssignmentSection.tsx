import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text } from "@mantine/core";
import { CleanerSelect } from "~/components/cleaner-select";
import { EditableTextarea } from "~/components/editable-textarea";
import { UnsavedChangesBar } from "~/components/unsaved-changes-bar/unsaved-changes-bar";
import { useUnsavedEdit } from "~/components/booking-details-panel/unsaved-edits";
import type { PropertyMember } from "~/types/properties";
import classes from "~/components/details-drawer/details-drawer.module.css";

interface CrewAssignmentSectionProps {
  team: PropertyMember[];
  assignedTo: string | null;
  originalAssignedTo: string | null;
  notes: string;
  originalNotes: string;
  onAssignedToChange: (value: string | null) => void;
  onNotesChange: (value: string) => void;
  onSave: () => Promise<void>;
  canEdit: boolean;
  disabled?: boolean;
}

export function CrewAssignmentSection({
  team,
  assignedTo,
  originalAssignedTo,
  notes,
  originalNotes,
  onAssignedToChange,
  onNotesChange,
  onSave,
  canEdit,
  disabled,
}: CrewAssignmentSectionProps) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);

  const assignedDirty = assignedTo !== originalAssignedTo;
  const notesDirty = notes !== originalNotes;
  const dirty = canEdit && !disabled && (assignedDirty || notesDirty);
  // An assignee can't be cleared (the API ignores it), so that alone isn't savable.
  const canSave = !saving && (notesDirty || (assignedDirty && !!assignedTo));

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave();
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    onAssignedToChange(originalAssignedTo);
    onNotesChange(originalNotes);
  };

  // Inside the task modal the modal's single save bar takes over.
  const inModal = useUnsavedEdit("crew", {
    label: t("cleaningDetails.crewSection") as string,
    dirty,
    canSave,
    saving,
    save: handleSave,
    discard: handleCancel,
  });

  if (!canEdit) {
    return (
      <div className={classes.section}>
        <Text size="xs" c="dimmed" mb={4}>
          {t("cleaningDetails.notesForCrew") as string}
        </Text>
        <Text size="sm" c={notes ? "dark" : "dimmed"}>
          {notes || t("cleaningDetails.notesPlaceholder")}
        </Text>
      </div>
    );
  }

  return (
    <div className={classes.section}>
      <CleanerSelect
        team={team}
        value={assignedTo}
        label={t("cleaningDetails.assignedMember") as string}
        onChange={onAssignedToChange}
        disabled={disabled}
      />

      <EditableTextarea
        label={t("cleaningDetails.notesForCrew") as string}
        value={notes}
        edit
        placeholder={t("cleaningDetails.notesPlaceholder") as string}
        onChange={(e) => onNotesChange(e.currentTarget.value)}
        disabled={disabled}
        rows={6}
        style={{ marginTop: 14 }}
      />

      {dirty && !inModal && (
        <UnsavedChangesBar
          onCancel={handleCancel}
          onSave={handleSave}
          loading={saving}
          disabled={!canSave}
        />
      )}
    </div>
  );
}
