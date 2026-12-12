import { useState } from "react";
import { useTranslation } from "react-i18next";
import { EditableTextarea } from "~/components/editable-textarea";
import { UnsavedChangesBar } from "~/components/unsaved-changes-bar/unsaved-changes-bar";
import { useUnsavedEdit } from "~/components/booking-details-panel/unsaved-edits";
import classes from "~/components/details-drawer/details-drawer.module.css";

interface CheckoutReportSectionProps {
  notes: string;
  originalNotes: string;
  onChange: (value: string) => void;
  onSave: () => Promise<void>;
  disabled?: boolean;
  taskType?: string;
}

export function CheckoutReportSection({
  notes,
  originalNotes,
  onChange,
  onSave,
  disabled,
  taskType,
}: CheckoutReportSectionProps) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);

  const dirty = !disabled && notes !== originalNotes;

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave();
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    onChange(originalNotes);
  };

  // Inside the task modal the modal's single save bar takes over.
  const inModal = useUnsavedEdit("report", {
    label: t("cleaningDetails.checkoutReport") as string,
    dirty,
    canSave: !saving,
    saving,
    save: handleSave,
    discard: handleCancel,
  });

  const placeholder =
    taskType === "maintenance"
      ? (t("cleaningDetails.checkoutReportPlaceholderMaintenance") as string)
      : (t("cleaningDetails.checkoutReportPlaceholder") as string);

  return (
    <div className={classes.section}>
      <EditableTextarea
        label={t("cleaningDetails.notesOnCondition") as string}
        value={notes}
        edit
        placeholder={placeholder}
        onChange={(e) => onChange(e.currentTarget.value)}
        disabled={disabled}
        rows={6}
      />
      {dirty && !inModal && (
        <UnsavedChangesBar
          onCancel={handleCancel}
          onSave={handleSave}
          loading={saving}
        />
      )}
    </div>
  );
}
