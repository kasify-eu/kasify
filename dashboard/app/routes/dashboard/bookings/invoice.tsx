// Issue a booking's invoice, or rectify it, with the PDF previewed live (specs/invoicing.md).
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLoaderData, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Container, Loader, Textarea } from "@mantine/core";
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconFileInvoice,
  IconInfoCircle,
  IconScale,
} from "@tabler/icons-react";
import dayjs from "dayjs";
import type { Route } from "./+types/invoice";
import { ApiClient, createApiConfig, handleApiError } from "~/lib/api-client";
import { formatCents, formatRate } from "~/lib/money";
import { showSuccessToast } from "~/lib/toast";
import { cleanRecipient, translateApiError } from "~/lib/invoicing";
import {
  type DraftLine,
  draftLinesFrom,
  lineRequestsFrom,
  lineEnteredCents,
  newDraftLine,
  defaultPriceIncludesTax,
} from "~/lib/charge-lines";
import { ContentHeader } from "~/components/content-header";
import { ChoiceGroup, FormCard, FormSection, StickyFormActions } from "~/components/form-kit";
import { ConfirmModal } from "~/components/modal-kit";
import { LineEditor } from "~/components/invoicing/LineEditor";
import { RecipientFields, RecipientSummary } from "~/components/invoicing/RecipientFields";
import {
  RecipientSourcePicker,
  defaultRecipientSource,
  recipientSources,
} from "~/components/invoicing/RecipientSourcePicker";
import type { BookingCharges, BookingChargesRequest } from "~/types/booking-charges";
import type {
  Invoice,
  InvoiceLine,
  InvoiceProposal,
  InvoiceRecipient,
  InvoiceType,
  IssueInvoiceRequest,
  RectificationReason,
  RectifyInvoiceRequest,
} from "~/types/invoicing";
import invoicing from "~/components/invoicing/invoicing.module.css";
import classes from "./invoice.module.css";

const SIMPLIFIED_LIMIT_CENTS = 40000;
const PREVIEW_DEBOUNCE_MS = 700;
// Faster than the PDF: the VAT under each line should follow the typing.
const COMPUTE_DEBOUNCE_MS = 300;
const REASONS: RectificationReason[] = ["amounts_changed", "recipient_changed", "booking_cancelled", "other"];

export async function loader({ request, params }: Route.LoaderArgs) {
  try {
    const apiClient = await ApiClient.createAuthenticated(request, createApiConfig());
    const booking = (await apiClient.getBooking(params.id)).data;
    const hasOriginal = (booking.invoices ?? []).some((invoice) => invoice.kind === "invoice");
    const [proposal, chain] = await Promise.all([
      apiClient.getInvoiceProposal(params.id).then((r) => r.data),
      hasOriginal ? apiClient.getBookingInvoices(params.id).then((r) => r.data.invoices) : Promise.resolve(null),
    ]);
    return { booking, proposal, chain, error: null };
  } catch (error) {
    return {
      booking: null,
      proposal: null,
      chain: null,
      error: handleApiError(error).message,
    };
  }
}

/** What the booking is invoiced for now: the latest document's lines that aren't cancelled (INV-007). */
function currentPosition(chain: Invoice[]): {
  lines: InvoiceLine[];
  recipient: InvoiceRecipient | null;
} {
  const last = chain[chain.length - 1];
  if (!last || last.rectification_reason === "booking_cancelled") return { lines: [], recipient: null };
  return {
    lines: last.lines.filter((line) => line.source !== "cancelled"),
    recipient: last.recipient ?? null,
  };
}

export default function BookingInvoicePage() {
  const data = useLoaderData<typeof loader>();
  const { t } = useTranslation();
  if (!data.booking || !data.proposal) {
    return (
      <Container fluid>
        <ContentHeader
          breadcrumbs={[
            { title: t("nav.bookings") as string, href: "/bookings" },
            { title: t("invoices.title") as string, href: "#" },
          ]}
        />
        <p className={invoicing.notice} data-tone="danger">
          {t("invoices.loadError") as string}
        </p>
      </Container>
    );
  }
  return <InvoiceScreen booking={data.booking} proposal={data.proposal} chain={data.chain} />;
}

type LoadedBooking = NonNullable<Awaited<ReturnType<typeof loader>>["booking"]>;

function InvoiceScreen({
  booking,
  proposal,
  chain,
}: {
  booking: LoadedBooking;
  proposal: InvoiceProposal;
  chain: Invoice[] | null;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.language || "es";
  const navigate = useNavigate();
  const apiClient = useMemo(() => ApiClient.createFromBrowser(createApiConfig()), []);
  const backTo = `/bookings?bookingId=${booking.id}`;

  const original = chain?.find((invoice) => invoice.kind === "invoice") ?? null;
  const cancelled = !!chain?.some((invoice) => invoice.rectification_reason === "booking_cancelled");
  const mode: "issue" | "rectify" = original ? "rectify" : "issue";
  const current = useMemo(() => (chain ? currentPosition(chain) : null), [chain]);
  const currency = original?.currency ?? proposal.currency;
  const money = (cents: number) => formatCents(cents, currency, language);

  // --- Form state ---
  const [lines, setLines] = useState<DraftLine[]>(() => {
    if (current) return draftLinesFrom(current.lines, language, true);
    if (booking.charges?.lines?.length) return draftLinesFrom(booking.charges.lines, language);
    return [newDraftLine("stay", defaultPriceIncludesTax(booking.channel))];
  });
  // Every source of customer data (what the guest asked for at check-in, the guests, the corrected
  // invoice's customer…), each with its own edits: switching never loses what was typed.
  const sources = useMemo(
    () =>
      recipientSources(
        t,
        proposal,
        mode === "rectify" && original ? { number: original.full_number, recipient: current?.recipient ?? null } : null,
      ),
    [t, proposal, mode, original, current],
  );
  const [recipientChoice, setRecipientChoice] = useState(() => defaultRecipientSource(sources, mode === "rectify"));
  const [recipientDrafts, setRecipientDrafts] = useState<Record<string, InvoiceRecipient>>({});
  const source = sources.find((s) => s.value === recipientChoice) ?? sources[sources.length - 1];
  const recipient = recipientDrafts[source.value] ?? source.recipient;
  const setRecipient = (next: InvoiceRecipient) => setRecipientDrafts((drafts) => ({ ...drafts, [source.value]: next }));
  // The picked guest's form, opened with "Edit details".
  const [editingRecipient, setEditingRecipient] = useState(false);
  const shownReadOnly = (kind: string) => kind === "checkin" || kind === "guest";
  // Leaving a guest drops what was typed in its data: coming back shows them as registered, read-only.
  const pickRecipientSource = (next: string) => {
    if (shownReadOnly(source.kind)) {
      setRecipientDrafts(({ [source.value]: _dropped, ...others }) => others);
    }
    setEditingRecipient(false);
    setRecipientChoice(next);
  };
  const recipientEdited =
    source.value in recipientDrafts && JSON.stringify(recipientDrafts[source.value]) !== JSON.stringify(source.recipient);
  const [type, setType] = useState<InvoiceType>(proposal.type);
  const [reason, setReason] = useState<RectificationReason>("amounts_changed");
  const [note, setNote] = useState("");
  const [notes, setNotes] = useState("");
  const [exemptionNote, setExemptionNote] = useState("");
  const [confirmOpened, setConfirmOpened] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // --- Derived ---
  // "Other" may correct anything: the lines and the customer.
  const editsLines = mode === "issue" || reason === "amounts_changed" || reason === "other";
  const needsExemptionNote = editsLines && lines.some((line) => line.treatment === "exempt:other");
  const blocking = mode === "issue" ? proposal.blocking.filter((b) => b === "owner_stay" || b === "no_issuer") : [];

  const chargesRequest = (): BookingChargesRequest | null => {
    const requests = lineRequestsFrom(lines);
    if (!requests) return null;
    const charges: BookingChargesRequest = { lines: requests };
    if (booking.charges?.platform_commission_cents != null) {
      charges.platform_commission_cents = booking.charges.platform_commission_cents;
    }
    // Keep a tax point date the owner had set; otherwise it keeps following the check-in.
    if (original ? original.operation_date !== original.booking.check_in : booking.charges?.tax_point_date_overridden) {
      charges.tax_point_date = original ? original.operation_date : booking.charges?.tax_point_date;
    }
    return charges;
  };

  // --- VAT of each line, as the API computes it (nothing is saved) ---
  const chargesJson = editsLines && blocking.length === 0 && !cancelled ? JSON.stringify(chargesRequest()) : null;
  // The last answer, with the request it answers: lines VAT included can be summed here, lines with
  // VAT on top need the API's rate first.
  const [computedFor, setComputedFor] = useState<{
    json: string;
    charges: BookingCharges;
  } | null>(null);
  const computed = computedFor?.charges ?? null;
  const computeSeq = useRef(0);

  useEffect(() => {
    const seq = ++computeSeq.current;
    if (!chargesJson || chargesJson === "null") {
      setComputedFor(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const response = await apiClient.previewBookingCharges(booking.id, JSON.parse(chargesJson));
        if (seq === computeSeq.current) setComputedFor({ json: chargesJson, charges: response.data });
      } catch {
        // The PDF preview reports what's wrong; here the breakdown just goes away.
        if (seq === computeSeq.current) setComputedFor(null);
      }
    }, COMPUTE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [chargesJson, booking.id, apiClient]);

  // Only trust the computed lines while they still match the cards one to one.
  const computedLines = computed?.lines && computed.lines.length === lines.length ? computed.lines : null;
  const taxSummary = computed?.tax_summary ?? [];
  const freshComputed = computedFor && computedFor.json === chargesJson ? computedFor.charges : null;

  const entered = lines.map(lineEnteredCents);
  const totalCents = (() => {
    if (!editsLines) return current ? current.lines.reduce((sum, line) => sum + line.amount_cents, 0) : null;
    if (freshComputed) return freshComputed.total_cents;
    if (entered.some((v) => v === null) || lines.some((line) => !line.priceIncludesTax)) return null;
    return entered.reduce<number>((sum, v) => sum + (v ?? 0), 0);
  })();
  const completeRequired = (totalCents ?? 0) > SIMPLIFIED_LIMIT_CENTS;
  const effectiveType: InvoiceType = completeRequired ? "complete" : type;
  // A simplified invoice corrected over 400 € becomes complete and needs the customer's data.
  const becomesComplete =
    mode === "rectify" && reason === "amounts_changed" && original?.type === "simplified" && completeRequired;
  const editsRecipient = mode === "issue" || reason === "recipient_changed" || reason === "other" || becomesComplete;

  // The sections are numbered as the steps to issue: only the ones shown count.
  const shownSections = (
    [
      ["issuer", !cancelled],
      ["booking", true],
      ["reason", !cancelled && mode === "rectify"],
      ["recipient", !cancelled && editsRecipient && blocking.length === 0],
      ["lines", !cancelled && editsLines && blocking.length === 0],
      ["notes", !cancelled && blocking.length === 0],
    ] as const
  )
    .filter(([, shown]) => shown)
    .map(([section]) => section);
  const stepOf = (section: (typeof shownSections)[number]) => shownSections.indexOf(section) + 1;

  const issueRequest = (): IssueInvoiceRequest | null => {
    const charges = chargesRequest();
    if (!charges) return null;
    return {
      type: effectiveType,
      recipient: cleanRecipient(recipient),
      notes: notes.trim() || undefined,
      exemption_note: (needsExemptionNote && exemptionNote.trim()) || undefined,
      charges,
    };
  };

  const rectifyRequest = (): RectifyInvoiceRequest | null => {
    const base: RectifyInvoiceRequest = {
      reason,
      note: note.trim() || undefined,
      notes: notes.trim() || undefined,
      exemption_note: (needsExemptionNote && exemptionNote.trim()) || undefined,
    };
    if (reason === "recipient_changed") return { ...base, recipient: cleanRecipient(recipient) };
    if (reason === "booking_cancelled") return base;
    const charges = chargesRequest();
    if (!charges) return null;
    // amounts_changed sends the customer only when the invoice becomes complete; "other" sends both.
    const withRecipient = reason === "other" || becomesComplete;
    return { ...base, charges, ...(withRecipient ? { recipient: cleanRecipient(recipient) } : {}) };
  };

  const request = mode === "issue" ? issueRequest() : rectifyRequest();
  const requestJson = request && blocking.length === 0 && !cancelled ? JSON.stringify(request) : null;

  // --- Live PDF preview ---
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewSeq = useRef(0);

  useEffect(() => {
    if (!requestJson) {
      previewSeq.current++;
      setPreviewing(false);
      setPreviewError(null);
      return;
    }
    const seq = ++previewSeq.current;
    setPreviewing(true);
    const timer = setTimeout(async () => {
      try {
        const body = JSON.parse(requestJson);
        const response =
          mode === "issue"
            ? await apiClient.previewInvoice(booking.id, body)
            : await apiClient.previewRectification(original!.id, body);
        if (seq !== previewSeq.current) return;
        const url = URL.createObjectURL(response.data);
        setPdfUrl((previous) => {
          if (previous) URL.revokeObjectURL(previous);
          return url;
        });
        setPreviewError(null);
      } catch (err) {
        if (seq !== previewSeq.current) return;
        setPreviewError(translateApiError(t, err, "invoices.previewError"));
      } finally {
        if (seq === previewSeq.current) setPreviewing(false);
      }
    }, PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [requestJson, mode, booking.id, original, apiClient]);

  useEffect(
    () => () => {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    },
    [],
  );

  // --- Issue ---
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (!request) {
      setError(t("bookingCharges.invalidAmounts") as string);
      return;
    }
    if (recipientIncomplete) return;
    setConfirmOpened(true);
  };

  const handleIssue = async () => {
    setIssuing(true);
    setError(null);
    try {
      if (mode === "issue") {
        const response = await apiClient.issueInvoice(booking.id, issueRequest()!);
        showSuccessToast(
          t("invoices.toast.issued", {
            number: response.data.full_number,
          }) as string,
        );
      } else {
        const response = await apiClient.rectifyInvoice(original!.id, rectifyRequest()!);
        showSuccessToast(
          t("invoices.toast.rectified", {
            number: response.data.full_number,
          }) as string,
        );
      }
      navigate(backTo);
    } catch (err) {
      setConfirmOpened(false);
      setError(translateApiError(t, err, "invoices.issueError"));
    } finally {
      setIssuing(false);
    }
  };

  // --- Customer warnings follow the form ---
  const cleaned = cleanRecipient(recipient);
  const hasNameAndAddress = !!(
    cleaned?.name &&
    cleaned.address &&
    cleaned.postal_code &&
    cleaned.city &&
    cleaned.country
  );
  // A guest's data show read-only: the form opens for other data, on "Edit details", once edited,
  // or when a complete invoice needs something those data lack.
  const showRecipientForm =
    !shownReadOnly(source.kind) ||
    editingRecipient ||
    recipientEdited ||
    (effectiveType === "complete" && !hasNameAndAddress);
  // The issue date is the day it's issued (INV-004), never the check-out: issuing before the stay
  // ends dates the invoice today.
  const stayNotOver = mode === "issue" && !cancelled && booking.to.slice(0, 10) > proposal.issue_date;
  // A complete invoice can't be issued without the customer's name and full address.
  const recipientIncomplete = effectiveType === "complete" && editsRecipient && !hasNameAndAddress;
  const warnings = [
    ...(effectiveType === "complete" && editsRecipient && hasNameAndAddress && !cleaned?.tax_id
      ? ["recipient_tax_id_missing"]
      : []),
    ...(mode === "issue"
      ? proposal.warnings.filter((w) => w === "booking_cancelled" || w === "tourist_license_missing")
      : []),
  ];

  const issuer = mode === "rectify" ? original!.issuer : proposal.issuer;
  const nights = dayjs(booking.to).diff(dayjs(booking.from), "day");
  const date = (value: string) => new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString(language);
  const guestName = [booking.guest_first_name, booking.guest_last_name].filter(Boolean).join(" ");
  const title =
    mode === "issue"
      ? (t("invoices.screen.newTitle") as string)
      : (t("invoices.rectifyModal.title", {
          number: original!.full_number,
        }) as string);

  return (
    <Container fluid>
      <ContentHeader
        backLink={backTo}
        breadcrumbs={[
          { title: t("nav.bookings") as string, href: backTo },
          { title, href: "#" },
        ]}
        subtitle={
          mode === "issue"
            ? (t("invoices.screen.newSubtitle") as string)
            : (t("invoices.rectifyModal.subtitle") as string)
        }
      />

      <div className={classes.layout}>
        <FormCard onSubmit={handleSubmit} enterToAdvance>
          {/* Issuer: the property's (INV-002), changed in the property settings */}
          {!cancelled && (
            <FormSection
              step={stepOf("issuer")}
              title={t("invoices.issuer") as string}
              action={
                mode === "issue" && booking.property?.id ? (
                  <Link className={classes.issuerLink} to={`/properties/${booking.property.id}/settings`}>
                    {t("invoices.screen.changeIssuer") as string}
                  </Link>
                ) : undefined
              }
            >
              {issuer && (
                <div className={classes.issuerText}>
                  <span>
                    <strong>{issuer.legal_name}</strong> · {issuer.tax_id}
                  </span>
                  <span className={classes.issuerAddress}>
                    {[issuer.address, [issuer.postal_code, issuer.city].filter(Boolean).join(" ")]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </div>
              )}
              {blocking.map((blocker) => (
                <p key={blocker} className={invoicing.notice} data-tone="info">
                  <IconInfoCircle size={16} />
                  <span>
                    {t(`invoices.blocking.${blocker}`) as string}{" "}
                    {blocker === "no_issuer" && (
                      <Link to="/invoicing/issuers">{t("invoices.blocking.addIssuer") as string}</Link>
                    )}
                  </span>
                </p>
              ))}
            </FormSection>
          )}

          {/* The booking */}
          <FormSection step={stepOf("booking")} title={t("invoices.screen.booking") as string}>
            <dl className={invoicing.summary}>
              <dt>{t("invoices.page.property") as string}</dt>
              <dd>{booking.property?.name}</dd>
              <dt>{t("invoices.screen.stay") as string}</dt>
              <dd>
                {date(booking.from)} – {date(booking.to)} ({t("invoices.screen.nights", { count: nights }) as string})
              </dd>
              {guestName && (
                <>
                  <dt>{t("invoices.screen.guest") as string}</dt>
                  <dd>{guestName}</dd>
                </>
              )}
              {booking.channel_id && (
                <>
                  <dt>{t("invoices.screen.reference") as string}</dt>
                  <dd>{booking.channel_id}</dd>
                </>
              )}
              {original && current && (
                <>
                  <dt>{t("invoices.screen.invoicedNow") as string}</dt>
                  <dd>{money(current.lines.reduce((sum, line) => sum + line.amount_cents, 0))}</dd>
                </>
              )}
            </dl>
          </FormSection>

          {cancelled && (
            <p className={invoicing.notice} data-tone="info">
              <IconInfoCircle size={16} />
              <span>{t("invoices.cancelledNote") as string}</span>
            </p>
          )}

          {!cancelled && (
            <>
              {/* Rectification reason */}
              {mode === "rectify" && (
                <FormSection step={stepOf("reason")} title={t("invoices.rectifyModal.reason") as string}>
                  <ChoiceGroup
                    label={t("invoices.rectifyModal.reason") as string}
                    value={reason}
                    onChange={(value) => setReason(value as RectificationReason)}
                    options={REASONS.map((value) => ({
                      value,
                      label: t(`invoices.reason.${value}`) as string,
                    }))}
                    description={t(`invoices.reasonHelp.${reason}`) as string}
                  />
                  <Textarea
                    label={
                      t(
                        reason === "other" ? "invoices.rectifyModal.noteRequired" : "invoices.rectifyModal.note",
                      ) as string
                    }
                    value={note}
                    maxLength={500}
                    autosize
                    minRows={2}
                    onChange={(e) => setNote(e.currentTarget.value)}
                  />
                </FormSection>
              )}

              {/* Type and customer */}
              {editsRecipient && blocking.length === 0 && (
                <FormSection step={stepOf("recipient")} title={t("invoices.recipient.title") as string}>
                  {mode === "issue" && (
                    <div
                      className={classes.typeCards}
                      role="radiogroup"
                      aria-label={t("invoices.type.label") as string}
                    >
                      {(["simplified", "complete"] as InvoiceType[]).map((value) => {
                        const disabled = value === "simplified" && completeRequired;
                        return (
                          <button
                            key={value}
                            type="button"
                            role="radio"
                            aria-checked={effectiveType === value}
                            disabled={disabled}
                            className={classes.typeCard}
                            data-selected={effectiveType === value || undefined}
                            onClick={() => setType(value)}
                          >
                            <strong>{t(`invoices.type.${value}`) as string}</strong>
                            <span>{t(`invoices.type.${value}Help`) as string}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {/* Issuing, the type cards already say it ("up to 400 €"); rectifying shows no cards. */}
                  {becomesComplete && <p className={classes.hint}>{t("invoices.type.becomesComplete") as string}</p>}
                  <RecipientSourcePicker
                    sources={sources}
                    value={source.value}
                    onChange={pickRecipientSource}
                    edited={recipientEdited}
                    onRestore={() =>
                      setRecipientDrafts(({ [source.value]: _restored, ...others }) => others)
                    }
                  />
                  {showRecipientForm ? (
                    <RecipientFields value={recipient} onChange={setRecipient} />
                  ) : (
                    <RecipientSummary
                      value={recipient}
                      onEdit={() => setEditingRecipient(true)}
                    />
                  )}
                </FormSection>
              )}

              {/* Lines */}
              {editsLines && blocking.length === 0 && (
                <FormSection
                  step={stepOf("lines")}
                  title={t("invoices.screen.lines") as string}
                  description={t("invoices.screen.linesHelp") as string}
                >
                  <LineEditor
                    lines={lines}
                    onChange={setLines}
                    computed={computedLines}
                    currency={currency}
                    priceIncludesTax={defaultPriceIncludesTax(booking.channel)}
                  />
                  <dl className={classes.totals}>
                    {freshComputed && (
                      <>
                        <div>
                          <dt>{t("bookingCharges.base") as string}</dt>
                          <dd>{money(freshComputed.base_cents)}</dd>
                        </div>
                        {taxSummary.length > 0 ? (
                          taxSummary.map((entry) => (
                            <div key={`${entry.tax_regime}-${entry.tax_rate}`}>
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
                          <div>
                            <dt>{t("bookingCharges.vat") as string}</dt>
                            <dd>{money(freshComputed.tax_cents)}</dd>
                          </div>
                        )}
                      </>
                    )}
                    <div className={classes.totalRow}>
                      <dt>{t("bookingCharges.total") as string}</dt>
                      <dd>{totalCents !== null ? money(totalCents) : "—"}</dd>
                    </div>
                  </dl>
                  {needsExemptionNote && (
                    <Textarea
                      label={t("invoices.exemptionNote") as string}
                      description={t("invoices.exemptionNoteHelp") as string}
                      value={exemptionNote}
                      maxLength={200}
                      autosize
                      minRows={2}
                      onChange={(e) => setExemptionNote(e.currentTarget.value)}
                    />
                  )}
                </FormSection>
              )}

              {blocking.length === 0 && (
                <FormSection step={stepOf("notes")} title={t("invoices.notes") as string}>
                  <Textarea
                    aria-label={t("invoices.notes") as string}
                    placeholder={t("invoices.screen.notesPlaceholder") as string}
                    value={notes}
                    maxLength={500}
                    autosize
                    minRows={2}
                    onChange={(e) => setNotes(e.currentTarget.value)}
                  />
                </FormSection>
              )}

              {stayNotOver && (
                <p className={invoicing.notice}>
                  <IconAlertTriangle size={16} />
                  <span>
                    {
                      t("invoices.warning.stay_not_over", {
                        checkOut: date(booking.to),
                        today: date(proposal.issue_date),
                        // React escapes the text already: i18next's own escaping would show "/" as "&#x2F;".
                        interpolation: { escapeValue: false },
                      }) as string
                    }
                  </span>
                </p>
              )}
              {recipientIncomplete && (
                <p className={invoicing.notice} data-tone="danger" role="alert">
                  <IconAlertCircle size={16} />
                  <span>{t("invoices.warning.recipient_incomplete") as string}</span>
                </p>
              )}
              {warnings.map((warning) => (
                <p key={warning} className={invoicing.notice}>
                  <IconAlertTriangle size={16} />
                  <span>{t(`invoices.warning.${warning}`) as string}</span>
                </p>
              ))}
              {error && (
                <p className={invoicing.notice} data-tone="danger" role="alert">
                  {error}
                </p>
              )}

              {blocking.length === 0 && (
                <StickyFormActions
                  cancelLabel={t("bookingDetails.cancel") as string}
                  onCancel={() => navigate(backTo)}
                  submitLabel={
                    mode === "issue" ? (t("invoices.issue") as string) : (t("invoices.rectifyModal.issue") as string)
                  }
                  submitting={issuing}
                  submitDisabled={recipientIncomplete}
                  submitIcon={<IconFileInvoice size={16} />}
                  hint={
                    totalCents !== null && editsLines ? `${t("bookingCharges.total")}: ${money(totalCents)}` : undefined
                  }
                />
              )}
            </>
          )}

          <p className={classes.disclaimer}>
            <IconScale size={16} />
            <span>{t("invoices.screen.disclaimer") as string}</span>
          </p>
        </FormCard>

        {!cancelled && blocking.length === 0 && (
          <aside className={classes.previewPane} aria-label={t("invoices.preview") as string}>
            <div className={classes.previewHead}>
              <span>{t("invoices.screen.previewTitle") as string}</span>
              {previewing && <Loader size="xs" />}
            </div>
            {previewError ? (
              <p className={invoicing.notice} data-tone="danger">
                {previewError}
              </p>
            ) : null}
            {!request && (
              <p className={invoicing.notice} data-tone="info">
                <IconInfoCircle size={16} />
                <span>{t("invoices.screen.previewNeedsAmounts") as string}</span>
              </p>
            )}
            {request && pdfUrl ? (
              <iframe
                className={classes.previewFrame}
                src={`${pdfUrl}#toolbar=0&navpanes=0&view=FitH`}
                title={t("invoices.preview") as string}
              />
            ) : (
              request && !previewError && <div className={classes.previewEmpty}>{t("invoices.loading") as string}</div>
            )}
          </aside>
        )}
      </div>

      <ConfirmModal
        opened={confirmOpened}
        onClose={() => setConfirmOpened(false)}
        onConfirm={handleIssue}
        loading={issuing}
        tone="indigo"
        icon={<IconFileInvoice size={20} />}
        title={
          mode === "issue"
            ? (t("invoices.confirm.title") as string)
            : (t("invoices.screen.confirmRectifyTitle") as string)
        }
        body={t("invoices.confirm.body") as string}
        confirmLabel={mode === "issue" ? (t("invoices.issue") as string) : (t("invoices.rectifyModal.issue") as string)}
        cancelLabel={t("bookingDetails.cancel") as string}
      />
    </Container>
  );
}
