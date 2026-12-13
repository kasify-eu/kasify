import { useTranslation } from "react-i18next";
import { NativeSelect, TextInput } from "@mantine/core";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { formatCents, formatRate, parseAmountToCents } from "~/lib/money";
import {
  EXEMPTION_REASONS,
  EXTRA_CATEGORIES,
  type DraftLine,
  type TreatmentChoice,
  lineEnteredCents,
  newDraftLine,
  parseQuantity,
} from "~/lib/charge-lines";
import type { BookingLineType, TaxCategory } from "~/types/booking-charges";
import type { InvoiceLine } from "~/types/invoicing";
import classes from "./invoicing.module.css";

interface LineEditorProps {
  lines: DraftLine[];
  onChange: (lines: DraftLine[]) => void;
  // The lines as the API computed them (same order), to show their VAT.
  computed?:
    | Pick<InvoiceLine, "treatment" | "tax_rate" | "base_cents" | "tax_cents" | "amount_cents" | "exemption_reason">[]
    | null;
  currency: string;
  // How new lines take their price: VAT included (channels) or VAT on top (direct bookings).
  priceIncludesTax: boolean;
}

/** The invoice's lines as cards: concept, quantity × unit price (VAT included or on top) and VAT. */
export function LineEditor({ lines, onChange, computed, currency, priceIncludesTax }: LineEditorProps) {
  const { t, i18n } = useTranslation();
  const language = i18n.language || "es";
  const money = (cents: number) => formatCents(cents, currency, language);
  const update = (key: number, patch: Partial<DraftLine>) =>
    onChange(lines.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  const add = (type: BookingLineType) => onChange([...lines, newDraftLine(type, priceIncludesTax)]);
  const hasTouristTax = lines.some((line) => line.type === "tourist_tax");

  return (
    <div className={classes.fields}>
      <div className={classes.lineList}>
        {lines.map((line, index) => {
          const result = computed?.[index];
          // With VAT on top, only the API knows the total (it knows the rate).
          const total = result ? result.amount_cents : line.priceIncludesTax ? lineEnteredCents(line) : null;
          const quantityInvalid = parseQuantity(line.quantity) === null;
          const priceInvalid = line.unitPrice !== "" && parseAmountToCents(line.unitPrice) === null;
          return (
            <div key={line.key} className={classes.lineCard}>
              <div className={classes.lineCardHead}>
                <span className={classes.lineCardTitle}>{t(`bookingCharges.type.${line.type}`) as string}</span>
                {line.type !== "stay" && (
                  <button
                    type="button"
                    className={`${classes.iconLink} ${classes.lineRemove}`}
                    aria-label={t("bookingCharges.removeLine") as string}
                    title={t("bookingCharges.removeLine") as string}
                    onClick={() => onChange(lines.filter((l) => l.key !== line.key))}
                  >
                    <IconTrash size={15} />
                  </button>
                )}
              </div>
              {/* Everything that makes up the line, joined to its title by a rule on the left. */}
              <div className={classes.lineCardBody}>
                {line.type === "extra" && (
                  // The product type goes first: it decides the VAT rate.
                  <div className={classes.lineCardConceptRow}>
                    <NativeSelect
                      label={t("bookingCharges.categoryLabel") as string}
                      value={line.taxCategory ?? "standard"}
                      onChange={(e) =>
                        update(line.key, {
                          taxCategory: e.currentTarget.value as TaxCategory,
                        })
                      }
                      data={EXTRA_CATEGORIES.map((category) => ({
                        value: category,
                        label: t(`bookingCharges.category.${category}`) as string,
                      }))}
                    />
                    <TextInput
                      label={t("bookingCharges.description") as string}
                      value={line.description}
                      maxLength={200}
                      placeholder={t("bookingCharges.extraPlaceholder") as string}
                      onChange={(e) => update(line.key, { description: e.currentTarget.value })}
                    />
                  </div>
                )}
                <div className={classes.lineCardGrid}>
                  <TextInput
                    label={t("bookingCharges.quantity") as string}
                    value={line.quantity}
                    inputMode="numeric"
                    error={quantityInvalid ? (t("bookingCharges.invalidQuantity") as string) : undefined}
                    onChange={(e) => update(line.key, { quantity: e.currentTarget.value })}
                  />
                  <TextInput
                    label={t("bookingCharges.unitPrice") as string}
                    value={line.unitPrice}
                    inputMode="decimal"
                    placeholder="0,00"
                    rightSectionWidth={92}
                    rightSectionPointerEvents="all"
                    rightSection={
                      <select
                        className={classes.priceBasis}
                        value={line.priceIncludesTax ? "included" : "added"}
                        aria-label={t("bookingCharges.priceBasis") as string}
                        onChange={(e) =>
                          update(line.key, {
                            priceIncludesTax: e.currentTarget.value === "included",
                          })
                        }
                      >
                        <option value="included">{t("bookingCharges.priceIncludesTax") as string}</option>
                        <option value="added">{t("bookingCharges.priceAddsTax") as string}</option>
                      </select>
                    }
                    error={priceInvalid ? (t("bookingCharges.invalidAmount") as string) : undefined}
                    onChange={(e) => update(line.key, { unitPrice: e.currentTarget.value })}
                  />
                  <NativeSelect
                    label={t("bookingCharges.treatmentLabel") as string}
                    value={line.treatment}
                    onChange={(e) =>
                      update(line.key, {
                        treatment: e.currentTarget.value as TreatmentChoice,
                      })
                    }
                    data={[
                      {
                        value: "auto",
                        label: t("bookingCharges.treatmentAuto") as string,
                      },
                      {
                        value: "taxable",
                        label: t("bookingCharges.treatmentTaxable") as string,
                      },
                      ...EXEMPTION_REASONS.map((reason) => ({
                        value: `exempt:${reason}`,
                        label: t("bookingCharges.exemptWithReason", {
                          reason: t(`bookingCharges.exemptionReason.${reason}`),
                        }) as string,
                      })),
                    ]}
                  />
                </div>
                {/* The result of the fields above: the VAT it carries and the line's amount. */}
                <div className={classes.lineCardFoot}>
                  <span>
                    {result &&
                      (result.treatment === "exempt"
                        ? (t("bookingCharges.exemptWithReason", {
                            reason: t(`bookingCharges.exemptionReason.${result.exemption_reason ?? "other"}`),
                          }) as string)
                        : `${t("bookingCharges.vatRate", { rate: formatRate(result.tax_rate, language) })} · ${t(
                            "bookingCharges.baseAndTax",
                            {
                              base: money(result.base_cents),
                              tax: money(result.tax_cents),
                            },
                          )}`)}
                  </span>
                  <strong className={classes.lineCardTotal}>{total !== null ? money(total) : "—"}</strong>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className={classes.addLineRow}>
        <button type="button" className={classes.addLineBtn} onClick={() => add("stay_cleaning")}>
          <IconPlus size={14} /> {t("bookingCharges.type.stay_cleaning") as string}
        </button>
        {!hasTouristTax && (
          <button type="button" className={classes.addLineBtn} onClick={() => add("tourist_tax")}>
            <IconPlus size={14} /> {t("bookingCharges.type.tourist_tax") as string}
          </button>
        )}
        <button type="button" className={classes.addLineBtn} onClick={() => add("extra")}>
          <IconPlus size={14} /> {t("bookingCharges.type.extra") as string}
        </button>
      </div>
    </div>
  );
}
