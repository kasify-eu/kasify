import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconAlertTriangle, IconLock, IconPlus, IconTrash } from "@tabler/icons-react";
import { ApiClient, ApiClientError, createApiConfig } from "~/lib/api-client";
import { showErrorToast, showSuccessToast } from "~/lib/toast";
import { centsToInput, formatCents, formatRate, parseAmountToCents } from "~/lib/money";
import {
  EXEMPTION_REASONS,
  EXTRA_CATEGORIES,
  type DraftLine,
  type TreatmentChoice,
  defaultPriceIncludesTax,
  draftLinesFrom,
  lineRequestsFrom,
  newDraftLine,
  parseQuantity,
} from "~/lib/charge-lines";
import { ConfirmModal, KitButton } from "~/components/modal-kit";
import { UnsavedChangesBar } from "~/components/unsaved-changes-bar/unsaved-changes-bar";
import { useUnsavedEdit } from "./unsaved-edits";
import type {
  BookingChargeLine,
  BookingCharges,
  BookingChargesRequest,
  BookingLineType,
  TaxCategory,
} from "~/types/booking-charges";
import shared from "~/components/details-drawer/details-drawer.module.css";
import local from "./booking-details-panel.module.css";

const classes = { ...shared, ...local };

const CURRENCY = "EUR";
const PREVIEW_DEBOUNCE_MS = 400;

interface Draft {
  lines: DraftLine[];
  commission: string;
  // "" follows the check-in date.
  taxPointDate: string;
}

const emptyCharges: BookingCharges = {
  currency: CURRENCY,
  total_cents: 0,
  base_cents: 0,
  tax_cents: 0,
  tax_point_date: "",
  tax_point_date_overridden: false,
  locked: false,
};

function draftFrom(charges: BookingCharges | null | undefined, language: string, priceIncludesTax: boolean): Draft {
  if (!charges?.lines?.length) {
    return {
      lines: [newDraftLine("stay", priceIncludesTax)],
      commission: "",
      taxPointDate: "",
    };
  }
  return {
    lines: draftLinesFrom(charges.lines, language),
    commission:
      charges.platform_commission_cents != null ? centsToInput(charges.platform_commission_cents, language) : "",
    taxPointDate: charges.tax_point_date_overridden ? charges.tax_point_date : "",
  };
}

/** The request for a draft, or null while an amount is empty or not a number. */
function requestFrom(draft: Draft): BookingChargesRequest | null {
  const lines = lineRequestsFrom(draft.lines);
  if (!lines) return null;
  const request: BookingChargesRequest = { lines };
  if (draft.commission.trim()) {
    const commission = parseAmountToCents(draft.commission);
    if (commission === null) return null;
    request.platform_commission_cents = commission;
  }
  if (draft.taxPointDate) request.tax_point_date = draft.taxPointDate;
  return request;
}

interface ChargesSectionProps {
  bookingId: string;
  // The booking's channel: new lines take VAT-included prices except on direct bookings.
  channel: string | null | undefined;
  charges: BookingCharges | null | undefined;
  onChargesChanged: (charges: BookingCharges | null) => void;
}

export function ChargesSection({ bookingId, channel, charges, onChargesChanged }: ChargesSectionProps) {
  const { t, i18n } = useTranslation();
  const language = i18n.language || "es";
  const includesTax = defaultPriceIncludesTax(channel);
  const apiClient = useMemo(() => ApiClient.createFromBrowser(createApiConfig()), []);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => draftFrom(charges, language, includesTax));
  const [preview, setPreview] = useState<BookingCharges | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteOpened, setDeleteOpened] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const previewSeq = useRef(0);

  // Leave the form when another booking is opened.
  useEffect(() => {
    setEditing(false);
    setDraft(draftFrom(charges, language, includesTax));
    setPreview(null);
    setPreviewError(null);
  }, [bookingId]);

  // Without charges the form is shown straight away; it only counts as an edit once something is typed.
  const formOpen = editing || !charges;
  const hasInput =
    draft.lines.some((l) => l.unitPrice.trim() || l.description.trim()) ||
    draft.lines.length > 1 ||
    draft.commission.trim() !== "" ||
    draft.taxPointDate !== "";
  const dirty = editing || (!charges && hasInput);

  const translateError = (err: unknown, fallbackKey: string): string => {
    const code = err instanceof ApiClientError ? err.code : null;
    const key = code ? `bookingCharges.error.${code}` : null;
    return key && t(key) !== key ? (t(key) as string) : (t(fallbackKey) as string);
  };

  const request = useMemo(() => (formOpen ? requestFrom(draft) : null), [formOpen, draft]);
  const requestJson = request ? JSON.stringify(request) : null;

  // Ask the API what the VAT would be while the owner types.
  useEffect(() => {
    if (!formOpen) return;
    if (!requestJson) {
      setPreview(null);
      setPreviewError(null);
      return;
    }
    const seq = ++previewSeq.current;
    const timer = setTimeout(async () => {
      try {
        const response = await apiClient.previewBookingCharges(bookingId, JSON.parse(requestJson));
        if (seq !== previewSeq.current) return;
        setPreview(response.data);
        setPreviewError(null);
      } catch (err) {
        if (seq !== previewSeq.current) return;
        setPreview(null);
        setPreviewError(translateError(err, "bookingCharges.previewError"));
      }
    }, PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [formOpen, requestJson, bookingId, apiClient]);

  const money = (cents: number) => formatCents(cents, charges?.currency ?? CURRENCY, language);
  const typeLabel = (line: { type: BookingLineType; description?: string | null }) =>
    line.type === "extra" && line.description ? line.description : (t(`bookingCharges.type.${line.type}`) as string);
  const vatLabel = (line: BookingChargeLine) =>
    line.treatment === "exempt"
      ? (t("bookingCharges.exemptWithReason", {
          reason: t(`bookingCharges.exemptionReason.${line.exemption_reason ?? "other"}`),
        }) as string)
      : (t("bookingCharges.vatRate", {
          rate: formatRate(line.tax_rate, language),
        }) as string);

  const stopEditing = () => {
    setEditing(false);
    setDraft(draftFrom(charges, language, includesTax));
    setPreview(null);
    setPreviewError(null);
  };

  const startEditing = () => {
    setDraft(draftFrom(charges, language, includesTax));
    setPreview(null);
    setPreviewError(null);
    setEditing(true);
  };

  const updateLine = (key: number, patch: Partial<DraftLine>) =>
    setDraft((d) => ({
      ...d,
      lines: d.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)),
    }));
  const removeLine = (key: number) => setDraft((d) => ({ ...d, lines: d.lines.filter((l) => l.key !== key) }));
  const addLine = (type: BookingLineType) =>
    setDraft((d) => ({
      ...d,
      lines: [...d.lines, newDraftLine(type, includesTax)],
    }));

  const handleSave = async () => {
    if (!request) return;
    setSaving(true);
    try {
      const response = await apiClient.saveBookingCharges(bookingId, request);
      onChargesChanged(response.data);
      setEditing(false);
      showSuccessToast(t("bookingCharges.toast.saved") as string);
    } catch (err) {
      showErrorToast(translateError(err, "bookingCharges.toast.saveError"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await apiClient.deleteBookingCharges(bookingId);
      onChargesChanged(null);
      setDraft(draftFrom(null, language, includesTax));
      setDeleteOpened(false);
      showSuccessToast(t("bookingCharges.toast.deleted") as string);
    } catch (err) {
      showErrorToast(translateError(err, "bookingCharges.toast.deleteError"));
    } finally {
      setDeleting(false);
    }
  };

  const hasTouristTax = draft.lines.some((l) => l.type === "tourist_tax");
  const invalidAmounts = dirty && request === null;

  // Inside the booking modal the modal's single save bar takes over while editing.
  const inModal = useUnsavedEdit("charges", {
    label: t("bookingCharges.title") as string,
    dirty,
    canSave: !saving && request !== null && previewError === null,
    saving,
    save: handleSave,
    discard: stopEditing,
  });

  return (
    <div className={classes.section}>
      {!formOpen && charges && (
        <>
          <ChargeLines lines={charges.lines ?? []} money={money} typeLabel={typeLabel} vatLabel={vatLabel} />
          <ChargeTotals charges={charges} money={money} language={language} />
          <ChargeWarnings warnings={charges.warnings} />
          {charges.locked && (
            <p className={classes.chargeWarning}>
              <IconLock size={16} />
              <span>{t("bookingCharges.lockedHelp") as string}</span>
            </p>
          )}
          {!charges.locked && (
            <div className={classes.chargesActions}>
              <KitButton size="sm" variant="secondary" onClick={startEditing}>
                {t("bookingCharges.edit") as string}
              </KitButton>
              <KitButton size="sm" variant="secondary" onClick={() => setDeleteOpened(true)}>
                <IconTrash size={14} /> {t("bookingCharges.delete") as string}
              </KitButton>
            </div>
          )}
        </>
      )}

      {formOpen && (
        <>
          <div className={classes.chargesTaxPoint}>
            <label className={classes.fieldLabel} htmlFor="charges-tax-point">
              {t("bookingCharges.taxPointDate") as string}
            </label>
            <input
              id="charges-tax-point"
              type="date"
              className={classes.fieldInput}
              value={draft.taxPointDate}
              onChange={(e) => {
                const taxPointDate = e.currentTarget.value;
                setDraft((d) => ({ ...d, taxPointDate }));
              }}
            />
            <span className={classes.chargesFieldHelp}>{t("bookingCharges.taxPointDateHelp") as string}</span>
          </div>

          <div className={classes.chargesPanel}>
            <div className={classes.chargesForm} role="table" aria-label={t("bookingCharges.title") as string}>
              <div className={classes.chargeHeadRow} role="row">
                <span role="columnheader">{t("bookingCharges.concept") as string}</span>
                <span role="columnheader">{t("bookingCharges.treatmentLabel") as string}</span>
                <span role="columnheader">{t("bookingCharges.quantityAndPrice") as string}</span>
              </div>
              {draft.lines.map((line, index) => {
                const computed = preview?.lines?.[index];
                return (
                  <div key={line.key} className={classes.chargeEditRow} role="row">
                    <div className={classes.chargeEditConcept}>
                      {line.type === "extra" ? (
                        <input
                          className={classes.fieldInput}
                          value={line.description}
                          maxLength={200}
                          placeholder={t("bookingCharges.extraPlaceholder") as string}
                          aria-label={t("bookingCharges.description") as string}
                          onChange={(e) =>
                            updateLine(line.key, {
                              description: e.currentTarget.value,
                            })
                          }
                        />
                      ) : (
                        <span className={classes.chargeEditLabel}>
                          <span className={classes.chargeEditType}>
                            {t(`bookingCharges.type.${line.type}`) as string}
                          </span>
                          {line.type === "stay" && (
                            <span className={classes.chargeEditHint}>{t("bookingCharges.stayHint") as string}</span>
                          )}
                        </span>
                      )}
                      {line.type !== "stay" && (
                        <button
                          type="button"
                          className={`${classes.iconBtn} ${classes.iconBtnDangerGhost}`}
                          aria-label={t("bookingCharges.removeLine") as string}
                          onClick={() => removeLine(line.key)}
                        >
                          <IconTrash />
                        </button>
                      )}
                    </div>
                    <select
                      className={`${classes.fieldInput} ${classes.chargeEditVat}`}
                      value={line.treatment}
                      aria-label={t("bookingCharges.treatmentLabel") as string}
                      onChange={(e) =>
                        updateLine(line.key, {
                          treatment: e.currentTarget.value as TreatmentChoice,
                        })
                      }
                    >
                      <option value="auto">{t("bookingCharges.treatmentAuto") as string}</option>
                      <option value="taxable">{t("bookingCharges.treatmentTaxable") as string}</option>
                      {EXEMPTION_REASONS.map((r) => (
                        <option key={r} value={`exempt:${r}`}>
                          {
                            t("bookingCharges.exemptWithReason", {
                              reason: t(`bookingCharges.exemptionReason.${r}`),
                            }) as string
                          }
                        </option>
                      ))}
                    </select>
                    <span className={classes.chargeAmountCell}>
                      <input
                        className={`${classes.fieldInput} ${classes.chargeQuantityInput}`}
                        value={line.quantity}
                        inputMode="numeric"
                        aria-label={t("bookingCharges.quantity") as string}
                        aria-invalid={parseQuantity(line.quantity) === null}
                        onChange={(e) =>
                          updateLine(line.key, {
                            quantity: e.currentTarget.value,
                          })
                        }
                      />
                      <span aria-hidden="true">×</span>
                      <input
                        className={`${classes.fieldInput} ${classes.chargeAmountInput}`}
                        value={line.unitPrice}
                        inputMode="decimal"
                        placeholder="0,00"
                        aria-label={t("bookingCharges.unitPrice") as string}
                        aria-invalid={line.unitPrice !== "" && parseAmountToCents(line.unitPrice) === null}
                        onChange={(e) =>
                          updateLine(line.key, {
                            unitPrice: e.currentTarget.value,
                          })
                        }
                      />
                      <select
                        className={`${classes.fieldInput} ${classes.chargePriceBasis}`}
                        value={line.priceIncludesTax ? "included" : "added"}
                        aria-label={t("bookingCharges.priceBasis") as string}
                        onChange={(e) =>
                          updateLine(line.key, {
                            priceIncludesTax: e.currentTarget.value === "included",
                          })
                        }
                      >
                        <option value="included">{t("bookingCharges.priceIncludesTax") as string}</option>
                        <option value="added">{t("bookingCharges.priceAddsTax") as string}</option>
                      </select>
                    </span>
                    {line.type === "extra" && (
                      <select
                        className={`${classes.fieldInput} ${classes.chargeEditCategory}`}
                        value={line.taxCategory ?? "standard"}
                        aria-label={t("bookingCharges.categoryLabel") as string}
                        onChange={(e) =>
                          updateLine(line.key, {
                            taxCategory: e.currentTarget.value as TaxCategory,
                          })
                        }
                      >
                        {EXTRA_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {t(`bookingCharges.category.${c}`) as string}
                          </option>
                        ))}
                      </select>
                    )}
                    {computed && (
                      <span className={classes.chargeComputed}>
                        {computed.quantity > 1 && `${money(computed.amount_cents)} · `}
                        {vatLabel(computed)}
                        {computed.treatment === "taxable" &&
                          ` · ${t("bookingCharges.baseAndTax", {
                            base: money(computed.base_cents),
                            tax: money(computed.tax_cents),
                          })}`}
                      </span>
                    )}
                  </div>
                );
              })}

              <div className={classes.chargesAddRow}>
                <button type="button" className={classes.chargesAddBtn} onClick={() => addLine("stay_cleaning")}>
                  <IconPlus size={14} /> {t("bookingCharges.type.stay_cleaning") as string}
                </button>
                {!hasTouristTax && (
                  <button type="button" className={classes.chargesAddBtn} onClick={() => addLine("tourist_tax")}>
                    <IconPlus size={14} /> {t("bookingCharges.type.tourist_tax") as string}
                  </button>
                )}
                <button type="button" className={classes.chargesAddBtn} onClick={() => addLine("extra")}>
                  <IconPlus size={14} /> {t("bookingCharges.type.extra") as string}
                </button>
              </div>

              <div className={classes.chargeEditRow} role="row">
                <span className={classes.chargeEditLabel}>
                  <label className={classes.chargeEditType} htmlFor="charges-commission">
                    {t("bookingCharges.commission") as string}
                  </label>
                  <span className={classes.chargeEditHint}>{t("bookingCharges.optional") as string}</span>
                </span>
                <span className={classes.chargeEditBlank} />
                <input
                  id="charges-commission"
                  className={`${classes.fieldInput} ${classes.chargeAmountInput}`}
                  value={draft.commission}
                  inputMode="decimal"
                  placeholder="0,00"
                  aria-invalid={draft.commission.trim() !== "" && parseAmountToCents(draft.commission) === null}
                  onChange={(e) => {
                    const commission = e.currentTarget.value;
                    setDraft((d) => ({ ...d, commission }));
                  }}
                />
              </div>
            </div>
          </div>

          {invalidAmounts && <p className={classes.chargesError}>{t("bookingCharges.invalidAmounts") as string}</p>}
          {previewError && <p className={classes.chargesError}>{previewError}</p>}
          {/* Totals always show: the live preview, else the saved charges, else zeros. */}
          <ChargeTotals charges={preview ?? charges ?? emptyCharges} money={money} language={language} />
          {preview && <ChargeWarnings warnings={preview.warnings} />}

          {!inModal && dirty && (
            <UnsavedChangesBar
              message={t("bookingCharges.editing") as string}
              onCancel={stopEditing}
              onSave={handleSave}
              loading={saving}
              disabled={saving || request === null || previewError !== null}
            />
          )}
        </>
      )}

      <ConfirmModal
        opened={deleteOpened}
        onClose={() => setDeleteOpened(false)}
        onConfirm={handleDelete}
        loading={deleting}
        icon={<IconTrash size={20} />}
        title={t("bookingCharges.deleteModal.title") as string}
        body={t("bookingCharges.deleteModal.body") as string}
        confirmLabel={t("bookingCharges.delete") as string}
        cancelLabel={t("bookingDetails.cancel") as string}
      />
    </div>
  );
}

function ChargeLines({
  lines,
  money,
  typeLabel,
  vatLabel,
}: {
  lines: BookingChargeLine[];
  money: (cents: number) => string;
  typeLabel: (line: BookingChargeLine) => string;
  vatLabel: (line: BookingChargeLine) => string;
}) {
  const { t } = useTranslation();
  return (
    <ul className={classes.chargeLines}>
      {lines.map((line) => (
        <li key={line.position} className={classes.chargeLine}>
          <div className={classes.chargeLineMain}>
            <span className={classes.chargeLineLabel}>{typeLabel(line)}</span>
            <span className={classes.chargeLineVat}>
              {(line.quantity > 1 || !line.price_includes_tax) &&
                `${line.quantity > 1 ? `${line.quantity} × ` : ""}${money(line.unit_price_cents)}${
                  line.price_includes_tax ? "" : ` ${t("bookingCharges.priceAddsTax") as string}`
                } · `}
              {vatLabel(line)}
            </span>
          </div>
          <span className={classes.chargeLineAmount}>{money(line.amount_cents)}</span>
        </li>
      ))}
    </ul>
  );
}

function ChargeTotals({
  charges,
  money,
  language,
}: {
  charges: BookingCharges;
  money: (cents: number) => string;
  language: string;
}) {
  const { t } = useTranslation();
  const summary = charges.tax_summary ?? [];
  return (
    <dl className={classes.chargeTotals}>
      <div>
        <dt>{t("bookingCharges.base") as string}</dt>
        <dd>{money(charges.base_cents)}</dd>
      </div>
      {summary.length > 1 ? (
        summary.map((entry) => (
          <div key={`${entry.tax_regime}-${entry.tax_rate}`} className={classes.chargeVatRow}>
            <dt>
              {
                t("bookingCharges.vatAt", {
                  rate: formatRate(entry.tax_rate, language),
                }) as string
              }
            </dt>
            <dd>{money(entry.tax_cents)}</dd>
          </div>
        ))
      ) : (
        <div className={classes.chargeVatRow}>
          <dt>
            {summary.length === 1
              ? (t("bookingCharges.vatAt", {
                  rate: formatRate(summary[0].tax_rate, language),
                }) as string)
              : (t("bookingCharges.vat") as string)}
          </dt>
          <dd>{money(charges.tax_cents)}</dd>
        </div>
      )}
      <div className={classes.chargeTotalRow}>
        <dt>{t("bookingCharges.total") as string}</dt>
        <dd>{money(charges.total_cents)}</dd>
      </div>
      {charges.platform_commission_cents != null && (
        <>
          <div className={classes.chargeAfterTotal}>
            <dt>{t("bookingCharges.commission") as string}</dt>
            <dd>−{money(charges.platform_commission_cents)}</dd>
          </div>
          {charges.net_payout_cents != null && (
            <div className={classes.chargeNetRow}>
              <dt>{t("bookingCharges.netPayout") as string}</dt>
              <dd>{money(charges.net_payout_cents)}</dd>
            </div>
          )}
        </>
      )}
    </dl>
  );
}

function ChargeWarnings({ warnings }: { warnings?: BookingCharges["warnings"] }) {
  const { t } = useTranslation();
  if (!warnings?.length) return null;
  return (
    <>
      {warnings.map((warning) => (
        <p key={warning} className={classes.chargeWarning}>
          <IconAlertTriangle size={16} />
          <span>{t(`bookingCharges.warning.${warning}`) as string}</span>
        </p>
      ))}
    </>
  );
}
