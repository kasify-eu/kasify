import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Select, TextInput, UnstyledButton } from "@mantine/core";
import { IconPencil } from "@tabler/icons-react";
import { countryOptions } from "~/lib/countries";
import { detectTaxId, inferRecipientKind } from "~/lib/invoicing";
import type { InvoiceRecipient, TaxIdType } from "~/types/invoicing";
import classes from "./invoicing.module.css";

const TAX_ID_TYPES: TaxIdType[] = ["nif", "vat_number", "passport", "national_id", "residence_certificate", "other"];

interface RecipientFieldsProps {
  value: InvoiceRecipient;
  onChange: (value: InvoiceRecipient) => void;
  disabled?: boolean;
}

/**
 * The invoice's recipient: name or company name, tax ID and address. There is no person/company
 * choice: a Spanish company NIF or an EU VAT number makes it a company, anything else a person.
 */
export function RecipientFields({ value, onChange, disabled }: RecipientFieldsProps) {
  const { t, i18n } = useTranslation();
  const countries = useMemo(() => countryOptions(i18n.language || "es"), [i18n.language]);
  const set = (patch: Partial<InvoiceRecipient>) => onChange({ ...value, ...patch });
  const taxId = value.tax_id ?? { type: "nif" as TaxIdType, number: "", country: "ES" };
  const setTaxId = (next: typeof taxId) => set({ tax_id: next, kind: inferRecipientKind(next) });

  return (
    <div className={classes.fields}>
      <TextInput
        label={t("invoices.recipient.nameOrCompany") as string}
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

interface RecipientSummaryProps {
  value: InvoiceRecipient;
  onEdit: () => void;
}

/**
 * The picked customer's data as they will appear on the invoice, read-only, with a button to open
 * the form: a registered guest's data rarely need changing.
 */
export function RecipientSummary({ value, onEdit }: RecipientSummaryProps) {
  const { t, i18n } = useTranslation();
  const countryName = useMemo(() => {
    if (!value.country) return null;
    try {
      return new Intl.DisplayNames([i18n.language || "es"], { type: "region" }).of(value.country) ?? value.country;
    } catch {
      return value.country;
    }
  }, [value.country, i18n.language]);
  const taxId = value.tax_id?.number
    ? `${t(`invoices.taxIdType.${value.tax_id.type}`) as string} ${value.tax_id.number}`
    : null;
  const place = [[value.postal_code, value.city].filter(Boolean).join(" "), value.province, countryName]
    .filter(Boolean)
    .join(", ");

  return (
    <div className={classes.recipientSummary}>
      <div className={classes.recipientSummaryText}>
        <strong>{value.name}</strong>
        <span className={taxId ? undefined : classes.recipientSummaryMissing}>
          {taxId ?? (t("invoices.source.noTaxId") as string)}
        </span>
        {value.address && <span>{value.address}</span>}
        {place && <span>{place}</span>}
      </div>
      <UnstyledButton className={classes.recipientSummaryEdit} onClick={onEdit}>
        <IconPencil size={14} />
        {t("invoices.recipient.edit") as string}
      </UnstyledButton>
    </div>
  );
}
