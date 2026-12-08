// Booking charges and their VAT (specs/booking-charges.md). Mirrors api model/api/BookingCharges.kt,
// TaxRate.kt and RevenueReport.kt. Amounts are integer cents; rates are strings with two decimals.

export type BookingLineType = "stay" | "stay_cleaning" | "tourist_tax" | "extra";

export type TaxCategory =
  | "accommodation_and_services"
  | "food_and_beverage"
  | "passenger_transport"
  | "standard";

export type TaxTreatment = "taxable" | "exempt";

export type TaxExemptionReason = "long_stay" | "before_reform" | "habitual_residence" | "other";

export type TaxRegime = "iva" | "igic" | "ipsi" | "vat";

export type BookingChargesWarning = "hotel_services_suggested" | "stay_cleaning_without_hotel_services";

export type BookingChargeLine = {
  position: number;
  type: BookingLineType;
  // Only set on `extra` lines; clients render a localized default for the others.
  description?: string | null;
  // The line total, tax included.
  amount_cents: number;
  // As entered: quantity × unit_price_cents is amount_cents when price_includes_tax, else base_cents.
  quantity: number;
  unit_price_cents: number;
  price_includes_tax: boolean;
  treatment: TaxTreatment;
  exemption_reason?: TaxExemptionReason | null;
  // True when the owner chose the treatment; recalculations keep it.
  overridden: boolean;
  tax_category: TaxCategory;
  // Null when exempt.
  tax_regime?: TaxRegime | null;
  tax_rate: string;
  base_cents: number;
  tax_cents: number;
};

export type TaxSummaryEntry = {
  tax_regime: TaxRegime;
  tax_rate: string;
  base_cents: number;
  tax_cents: number;
};

export type BookingCharges = {
  currency: string;
  total_cents: number;
  base_cents: number;
  tax_cents: number;
  // Omitted in booking lists (header only).
  lines?: BookingChargeLine[] | null;
  tax_summary?: TaxSummaryEntry[] | null;
  tax_point_date: string;
  tax_point_date_overridden: boolean;
  platform_commission_cents?: number | null;
  net_payout_cents?: number | null;
  locked: boolean;
  warnings?: BookingChargesWarning[] | null;
  updated_at?: string | null;
};

export type BookingChargeLineRequest = {
  type: BookingLineType;
  // The price of one unit, in cents.
  unit_price_cents: number;
  // 1..9999 (default 1).
  quantity?: number;
  // True: the unit price includes VAT. False: VAT is added on top. Exempt lines carry none.
  price_includes_tax: boolean;
  description?: string;
  // Optional: defaults by type; `stay` and `tourist_tax` only accept accommodation_and_services.
  tax_category?: TaxCategory;
  // Optional: set = the owner chooses the treatment.
  treatment?: TaxTreatment;
  // Required when treatment is `exempt`.
  exemption_reason?: TaxExemptionReason;
};

export type BookingChargesRequest = {
  lines: BookingChargeLineRequest[];
  platform_commission_cents?: number;
  // Omit to follow the check-in date.
  tax_point_date?: string;
};

export type TaxRate = {
  id: string;
  country: string | null;
  region_code?: string | null;
  regime: TaxRegime;
  category: TaxCategory;
  rate: string;
  valid_from: string;
  valid_to?: string | null;
  legal_reference?: string | null;
};

export type TaxRatesResponse = {
  tax_rates: TaxRate[];
};

export type RevenueMonth = {
  // YYYY-MM
  month: string;
  bookings: number;
  total_cents: number;
  base_cents: number;
  tax_cents: number;
  exempt_total_cents: number;
  extras_total_cents: number;
  by_rate: TaxSummaryEntry[];
  platform_commission_cents: number;
};

export type RevenueTotals = {
  bookings: number;
  total_cents: number;
  base_cents: number;
  tax_cents: number;
};

export type RevenueReport = {
  currency: string;
  months: RevenueMonth[];
  totals: RevenueTotals;
  cancelled: RevenueTotals;
  missing_charges: number;
};
