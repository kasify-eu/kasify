import { Paper, Radio, Stack, Text, TextInput } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { RecipientFields } from "~/components/invoicing/RecipientFields";
import { inferRecipientKind } from "~/lib/invoicing";
import type { CheckinInvoiceAnswer } from "~/types/checkin";
import type { InvoiceRecipient, InvoiceRequestChoice } from "~/types/invoicing";

const CHOICES: InvoiceRequestChoice[] = ["guest", "other"];
const EMAIL_REGEX = /^[A-Za-z0-9+_.-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

/** The guest's answer while they fill the form: no choice yet is a valid "no answer". */
export type InvoiceAnswerDraft = {
  choice: InvoiceRequestChoice | null;
  recipient: InvoiceRecipient;
  email: string;
};

export const EMPTY_INVOICE_ANSWER: InvoiceAnswerDraft = {
  choice: null,
  recipient: { kind: "person", name: "", country: "" },
  email: "",
};

const typesRecipient = (choice: InvoiceRequestChoice | null) => choice === "other";

/** The translation key of what's missing in [draft], or null when it can be sent. */
export function invoiceAnswerError(draft: InvoiceAnswerDraft): string | null {
  const email = draft.email.trim();
  if (email && !EMAIL_REGEX.test(email)) return "checkinGuest.invoice.invalidEmail";
  if (!typesRecipient(draft.choice)) return null;
  const r = draft.recipient;
  const blank = (value?: string | null) => !value || !value.trim();
  if (blank(r.name) || blank(r.address) || blank(r.postal_code) || blank(r.city) || blank(r.country)) {
    return "checkinGuest.invoice.incomplete";
  }
  // A tax ID needs the country that issued it (the API rejects it otherwise).
  if (!blank(r.tax_id?.number) && blank(r.tax_id?.country)) return "checkinGuest.invoice.taxIdCountryRequired";
  return null;
}

/** What the registration request carries; undefined when the guest didn't answer. */
export function toInvoiceAnswer(draft: InvoiceAnswerDraft): CheckinInvoiceAnswer | undefined {
  if (!draft.choice) return undefined;
  const email = draft.email.trim() || null;
  if (!typesRecipient(draft.choice)) return { choice: draft.choice, email };
  const taxId = draft.recipient.tax_id?.number.trim() ? draft.recipient.tax_id : null;
  return {
    choice: draft.choice,
    email,
    // A company NIF or a VAT number makes it a company; the API infers it the same way.
    recipient: { ...draft.recipient, kind: inferRecipientKind(taxId), tax_id: taxId },
  };
}

interface InvoiceQuestionProps {
  value: InvoiceAnswerDraft;
  onChange: (value: InvoiceAnswerDraft) => void;
  // Translation key of the validation error, if any.
  error?: string | null;
  header: React.ReactNode;
}

/**
 * "Who should the invoice be made out to?", asked of the booking's first guest when the property
 * issues invoices. Optional: without an answer the owner proposes the main guest's data.
 */
export function InvoiceQuestion({ value, onChange, error, header }: InvoiceQuestionProps) {
  const { t } = useTranslation();
  const set = (patch: Partial<InvoiceAnswerDraft>) => onChange({ ...value, ...patch });

  return (
    <Paper
      p={{ base: 0, xs: "lg" }}
      radius="md"
      bg={{ base: "transparent", xs: "gray.0" }}
      bd={{ base: 0, xs: "1px solid var(--mantine-color-gray-3)" }}
    >
      {header}
      <Text size="xs" c="dimmed" mb="md">
        {t("checkinGuest.invoice.hint")}
      </Text>
      <Radio.Group
        value={value.choice ?? ""}
        onChange={(choice) => set({ choice: choice as InvoiceRequestChoice })}
      >
        <Stack gap="sm">
          {CHOICES.map((choice) => (
            <Radio
              key={choice}
              value={choice}
              label={t(`checkinGuest.invoice.choice.${choice}`)}
              description={t(`checkinGuest.invoice.choiceHint.${choice}`)}
            />
          ))}
        </Stack>
      </Radio.Group>

      {typesRecipient(value.choice) && (
        <Stack gap="md" mt="lg">
          <RecipientFields
            value={value.recipient}
            onChange={(recipient) => set({ recipient })}
          />
        </Stack>
      )}
      {value.choice && (
        <TextInput
          mt="md"
          label={t("checkinGuest.invoice.email")}
          description={t(
            value.choice === "guest" ? "checkinGuest.invoice.emailHintGuest" : "checkinGuest.invoice.emailHint",
          )}
          inputMode="email"
          autoCapitalize="none"
          value={value.email}
          maxLength={200}
          onChange={(e) => set({ email: e.currentTarget.value })}
        />
      )}
      {error && (
        <Text size="sm" c="red.7" mt="sm">
          {t(error)}
        </Text>
      )}
    </Paper>
  );
}
