import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Select, TextInput } from "@mantine/core";
import { IconBuilding, IconUser } from "@tabler/icons-react";
import { ChoiceGroup } from "~/components/form-kit";
import { countryOptions } from "~/lib/countries";
import { detectTaxId, inferRecipientKind } from "~/lib/invoicing";
import type { GuestRecipient, InvoiceRecipient, RecipientKind, TaxIdType } from "~/types/invoicing";
import classes from "./invoicing.module.css";

const TAX_ID_TYPES: TaxIdType[] = ["nif", "vat_number", "passport", "national_id", "residence_certificate", "other"];
export const OTHER_CUSTOMER = "other";

interface RecipientFieldsProps {
  value: InvoiceRecipient;
  onChange: (value: InvoiceRecipient) => void;
  disabled?: boolean;
}

/**
 * The invoice's recipient: name, tax ID and address. Whether it's a company follows from the tax
 * ID (a Spanish company NIF or an EU VAT number); the owner can still change it.
 */
export function RecipientFields({ value, onChange, disabled }: RecipientFieldsProps) {
  const { t, i18n } = useTranslation();
  const countries = useMemo(() => countryOptions(i18n.language || "es"), [i18n.language]);
  const set = (patch: Partial<InvoiceRecipient>) => onChange({ ...value, ...patch });
  const taxId = value.tax_id ?? { type: "nif" as TaxIdType, number: "", country: "ES" };
  const setTaxId = (next: typeof taxId) => set({ tax_id: next, kind: inferRecipientKind(next) });

  return (
    <div className={classes.fields}>
      <ChoiceGroup
        label={t("invoices.recipient.kind") as string}
        value={value.kind}
        disabled={disabled}
        onChange={(kind) => set({ kind: kind as RecipientKind })}
        options={[
          { value: "person", label: t("invoices.recipient.kindPerson") as string, icon: <IconUser size={16} /> },
          { value: "company", label: t("invoices.recipient.kindCompany") as string, icon: <IconBuilding size={16} /> },
        ]}
        description={value.kind === "company" ? (t("invoices.recipient.isCompanyHelp") as string) : undefined}
      />
      <TextInput
        label={t(value.kind === "company" ? "invoices.recipient.companyName" : "invoices.recipient.nameOrCompany") as string}
        value={value.name}
        maxLength={200}
        disabled={disabled}
        onChange={(e) => set({ name: e.currentTarget.value })}
      />
      <div className={classes.taxIdRow}>
        <TextInput
          label={t("invoices.recipient.taxId") as string}
          value={taxId.number}
          maxLength={30}
          disabled={disabled}
          onChange={(e) => {
            const number = e.currentTarget.value;
            setTaxId({ ...taxId, ...detectTaxId(number), number });
          }}
        />
        <Select
          label={t("invoices.recipient.taxIdType") as string}
          value={taxId.type}
          disabled={disabled}
          allowDeselect={false}
          data={TAX_ID_TYPES.map((type) => ({ value: type, label: t(`invoices.taxIdType.${type}`) as string }))}
          onChange={(type) => setTaxId({ ...taxId, type: (type ?? "nif") as TaxIdType })}
        />
        <Select
          label={t("invoices.recipient.taxIdCountry") as string}
          value={taxId.country || null}
          searchable
          disabled={disabled}
          data={countries}
          onChange={(country) => setTaxId({ ...taxId, country: country ?? "" })}
        />
      </div>
      <TextInput
        label={t("invoices.recipient.address") as string}
        value={value.address ?? ""}
        maxLength={300}
        disabled={disabled}
        onChange={(e) => set({ address: e.currentTarget.value })}
      />
      <div className={classes.row3}>
        <TextInput
          label={t("invoices.recipient.postalCode") as string}
          value={value.postal_code ?? ""}
          maxLength={20}
          disabled={disabled}
          onChange={(e) => set({ postal_code: e.currentTarget.value })}
        />
        <TextInput
          label={t("invoices.recipient.city") as string}
          value={value.city ?? ""}
          maxLength={100}
          disabled={disabled}
          onChange={(e) => set({ city: e.currentTarget.value })}
        />
        <Select
          label={t("invoices.recipient.country") as string}
          value={value.country || null}
          searchable
          disabled={disabled}
          data={countries}
          onChange={(country) => set({ country: country ?? "" })}
        />
      </div>
    </div>
  );
}

interface RecipientPickerProps {
  guests: GuestRecipient[];
  // The picked guest id, or OTHER_CUSTOMER.
  selected: string;
  onSelect: (selected: string, recipient: InvoiceRecipient | null) => void;
}

/** "Bill to": one of the booking's registered guests, or another customer typed by hand. */
export function RecipientPicker({ guests, selected, onSelect }: RecipientPickerProps) {
  const { t } = useTranslation();
  const data = [
    ...guests.map((guest) => ({
      value: guest.guest_id,
      label: [guest.recipient.name, guest.recipient.tax_id?.number].filter(Boolean).join(" · "),
    })),
    { value: OTHER_CUSTOMER, label: t("invoices.recipient.otherCustomer") as string },
  ];
  return (
    <Select
      label={t("invoices.recipient.billTo") as string}
      description={guests.length === 0 ? (t("invoices.recipient.noGuests") as string) : undefined}
      value={selected}
      allowDeselect={false}
      data={data}
      onChange={(value) => {
        const next = value ?? OTHER_CUSTOMER;
        onSelect(next, guests.find((guest) => guest.guest_id === next)?.recipient ?? null);
      }}
    />
  );
}
