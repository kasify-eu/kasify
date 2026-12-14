// Issuers and invoices (specs/invoicing.md). Mirrors api model/api/Invoicing.kt, InvoiceParties.kt
// and requests/InvoicingRequests.kt. Amounts are integer cents; countries are ISO alpha-2 codes.
import type {
  BookingChargesRequest,
  BookingLineType,
  TaxCategory,
  TaxExemptionReason,
  TaxRegime,
  TaxSummaryEntry,
  TaxTreatment,
} from "~/types/booking-charges";
import type { BookingChannel } from "~/types/bookings";

export type IssuerType = "individual" | "company" | "community";
export type IssuerWarning = "verifactu_check";

export type Issuer = {
  id: string;
  type: IssuerType;
  legal_name: string;
  tax_id: string;
  vat_number?: string | null;
  address: string;
  postal_code: string;
  city: string;
  province?: string | null;
  // Spanish addresses: province and municipality ids of the geo tables.
  province_id?: string | null;
  city_id?: string | null;
  country: string;
  tax_regime: TaxRegime;
  email?: string | null;
  phone?: string | null;
  footer_text?: string | null;
  is_default: boolean;
  archived: boolean;
  invoice_count: number;
  // True once it has invoices: the tax ID can't change any more.
  tax_id_locked: boolean;
  warnings: IssuerWarning[];
  created_at: string;
  updated_at: string;
};

export type IssuersResponse = { issuers: Issuer[] };

export type IssuerRequest = {
  legal_name: string;
  tax_id: string;
  vat_number?: string;
  address: string;
  postal_code: string;
  // Spain: province_id and city_id; elsewhere: city (and optionally province) as text.
  city?: string;
  province?: string;
  province_id?: string;
  city_id?: string;
  country: string;
  email?: string;
  phone?: string;
  footer_text?: string;
  is_default?: boolean;
};

// Omitted fields are left unchanged; "" clears an optional text field.
export type IssuerPatch = Partial<IssuerRequest> & { archived?: boolean };

export type TaxIdType = "nif" | "vat_number" | "passport" | "national_id" | "residence_certificate" | "other";
export type RecipientKind = "person" | "company";

export type TaxId = { type: TaxIdType; number: string; country: string };

export type InvoiceRecipient = {
  kind: RecipientKind;
  name: string;
  tax_id?: TaxId | null;
  address?: string | null;
  postal_code?: string | null;
  city?: string | null;
  province?: string | null;
  country?: string | null;
};

export type InvoiceIssuerSnapshot = {
  type: IssuerType;
  legal_name: string;
  tax_id: string;
  vat_number?: string | null;
  address: string;
  postal_code: string;
  city: string;
  province?: string | null;
  country: string;
  country_name_es: string;
  country_name_en: string;
  email?: string | null;
  phone?: string | null;
  footer_text?: string | null;
};

export type InvoiceBookingSnapshot = {
  property_name: string;
  property_address: string;
  property_postal_code: string;
  property_city: string;
  tourist_license_number?: string | null;
  check_in: string;
  check_out: string;
  nights: number;
  channel: BookingChannel;
  channel_reference: string;
};

export type InvoiceKind = "invoice" | "rectifying";
export type InvoiceType = "complete" | "simplified";
export type RectificationReason = "booking_cancelled" | "amounts_changed" | "recipient_changed" | "other";
export type InvoiceLineSource = "original" | "cancelled" | "new";

export type InvoiceLine = {
  position: number;
  source: InvoiceLineSource;
  type: BookingLineType;
  description?: string | null;
  // The line total, tax included.
  amount_cents: number;
  // As entered: quantity × unit_price_cents is amount_cents when price_includes_tax, else base_cents.
  quantity: number;
  unit_price_cents: number;
  price_includes_tax: boolean;
  treatment: TaxTreatment;
  exemption_reason?: TaxExemptionReason | null;
  tax_category: TaxCategory;
  tax_regime?: TaxRegime | null;
  tax_rate: string;
  base_cents: number;
  tax_cents: number;
};

export type InvoiceRef = {
  id: string;
  full_number: string;
  issue_date: string;
  rectification_reason?: RectificationReason | null;
};

export type Invoice = {
  id: string;
  full_number: string;
  kind: InvoiceKind;
  type: InvoiceType;
  issue_date: string;
  operation_date: string;
  issued_at: string;
  booking_id: string;
  property_id: string;
  issuer_id: string;
  currency: string;
  base_cents: number;
  tax_cents: number;
  total_cents: number;
  tax_summary: TaxSummaryEntry[];
  issuer: InvoiceIssuerSnapshot;
  recipient?: InvoiceRecipient | null;
  booking: InvoiceBookingSnapshot;
  lines: InvoiceLine[];
  notes?: string | null;
  exemption_note?: string | null;
  rectification_reason?: RectificationReason | null;
  rectification_note?: string | null;
  // The invoice this one rectifies (rectifying invoices only).
  rectifies?: InvoiceRef | null;
  // Rectifying invoices of this one, oldest first (original invoices only).
  rectified_by: InvoiceRef[];
  // Every time it was emailed, oldest first (INV-011).
  emails: InvoiceEmail[];
};

export type InvoiceEmailStatus = "sending" | "sent" | "failed";
export type EmailLocale = "es" | "en";

/** An invoice emailed to someone (INV-011). */
export type InvoiceEmail = {
  id: string;
  email: string;
  locale: EmailLocale;
  status: InvoiceEmailStatus;
  created_at: string;
};

export type SendInvoiceEmailRequest = { email: string; locale?: EmailLocale };

/** The guest's answer at check-in to "who should the invoice be made out to?" (INV-010). */
// guest: the guest who answered; other: another person or a company, typed by the guest.
export type InvoiceRequestChoice = "guest" | "other";

export type CheckinInvoiceRequest = {
  choice: InvoiceRequestChoice;
  // The guest who answered, for `guest`.
  guest_id?: string | null;
  // Typed by the guest, for `person` and `company`.
  recipient?: InvoiceRecipient | null;
  email?: string | null;
  created_at: string;
};

export type InvoiceSummary = {
  id: string;
  full_number: string;
  kind: InvoiceKind;
  type: InvoiceType;
  issue_date: string;
  booking_id: string;
  property_id: string;
  property_name: string;
  issuer_id: string;
  issuer_name: string;
  recipient_name?: string | null;
  currency: string;
  base_cents: number;
  tax_cents: number;
  total_cents: number;
  rectification_reason?: RectificationReason | null;
  rectifies_invoice_id?: string | null;
};

export type InvoicesPage = {
  invoices: InvoiceSummary[];
  page?: number | null;
  size?: number | null;
  total?: number | null;
};

export type BookingInvoicesResponse = {
  invoices: Invoice[];
  // Where to email the invoices: the check-in address, else the first guest's, else the booking's.
  suggested_email?: string | null;
};

export type InvoiceBlocker = "no_issuer" | "no_charges" | "owner_stay" | "already_issued" | "zero_total";
export type InvoiceWarning =
  | "recipient_tax_id_missing"
  | "recipient_incomplete"
  | "booking_cancelled"
  | "tourist_license_missing"
  | "exemption_note_required";

export type GuestRecipient = { guest_id: string; recipient: InvoiceRecipient };

export type InvoiceProposal = {
  can_issue: boolean;
  blocking: InvoiceBlocker[];
  warnings: InvoiceWarning[];
  issuer?: Issuer | null;
  // Chosen automatically: complete over 400 € or with recipient data, else simplified.
  type: InvoiceType;
  // True when the total requires a complete invoice (over 400 €).
  complete_required: boolean;
  // Proposed from the booking's first registered guest (else its principal guest); the owner reviews it.
  recipient?: InvoiceRecipient | null;
  // Every registered guest of the booking as a recipient, for the owner to pick from.
  guests: GuestRecipient[];
  issue_date: string;
  operation_date?: string | null;
  currency: string;
  base_cents: number;
  tax_cents: number;
  total_cents: number;
  tax_summary: TaxSummaryEntry[];
  lines: InvoiceLine[];
  invoices: InvoiceSummary[];
  // What the guest answered at check-in about the invoice, if asked.
  checkin_request?: CheckinInvoiceRequest | null;
  // Where to email the invoice.
  suggested_email?: string | null;
};

export type IssueInvoiceRequest = {
  type?: InvoiceType;
  recipient?: InvoiceRecipient;
  notes?: string;
  exemption_note?: string;
  // The booking's charges as edited on the invoice screen; issuing saves them, locked.
  charges?: BookingChargesRequest;
};

export type RectifyInvoiceRequest = {
  reason: RectificationReason;
  // Required for `other`.
  note?: string;
  // Corrected charges, for `amounts_changed` (optional for `other`).
  charges?: BookingChargesRequest;
  // Corrected recipient, for `recipient_changed`.
  recipient?: InvoiceRecipient;
  notes?: string;
  exemption_note?: string;
};

export type InvoiceFilters = {
  issuerId?: string;
  propertyId?: string;
  from?: string;
  to?: string;
  kind?: InvoiceKind;
  query?: string;
  page?: number;
  size?: number;
};
