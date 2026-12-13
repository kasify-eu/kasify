import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Select, TextInput } from "@mantine/core";
import { ApiClient, createApiConfig } from "~/lib/api-client";
import { translateApiError } from "~/lib/invoicing";
import { showSuccessToast } from "~/lib/toast";
import { KitButton, ModalHead, kitInputClassNames, kitModalProps, modalClasses } from "~/components/modal-kit";
import type { EmailLocale, Invoice, InvoiceEmail } from "~/types/invoicing";

const EMAIL_REGEX = /^[A-Za-z0-9+_.-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

/**
 * Emails an issued invoice with its PDF attached (INV-011). The address starts with the one the
 * guest gave at check-in, else the guest's; the language with the one used last for this invoice.
 */
export function SendInvoiceEmailModal({
  invoice,
  suggestedEmail,
  onClose,
  onSent,
}: {
  // The invoice to send; null keeps the modal closed.
  invoice: Invoice | null;
  suggestedEmail?: string | null;
  onClose: () => void;
  onSent: (invoiceId: string, email: InvoiceEmail) => void;
}) {
  const { t, i18n } = useTranslation();
  const apiClient = useMemo(() => ApiClient.createFromBrowser(createApiConfig()), []);
  const [email, setEmail] = useState("");
  const [locale, setLocale] = useState<EmailLocale>("es");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openedFor, setOpenedFor] = useState<string | null>(null);

  // Each time it opens for an invoice: the last address it went to, else the suggested one.
  const invoiceId = invoice?.id ?? null;
  if (invoiceId !== openedFor) {
    setOpenedFor(invoiceId);
    if (invoice) {
      const last = invoice.emails[invoice.emails.length - 1];
      setEmail(last?.email ?? suggestedEmail ?? "");
      setLocale(last?.locale ?? (i18n.language?.startsWith("en") ? "en" : "es"));
      setError(null);
    }
  }

  const handleSend = async () => {
    if (!invoice) return;
    const address = email.trim();
    if (!EMAIL_REGEX.test(address)) {
      setError(t("invoices.email.invalid") as string);
      return;
    }
    setSending(true);
    setError(null);
    try {
      const response = await apiClient.sendInvoiceEmail(invoice.id, { email: address, locale });
      onSent(invoice.id, response.data);
      showSuccessToast(t("invoices.email.sent", { number: invoice.full_number, email: address }) as string);
      onClose();
    } catch (err) {
      setError(translateApiError(t, err, "invoices.email.error"));
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal {...kitModalProps} opened={!!invoice} onClose={sending ? () => {} : onClose} size={480}>
      <div className={modalClasses.body}>
        <ModalHead
          title={t("invoices.email.title", { number: invoice?.full_number ?? "" }) as string}
          subtitle={t("invoices.email.subtitle") as string}
          onClose={sending ? undefined : onClose}
        />
        <div className={modalClasses.form}>
          <TextInput
            classNames={kitInputClassNames}
            label={t("invoices.email.to") as string}
            type="email"
            inputMode="email"
            autoCapitalize="none"
            value={email}
            maxLength={200}
            data-autofocus
            onChange={(e) => setEmail(e.currentTarget.value)}
          />
          <Select
            classNames={kitInputClassNames}
            label={t("invoices.email.language") as string}
            value={locale}
            allowDeselect={false}
            comboboxProps={{ withinPortal: false }}
            data={[
              { value: "es", label: t("invoices.email.languageEs") as string },
              { value: "en", label: t("invoices.email.languageEn") as string },
            ]}
            onChange={(value) => value && setLocale(value as EmailLocale)}
          />
          <div className={modalClasses.note}>
            {t(invoice?.issuer.email ? "invoices.email.replyTo" : "invoices.email.noReplyTo", {
              email: invoice?.issuer.email ?? "",
            })}
          </div>
          {error && (
            <p className={modalClasses.formError} role="alert">
              {error}
            </p>
          )}
        </div>
        <div className={modalClasses.footer}>
          <KitButton variant="secondary" onClick={onClose} disabled={sending}>
            {t("common.cancel") as string}
          </KitButton>
          <KitButton onClick={handleSend} loading={sending}>
            {t("invoices.email.send") as string}
          </KitButton>
        </div>
      </div>
    </Modal>
  );
}
