import { Select, Stack, Text, UnstyledButton } from "@mantine/core";
import { IconArrowBackUp, IconStarFilled } from "@tabler/icons-react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { emptyRecipient } from "~/lib/invoicing";
import type { InvoiceProposal, InvoiceRecipient, TaxId } from "~/types/invoicing";
import classes from "./invoicing.module.css";

/** Where the invoice's customer data comes from. */
export type RecipientSourceKind = "checkin" | "guest" | "invoice" | "booking" | "other";

export type RecipientSource = {
  value: string;
  kind: RecipientSourceKind;
  // Shown in the field once picked: the customer's name, or what to do.
  label: string;
  // Second line in the list: the tax ID, or where the data comes from.
  detail: string | null;
  // Under the field once picked: what these data are.
  hint: string;
  // The data it starts with.
  recipient: InvoiceRecipient;
};

const CHECKIN = "checkin";
const ORIGINAL_INVOICE = "invoice";
const BOOKING = "booking";
const OTHER = "other";

function taxIdText(t: TFunction, taxId: TaxId | null | undefined): string | null {
  if (!taxId?.number) return null;
  return `${t(`invoices.taxIdType.${taxId.type}`) as string} ${taxId.number}`;
}

/**
 * Every source of customer data for the invoice, in the order the owner most likely wants them:
 * what the guest asked for at check-in (INV-010), the registered guests, the corrected invoice's
 * customer, the booking's main guest when nobody registered, and other data typed by hand.
 */
export function recipientSources(
  t: TFunction,
  proposal: InvoiceProposal,
  rectified: { number: string; recipient: InvoiceRecipient | null } | null,
): RecipientSource[] {
  const sources: RecipientSource[] = [];
  const guests = proposal.guests ?? [];
  const request = proposal.checkin_request ?? null;
  const askingGuestId = request?.choice === "guest" ? request.guest_id : null;

  if (request?.choice === "other" && request.recipient) {
    sources.push({
      value: CHECKIN,
      kind: "checkin",
      label: request.recipient.name,
      detail: taxIdText(t, request.recipient.tax_id) ?? (t("invoices.source.noTaxId") as string),
      hint: t("invoices.source.checkinHint") as string,
      recipient: request.recipient,
    });
  }
  guests.forEach((guest, index) => {
    const asked = guest.guest_id === askingGuestId;
    const number = t("invoices.source.guestNumber", { number: index + 1 }) as string;
    sources.push({
      value: guest.guest_id,
      kind: asked ? "checkin" : "guest",
      label: `${guest.recipient.name} · ${number}`,
      detail: taxIdText(t, guest.recipient.tax_id),
      hint: t(asked ? "invoices.source.checkinGuestHint" : "invoices.source.guestHint") as string,
      recipient: guest.recipient,
    });
  });
  if (rectified?.recipient) {
    sources.push({
      value: ORIGINAL_INVOICE,
      kind: "invoice",
      label: rectified.recipient.name,
      detail: t("invoices.source.invoiceDetail", { number: rectified.number }) as string,
      hint: t("invoices.source.invoiceHint", { number: rectified.number }) as string,
      recipient: rectified.recipient,
    });
  }
  // Nobody registered yet: the booking only knows its main guest's name.
  if (guests.length === 0 && !request && !rectified && proposal.recipient?.name) {
    sources.push({
      value: BOOKING,
      kind: "booking",
      label: proposal.recipient.name,
      detail: t("invoices.source.bookingDetail") as string,
      hint: t("invoices.source.bookingHint") as string,
      recipient: proposal.recipient,
    });
  }
  sources.push({
    value: OTHER,
    kind: "other",
    label: t("invoices.source.other") as string,
    detail: null,
    hint: t(guests.length === 0 ? "invoices.recipient.noGuests" : "invoices.source.otherHint") as string,
    recipient: emptyRecipient,
  });
  return sources;
}

/**
 * The source picked when the screen opens: the corrected invoice's customer when rectifying,
 * otherwise what the guest asked for, else the first guest, else the booking's main guest.
 */
export function defaultRecipientSource(sources: RecipientSource[], rectifying: boolean): string {
  const first = (kind: RecipientSourceKind) => sources.find((source) => source.kind === kind)?.value;
  if (rectifying) return first("invoice") ?? OTHER;
  return first("checkin") ?? first("guest") ?? first("booking") ?? OTHER;
}

const GROUPS: RecipientSourceKind[] = ["checkin", "guest", "invoice", "booking", "other"];

interface RecipientSourcePickerProps {
  sources: RecipientSource[];
  value: string;
  onChange: (value: string) => void;
  // The picked source's data were edited: offers to bring them back.
  edited: boolean;
  onRestore: () => void;
}

/**
 * "Bill to": one list with every source of customer data, grouped, what the guest asked for at
 * check-in first and starred. Switching keeps what was typed in each source.
 */
export function RecipientSourcePicker({ sources, value, onChange, edited, onRestore }: RecipientSourcePickerProps) {
  const { t } = useTranslation();
  const byValue = new Map(sources.map((source) => [source.value, source]));
  const picked = byValue.get(value);
  const starred = picked?.kind === "checkin";
  const data = GROUPS.map((kind) => ({
    group: t(`invoices.source.group.${kind}`) as string,
    items: sources.filter((source) => source.kind === kind).map((source) => ({ value: source.value, label: source.label })),
  })).filter((group) => group.items.length > 0);

  return (
    <Stack gap={6}>
      <Select
        label={t("invoices.recipient.billTo") as string}
        value={value}
        allowDeselect={false}
        data={data}
        maxDropdownHeight={320}
        leftSection={starred ? <IconStarFilled size={14} className={classes.checkinStar} /> : undefined}
        // The theme pads every Select's input inline (root.tsx), which hides Mantine's room for the
        // left section: leave it again for the star.
        styles={starred ? { input: { padding: "10px 12px 10px 34px" } } : undefined}
        onChange={(next) => next && onChange(next)}
        renderOption={({ option }) => {
          const source = byValue.get(option.value);
          return (
            <Stack gap={0}>
              <Text size="sm" className={classes.sourceLabel}>
                {source?.kind === "checkin" && <IconStarFilled size={12} className={classes.checkinStar} />}
                {option.label}
              </Text>
              {source?.detail && (
                <Text size="xs" c="dimmed">
                  {source.detail}
                </Text>
              )}
            </Stack>
          );
        }}
      />
      {picked && (
        <div className={classes.sourceHint} data-kind={picked.kind}>
          <span>{picked.hint}</span>
          {edited && (
            <UnstyledButton className={classes.restoreLink} onClick={onRestore}>
              <IconArrowBackUp size={14} />
              {t("invoices.source.restore") as string}
            </UnstyledButton>
          )}
        </div>
      )}
    </Stack>
  );
}
