import { type ReactNode, useEffect, useMemo, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import {
  IconArrowRight,
  IconDownload,
  IconInfoCircle,
  IconMail,
  IconUserPlus,
} from "@tabler/icons-react";
import { ApiClient, createApiConfig } from "~/lib/api-client";
import { formatCents } from "~/lib/money";
import { invoicePdfUrl, translateApiError } from "~/lib/invoicing";
import { SendInvoiceEmailModal } from "~/components/invoicing/SendInvoiceEmailModal";
import type { Invoice, InvoiceBlocker, InvoiceEmail, InvoiceProposal, InvoiceSummary } from "~/types/invoicing";
import invoicing from "~/components/invoicing/invoicing.module.css";
import shared from "~/components/details-drawer/details-drawer.module.css";

const classes = { ...shared, ...invoicing };

interface InvoiceSectionProps {
  bookingId: string;
  invoices: InvoiceSummary[] | null | undefined;
  // Changes when the charges change, so the proposal is computed again.
  chargesKey: string;
}

/**
 * The booking's invoices with their PDFs, or what blocks invoicing. Issuing and rectifying happen
 * on the invoice screen, /bookings/:id/invoice (specs/invoicing.md). Owner only.
 */
export function InvoiceSection({ bookingId, invoices, chargesKey }: InvoiceSectionProps) {
  const { t, i18n } = useTranslation();
  const language = i18n.language || "es";
  const apiClient = useMemo(() => ApiClient.createFromBrowser(createApiConfig()), []);
  const hasInvoices = (invoices?.length ?? 0) > 0;
  const invoicesKey = (invoices ?? []).map((i) => i.id).join(",");

  const [proposal, setProposal] = useState<InvoiceProposal | null>(null);
  const [chain, setChain] = useState<Invoice[] | null>(null);
  const [suggestedEmail, setSuggestedEmail] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoadError(null);
    const load = hasInvoices
      ? apiClient.getBookingInvoices(bookingId).then((r) => {
          if (!active) return;
          setChain(r.data.invoices);
          setSuggestedEmail(r.data.suggested_email ?? null);
        })
      : apiClient.getInvoiceProposal(bookingId).then((r) => active && setProposal(r.data));
    load.catch((err) => active && setLoadError(translateApiError(t, err, "invoices.loadError")));
    return () => {
      active = false;
    };
  }, [bookingId, hasInvoices, invoicesKey, chargesKey, apiClient]);

  const money = (cents: number, currency = "EUR") => formatCents(cents, currency, language);

  if (loadError) return <p className={classes.notice} data-tone="danger">{loadError}</p>;

  if (hasInvoices) {
    if (!chain) return <p className={classes.invoiceMeta}>{t("invoices.loading") as string}</p>;
    return (
      <IssuedInvoices
        bookingId={bookingId}
        chain={chain}
        money={money}
        suggestedEmail={suggestedEmail}
        onSent={(invoiceId, email) =>
          setChain((prev) =>
            prev?.map((invoice) =>
              invoice.id === invoiceId ? { ...invoice, emails: [...invoice.emails, email] } : invoice,
            ) ?? prev,
          )
        }
      />
    );
  }

  if (!proposal) return <p className={classes.invoiceMeta}>{t("invoices.loading") as string}</p>;
  return <NotInvoiced bookingId={bookingId} proposal={proposal} />;
}

/**
 * No invoice yet: an empty state that says what blocks it (owner stay, no issuer, nothing to
 * invoice) or leads to the invoice screen, where the owner reviews and issues it.
 */
function NotInvoiced({ bookingId, proposal }: { bookingId: string; proposal: InvoiceProposal }) {
  const { t } = useTranslation();
  const blocked = (blocker: InvoiceBlocker) => proposal.blocking.includes(blocker);

  if (blocked("owner_stay")) {
    return (
      <InvoiceEmpty
        title={t("invoices.empty.ownerStayTitle") as string}
        text={t("invoices.blocking.owner_stay") as string}
      />
    );
  }
  if (blocked("no_charges") || blocked("zero_total")) {
    return (
      <InvoiceEmpty
        title={t("invoices.empty.nothingTitle") as string}
        text={t(`invoices.blocking.${blocked("no_charges") ? "no_charges" : "zero_total"}`) as string}
      />
    );
  }

  if (blocked("no_issuer")) {
    return (
      <InvoiceEmpty
        title={t("invoices.empty.noIssuerTitle") as string}
        text={t("invoices.blocking.no_issuer") as string}
        action={
          <Link to="/invoicing/issuers" className={classes.primaryLink}>
            <IconUserPlus size={16} /> {t("invoices.blocking.addIssuer") as string}
          </Link>
        }
      />
    );
  }

  return (
    <InvoiceEmpty
      title={t("invoices.empty.readyTitle") as string}
      text={t("invoices.empty.readyText") as string}
      action={
        <Link to={`/bookings/${bookingId}/invoice`} className={classes.primaryLink}>
          {t("invoices.empty.prepare") as string} <IconArrowRight size={16} />
        </Link>
      }
    />
  );
}

function InvoiceEmpty({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className={classes.empty}>
      <p className={classes.emptyTitle}>{title}</p>
      <p className={classes.emptyText}>{text}</p>
      {action}
    </div>
  );
}

/** The last time [invoice] was emailed, as a line under it (INV-011). */
function lastEmailLine(email: InvoiceEmail | undefined, t: TFunction, language: string) {
  if (!email) return null;
  const when = new Date(email.created_at).toLocaleDateString(language);
  return {
    tone: email.status === "failed" ? "danger" : undefined,
    text: t(`invoices.email.status.${email.status}`, { email: email.email, date: when }) as string,
  };
}

function IssuedInvoices({
  bookingId,
  chain,
  money,
  suggestedEmail,
  onSent,
}: {
  bookingId: string;
  chain: Invoice[];
  money: (cents: number, currency?: string) => string;
  suggestedEmail: string | null;
  onSent: (invoiceId: string, email: InvoiceEmail) => void;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.language || "es";
  const [sending, setSending] = useState<Invoice | null>(null);
  const original = chain.find((invoice) => invoice.kind === "invoice");
  const cancelled = chain.some((invoice) => invoice.rectification_reason === "booking_cancelled");
  const date = (value: string) => new Date(`${value}T00:00:00`).toLocaleDateString(language);

  return (
    <div className={classes.fields}>
      <ul className={classes.invoiceList}>
        {chain.map((invoice) => (
          <li key={invoice.id} className={classes.invoiceItem}>
            <div className={classes.invoiceMain}>
              <span className={classes.invoiceNumber}>{invoice.full_number}</span>
              <span className={classes.invoiceMeta}>
                {invoice.kind === "rectifying"
                  ? (t(`invoices.reason.${invoice.rectification_reason ?? "other"}`) as string)
                  : (t(`invoices.type.${invoice.type}`) as string)}{" "}
                · {date(invoice.issue_date)}
                {invoice.recipient?.name ? ` · ${invoice.recipient.name}` : ""}
              </span>
              {(() => {
                const line = lastEmailLine(invoice.emails[invoice.emails.length - 1], t, language);
                return (
                  line && (
                    <span className={classes.invoiceMeta} data-tone={line.tone}>
                      {line.text}
                    </span>
                  )
                );
              })()}
            </div>
            <span className={classes.invoiceAmount}>{money(invoice.total_cents, invoice.currency)}</span>
            <a
              className={classes.iconLink}
              href={invoicePdfUrl(invoice.id)}
              aria-label={t("invoices.download") as string}
              title={t("invoices.download") as string}
            >
              <IconDownload size={16} />
            </a>
            <button
              type="button"
              className={classes.iconLink}
              onClick={() => setSending(invoice)}
              aria-label={t("invoices.email.action") as string}
              title={t("invoices.email.action") as string}
            >
              <IconMail size={16} />
            </button>
          </li>
        ))}
      </ul>
      <SendInvoiceEmailModal
        invoice={sending}
        suggestedEmail={suggestedEmail}
        onClose={() => setSending(null)}
        onSent={onSent}
      />
      {cancelled ? (
        <p className={classes.notice} data-tone="info">
          <IconInfoCircle size={16} />
          <span>{t("invoices.cancelledNote") as string}</span>
        </p>
      ) : (
        original && (
          <div className={classes.actions}>
            <Link to={`/bookings/${bookingId}/invoice`} className={classes.secondaryLink}>
              {t("invoices.rectify") as string}
            </Link>
          </div>
        )
      )}
    </div>
  );
}
