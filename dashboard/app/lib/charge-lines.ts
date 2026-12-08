// Editable charge lines (quantity × unit price), shared by the booking panel's charges and the
// invoice screen (specs/booking-charges.md CHG-002). The API takes the unit price as entered and
// whether it includes VAT; it works out base, VAT and total.
import { centsToInput, parseAmountToCents } from "~/lib/money";
import type {
  BookingChargeLine,
  BookingChargeLineRequest,
  BookingLineType,
  TaxCategory,
  TaxExemptionReason,
} from "~/types/booking-charges";
import type { InvoiceLine } from "~/types/invoicing";

export const MAX_QUANTITY = 9999;

export const EXTRA_CATEGORIES: TaxCategory[] = [
  "standard",
  "food_and_beverage",
  "passenger_transport",
  "accommodation_and_services",
];
export const EXEMPTION_REASONS: TaxExemptionReason[] = ["long_stay", "before_reform", "habitual_residence", "other"];

/** "auto" lets Kasify decide; the rest are the owner's choice (sent as `treatment` + `exemption_reason`). */
export type TreatmentChoice = "auto" | "taxable" | `exempt:${TaxExemptionReason}`;

export interface DraftLine {
  key: number;
  type: BookingLineType;
  quantity: string;
  // The unit price as typed: VAT included, or VAT to add on top.
  unitPrice: string;
  priceIncludesTax: boolean;
  description: string;
  taxCategory: TaxCategory | null;
  treatment: TreatmentChoice;
}

let nextKey = 1;

/**
 * How a new line's price is entered by default: channels (Airbnb, Booking…) give prices with VAT
 * included; direct bookings are usually priced before VAT.
 */
export function defaultPriceIncludesTax(channel: string | null | undefined): boolean {
  return (channel ?? "").toLowerCase() !== "direct";
}

export function newDraftLine(type: BookingLineType, priceIncludesTax = true): DraftLine {
  return {
    key: nextKey++,
    type,
    quantity: "1",
    unitPrice: "",
    priceIncludesTax,
    description: "",
    taxCategory: type === "extra" ? "standard" : null,
    treatment: "auto",
  };
}

function choiceOf(line: BookingChargeLine | InvoiceLine, overridden: boolean): TreatmentChoice {
  if (!overridden) return "auto";
  if (line.treatment === "taxable") return "taxable";
  return `exempt:${line.exemption_reason ?? "other"}`;
}

/**
 * Draft lines from saved charge lines or invoice lines. Invoice lines don't say whether the owner
 * chose the treatment, so [keepTreatment] sends it back as chosen (a rectification keeps it).
 */
export function draftLinesFrom(
  lines: (BookingChargeLine | InvoiceLine)[],
  language: string,
  keepTreatment = false,
): DraftLine[] {
  return lines.map((line) => {
    const quantity = line.quantity || 1;
    const overridden = keepTreatment || ("overridden" in line && line.overridden);
    return {
      key: nextKey++,
      type: line.type,
      quantity: String(quantity),
      unitPrice: centsToInput(Math.abs(line.unit_price_cents), language),
      priceIncludesTax: line.price_includes_tax,
      description: line.description ?? "",
      taxCategory: line.type === "extra" ? line.tax_category : null,
      treatment: choiceOf(line, overridden),
    };
  });
}

/** The quantity typed, or null when it isn't a whole number in 1..9999. */
export function parseQuantity(input: string): number | null {
  const value = input.trim();
  if (!/^\d{1,4}$/.test(value)) return null;
  const quantity = Number(value);
  return quantity >= 1 && quantity <= MAX_QUANTITY ? quantity : null;
}

/**
 * Quantity × unit price in cents, or null while one of them is invalid: the line total when the
 * price includes VAT, its base when VAT goes on top (only the API knows the rate).
 */
export function lineEnteredCents(line: DraftLine): number | null {
  const quantity = parseQuantity(line.quantity);
  const unit = parseAmountToCents(line.unitPrice);
  return quantity === null || unit === null ? null : quantity * unit;
}

/** The request lines for drafts, or null while one is invalid. */
export function lineRequestsFrom(lines: DraftLine[]): BookingChargeLineRequest[] | null {
  const requests: BookingChargeLineRequest[] = [];
  for (const line of lines) {
    const quantity = parseQuantity(line.quantity);
    const unit = parseAmountToCents(line.unitPrice);
    if (quantity === null || unit === null) return null;
    const request: BookingChargeLineRequest = {
      type: line.type,
      unit_price_cents: unit,
      price_includes_tax: line.priceIncludesTax,
    };
    if (quantity !== 1) request.quantity = quantity;
    if (line.type === "extra") {
      request.description = line.description.trim();
      if (line.taxCategory) request.tax_category = line.taxCategory;
    }
    if (line.treatment === "taxable") {
      request.treatment = "taxable";
    } else if (line.treatment.startsWith("exempt:")) {
      request.treatment = "exempt";
      request.exemption_reason = line.treatment.slice("exempt:".length) as TaxExemptionReason;
    }
    requests.push(request);
  }
  return requests;
}

/** A line's label: its description on extras, else the localized type. */
export function lineLabel(
  line: { type: BookingLineType; description?: string | null },
  t: (key: string) => string,
): string {
  return line.type === "extra" && line.description ? line.description : t(`bookingCharges.type.${line.type}`);
}
