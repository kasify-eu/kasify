import { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Grid } from "@mantine/core";
import { EditableTextarea } from "~/components/editable-textarea";
import { NumberStepper } from "~/components/number-stepper/number-stepper";
import { UnsavedChangesBar } from "~/components/unsaved-changes-bar/unsaved-changes-bar";
import { useUnsavedEdit } from "./unsaved-edits";
import classes from "~/components/details-drawer/details-drawer.module.css";
import { PAYMENT_TYPES, type PaymentType } from "~/types/bookings";
import { ReadOnlyField } from "./ReadOnlyField";
import { paymentTypeLabel } from "~/lib/payment-types";

interface GuestFormData {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  adults: number;
  children: number;
  infants: number;
  paymentType: PaymentType;
  specialRequests: string;
}

interface GuestDetailsFormProps {
  initialData: GuestFormData;
  onSave: (data: GuestFormData) => Promise<void>;
  loading?: boolean;
  canEdit?: boolean;
  showFirstName?: boolean;
  showLastName?: boolean;
  contactRequired?: boolean;
  /** Owner stays have no cost: their payment type is always "none" and can't be changed. */
  paymentTypeLocked?: boolean;
  /** False when the API left the field out for this role (staff, contractors). */
  showContact?: boolean;
  showPaymentType?: boolean;
}

export function GuestDetailsForm({
  initialData,
  onSave,
  loading = false,
  canEdit = true,
  showFirstName = true,
  showLastName = true,
  contactRequired = false,
  paymentTypeLocked = false,
  showContact = true,
  showPaymentType = true,
}: GuestDetailsFormProps) {
  const { t } = useTranslation();
  const [formData, setFormData] = useState(initialData);

  useEffect(() => {
    setFormData(initialData);
  }, [initialData]);

  const dirty = useMemo(() => {
    return (
      formData.firstName !== initialData.firstName ||
      formData.lastName !== initialData.lastName ||
      formData.email !== initialData.email ||
      formData.phone !== initialData.phone ||
      formData.adults !== initialData.adults ||
      formData.children !== initialData.children ||
      formData.infants !== initialData.infants ||
      formData.paymentType !== initialData.paymentType ||
      formData.specialRequests !== initialData.specialRequests
    );
  }, [formData, initialData]);

  // SES Hospedajes (Reserva de Hospedaje) requires the titular to have at least one contact, but RH
  // is only filed for direct bookings — so only enforce it there ([contactRequired]). OTA channels
  // (Airbnb, Booking, …) self-file with SES and must stay editable without a phone or email.
  const contactMissing =
    contactRequired &&
    formData.email.trim() === "" &&
    formData.phone.trim() === "";

  const handleSave = async () => {
    await onSave(formData);
  };

  const handleCancel = () => {
    setFormData(initialData);
  };

  // Inside the booking modal the modal's single save bar takes over.
  const inModal = useUnsavedEdit("booking", {
    label: t("bookingModal.section.booking") as string,
    dirty: canEdit && dirty,
    canSave: !contactMissing && !loading,
    saving: loading,
    save: handleSave,
    discard: handleCancel,
  });

  return (
    <div className={classes.section}>

      <Grid gutter={{ base: 14, sm: 20 }}>
        {showFirstName && (
          <Grid.Col span={6}>
            <div className={classes.field}>
              <label className={classes.fieldLabel}>{t("bookingDetails.guestFirstName") as string}</label>
              <input
                className={classes.fieldInput}
                value={formData.firstName}
                disabled={!canEdit}
                placeholder={canEdit ? (t("bookingDetails.enterFirstName") as string) : "—"}
                onChange={(e) => {
                  const value = e.currentTarget.value;
                  setFormData((prev) => ({ ...prev, firstName: value }));
                }}
              />
            </div>
          </Grid.Col>
        )}
        {showLastName && (
          <Grid.Col span={6}>
            <div className={classes.field}>
              <label className={classes.fieldLabel}>{t("bookingDetails.guestLastName") as string}</label>
              <input
                className={classes.fieldInput}
                value={formData.lastName}
                disabled={!canEdit}
                placeholder={canEdit ? (t("bookingDetails.enterLastName") as string) : "—"}
                onChange={(e) => {
                  const value = e.currentTarget.value;
                  setFormData((prev) => ({ ...prev, lastName: value }));
                }}
              />
            </div>
          </Grid.Col>
        )}
      </Grid>

      {showContact && (
      <Grid gutter={{ base: 14, sm: 20 }} mt={14}>
        <Grid.Col span={6}>
          <div className={classes.field}>
            <label className={classes.fieldLabel}>{t("bookingDetails.guestEmail") as string}</label>
            <input
              className={classes.fieldInput}
              type="email"
              value={formData.email}
              disabled={!canEdit}
              placeholder={canEdit ? (t("bookingDetails.enterEmail") as string) : "—"}
              onChange={(e) => {
                const value = e.currentTarget.value;
                setFormData((prev) => ({ ...prev, email: value }));
              }}
            />
          </div>
        </Grid.Col>
        <Grid.Col span={6}>
          <div className={classes.field}>
            <label className={classes.fieldLabel}>{t("bookingDetails.guestPhone") as string}</label>
            <input
              className={classes.fieldInput}
              type="tel"
              maxLength={20}
              value={formData.phone}
              disabled={!canEdit}
              placeholder={canEdit ? (t("bookingDetails.enterPhone") as string) : "—"}
              onChange={(e) => {
                const value = e.currentTarget.value;
                setFormData((prev) => ({ ...prev, phone: value }));
              }}
            />
          </div>
        </Grid.Col>
      </Grid>
      )}

      <Grid gutter={10} mt={14}>
        <Grid.Col span={4}>
          <NumberStepper
            label={t("bookingDetails.adults") as string}
            value={formData.adults}
            disabled={!canEdit}
            onChange={(v) => setFormData((prev) => ({ ...prev, adults: v }))}
          />
        </Grid.Col>
        <Grid.Col span={4}>
          <NumberStepper
            label={t("bookingDetails.children") as string}
            value={formData.children}
            disabled={!canEdit}
            onChange={(v) => setFormData((prev) => ({ ...prev, children: v }))}
          />
        </Grid.Col>
        <Grid.Col span={4}>
          <NumberStepper
            label={t("bookingDetails.infants") as string}
            value={formData.infants}
            disabled={!canEdit}
            onChange={(v) => setFormData((prev) => ({ ...prev, infants: v }))}
          />
        </Grid.Col>
      </Grid>

      {showPaymentType && (
      <Grid gutter={{ base: 14, sm: 20 }} mt={14}>
        <Grid.Col span={6}>
          <div className={classes.field}>
            <label className={classes.fieldLabel}>{t("bookingDetails.paymentType") as string}</label>
            <select
              className={classes.fieldInput}
              value={formData.paymentType}
              disabled={!canEdit || paymentTypeLocked}
              onChange={(e) => {
                const value = e.currentTarget.value as PaymentType;
                setFormData((prev) => ({ ...prev, paymentType: value }));
              }}
            >
              {PAYMENT_TYPES.map((value) => (
                <option key={value} value={value}>
                  {paymentTypeLabel(t, value)}
                </option>
              ))}
            </select>
          </div>
        </Grid.Col>
      </Grid>
      )}

      {!canEdit ? (
        <div style={{ marginTop: "14px" }}>
          <ReadOnlyField label={t("bookingDetails.specialRequests") as string} multiline>
            {formData.specialRequests || "—"}
          </ReadOnlyField>
        </div>
      ) : (
      <EditableTextarea
          label={t("bookingDetails.specialRequests") as string}
          value={formData.specialRequests}
          edit={canEdit}
          placeholder={t("bookingDetails.enterSpecialRequests") as string}
          onChange={(e) => {
            const value = e.currentTarget.value;
            setFormData((prev) => ({ ...prev, specialRequests: value }));
          }}
          style={{ marginTop: '14px' }}
      />
      )}

      {canEdit && dirty && !inModal && (
        <UnsavedChangesBar
          onCancel={handleCancel}
          onSave={handleSave}
          loading={loading}
          disabled={contactMissing}
        />
      )}
    </div>
  );
}
