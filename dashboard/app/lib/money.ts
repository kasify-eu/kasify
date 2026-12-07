// Money helpers for amounts the API sends as integer cents.

/** Formats integer cents as currency in the given language, e.g. 39000 → "390,00 €". */
export function formatCents(cents: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language, { style: "currency", currency }).format(cents / 100);
}

/** Formats a rate string from the API ("10.00") as "10 %" / "10%" for the given language. */
export function formatRate(rate: string, language: string): string {
  return new Intl.NumberFormat(language, { style: "percent", maximumFractionDigits: 2 }).format(
    Number(rate) / 100,
  );
}

/**
 * Parses what a person typed as an amount ("300", "300,5", "1.234,56", "1234.56") into cents.
 * Returns null when it isn't a non-negative amount with at most two decimals.
 */
export function parseAmountToCents(input: string): number | null {
  const value = input.trim().replace(/\s|€/g, "");
  if (!value) return null;
  // The last "," or "." followed by one or two digits is the decimal separator; the others group thousands.
  const match = value.match(/^(\d{1,3}(?:[.,]?\d{3})*|\d+)(?:[.,](\d{1,2}))?$/);
  if (!match) return null;
  const whole = Number(match[1].replace(/[.,]/g, ""));
  const decimals = match[2] ? Number(match[2].padEnd(2, "0")) : 0;
  return whole * 100 + decimals;
}

/** Cents as an editable amount in the given language, without symbol or grouping: 30050 → "300,50". */
export function centsToInput(cents: number, language: string): string {
  const text = (cents / 100).toFixed(2);
  return language.startsWith("en") ? text : text.replace(".", ",");
}
