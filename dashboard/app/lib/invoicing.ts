// Helpers shared by the invoicing screens (specs/invoicing.md).
import type { TFunction } from "i18next";
import { ApiClientError } from "~/lib/api-client";
import type { InvoiceRecipient, RecipientKind, TaxId } from "~/types/invoicing";

/** Download URL of an issued invoice's PDF, through the dashboard's authenticated API proxy. */
export function invoicePdfUrl(invoiceId: string): string {
  return `/api/v1/invoices/${invoiceId}/pdf`;
}

/** Opens a PDF returned by a preview endpoint in a new tab. */
export function openPdf(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  window.open(url, "_blank", "noopener");
  // Give the new tab time to load it before releasing the memory.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Localized message of an invoicing API error: `<namespace>.error.<code>`, else the fallback key. */
export function translateApiError(t: TFunction, err: unknown, fallbackKey: string): string {
  const code = err instanceof ApiClientError ? err.code : null;
  for (const namespace of ["invoices", "issuers", "bookingCharges"]) {
    const key = code ? `${namespace}.error.${code}` : null;
    if (key && t(key) !== key) return t(key) as string;
  }
  return t(fallbackKey) as string;
}

export const emptyRecipient: InvoiceRecipient = {
  kind: "person",
  name: "",
  tax_id: null,
  address: "",
  postal_code: "",
  city: "",
  country: "",
};

/** Trims a recipient and drops empty fields; null when nothing was entered. */
export function cleanRecipient(recipient: InvoiceRecipient | null | undefined): InvoiceRecipient | undefined {
  if (!recipient) return undefined;
  const text = (value?: string | null) => value?.trim() || undefined;
  const taxNumber = recipient.tax_id?.number?.trim();
  const taxId =
    recipient.tax_id && taxNumber
      ? { type: recipient.tax_id.type, number: taxNumber, country: recipient.tax_id.country || "ES" }
      : undefined;
  const cleaned: InvoiceRecipient = {
    // No person/company choice in the form: the tax ID decides.
    kind: inferRecipientKind(taxId),
    name: recipient.name.trim(),
    tax_id: taxId,
    address: text(recipient.address),
    postal_code: text(recipient.postal_code),
    city: text(recipient.city),
    province: text(recipient.province),
    country: text(recipient.country),
  };
  const blank =
    !cleaned.name && !cleaned.tax_id && !cleaned.address && !cleaned.postal_code && !cleaned.city && !cleaned.country;
  return blank ? undefined : cleaned;
}

const SPANISH_PERSON_NIF = /^(\d{8}|[XYZKLM]\d{7})[A-Z]$/;
const SPANISH_COMPANY_NIF = /^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/;
const EU_VAT_NUMBER = /^(AT|BE|BG|CY|CZ|DE|DK|EE|EL|ES|FI|FR|HR|HU|IE|IT|LT|LU|LV|MT|NL|PL|PT|RO|SE|SI|SK|XI)[0-9A-Z]{8,12}$/;

function compact(number: string): string {
  return number.toUpperCase().replace(/[\s.-]/g, "");
}

/** Type and country a typed tax ID clearly has (a Spanish NIF/NIE or an EU VAT number); {} otherwise. */
export function detectTaxId(number: string): Partial<TaxId> {
  const value = compact(number);
  if (SPANISH_PERSON_NIF.test(value) || SPANISH_COMPANY_NIF.test(value)) return { type: "nif", country: "ES" };
  const vat = value.match(EU_VAT_NUMBER);
  if (vat) {
    const prefix = vat[1];
    return { type: "vat_number", country: prefix === "EL" ? "GR" : prefix === "XI" ? "GB" : prefix };
  }
  return {};
}

/** A company when the tax ID is a Spanish company NIF (letter first) or a VAT number; else a person. */
export function inferRecipientKind(taxId: TaxId | null | undefined): RecipientKind {
  if (!taxId?.number) return "person";
  if (taxId.type === "vat_number") return "company";
  return taxId.type === "nif" && SPANISH_COMPANY_NIF.test(compact(taxId.number)) ? "company" : "person";
}
