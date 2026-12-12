import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Select } from "@mantine/core";
import dayjs from "dayjs";
import { ApiClient, createApiConfig } from "~/lib/api-client";
import { translateApiError } from "~/lib/invoicing";
import { KitButton, ModalHead, kitInputClassNames, kitModalProps, modalClasses } from "~/components/modal-kit";
import type { Issuer } from "~/types/invoicing";

// "1".."4": a quarter; "year": the whole year.
type Period = "1" | "2" | "3" | "4" | "year";

/**
 * The period a gestoría most likely wants: in the first 20 days of a quarter, the one just ended
 * (the 303 is filed then); otherwise the current one.
 */
function defaultPeriod(): { year: number; period: Period } {
  const today = dayjs();
  const quarter = Math.floor(today.month() / 3) + 1;
  const quarterStart = today.month((quarter - 1) * 3).date(1);
  if (today.diff(quarterStart, "day") < 20) {
    return quarter === 1 ? { year: today.year() - 1, period: "4" } : { year: today.year(), period: String(quarter - 1) as Period };
  }
  return { year: today.year(), period: String(quarter) as Period };
}

function range(year: number, period: Period): { from: string; to: string } {
  if (period === "year") return { from: `${year}-01-01`, to: `${year}-12-31` };
  const start = dayjs(new Date(year, (Number(period) - 1) * 3, 1));
  return { from: start.format("YYYY-MM-DD"), to: start.add(3, "month").subtract(1, "day").format("YYYY-MM-DD") };
}

/** The file name the API sends in Content-Disposition, or a fallback. */
function fileName(headers: Headers, fallback: string): string {
  const match = /filename="?([^";]+)"?/.exec(headers.get("content-disposition") ?? "");
  return match?.[1] ?? fallback;
}

/** Exports the invoice book of an issuer for a quarter or a year (INV-009) as a ZIP. */
export function InvoiceBookModal({
  opened,
  onClose,
  issuers,
  initialIssuerId,
  years,
}: {
  opened: boolean;
  onClose: () => void;
  issuers: Issuer[];
  initialIssuerId: string;
  years: number[];
}) {
  const { t } = useTranslation();
  const apiClient = useMemo(() => ApiClient.createFromBrowser(createApiConfig()), []);
  const initial = useMemo(defaultPeriod, []);
  const [issuerId, setIssuerId] = useState("");
  const [year, setYear] = useState(initial.year);
  const [period, setPeriod] = useState<Period>(initial.period);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wasOpened, setWasOpened] = useState(false);

  // Each time it opens: the issuer filtered on the page, else the default one.
  if (opened !== wasOpened) {
    setWasOpened(opened);
    if (opened) {
      setIssuerId(initialIssuerId || issuers.find((i) => i.is_default)?.id || issuers[0]?.id || "");
      setError(null);
    }
  }

  const handleDownload = async () => {
    setDownloading(true);
    setError(null);
    try {
      const { from, to } = range(year, period);
      const response = await apiClient.downloadInvoiceBook(issuerId, from, to);
      const url = URL.createObjectURL(response.data);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName(response.headers, `facturas-${from}_${to}.zip`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onClose();
    } catch (err) {
      setError(translateApiError(t, err, "invoices.book.error"));
    } finally {
      setDownloading(false);
    }
  };

  const periodOptions = [
    { value: "1", label: t("invoices.book.quarter", { quarter: 1 }) as string },
    { value: "2", label: t("invoices.book.quarter", { quarter: 2 }) as string },
    { value: "3", label: t("invoices.book.quarter", { quarter: 3 }) as string },
    { value: "4", label: t("invoices.book.quarter", { quarter: 4 }) as string },
    { value: "year", label: t("invoices.book.wholeYear") as string },
  ];

  return (
    <Modal {...kitModalProps} opened={opened} onClose={downloading ? () => {} : onClose} size={520}>
      <div className={modalClasses.body}>
        <ModalHead
          title={t("invoices.book.title") as string}
          subtitle={t("invoices.book.subtitle") as string}
          onClose={downloading ? undefined : onClose}
        />
        <div className={modalClasses.form}>
          {issuers.length > 1 && (
            <Select
              classNames={kitInputClassNames}
              label={t("invoices.issuer") as string}
              value={issuerId}
              allowDeselect={false}
              comboboxProps={{ withinPortal: false }}
              data={issuers.map((i) => ({ value: i.id, label: `${i.legal_name} · ${i.tax_id}` }))}
              onChange={(value) => value && setIssuerId(value)}
            />
          )}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Select
              classNames={kitInputClassNames}
              label={t("reports.revenue.year") as string}
              value={String(year)}
              allowDeselect={false}
              comboboxProps={{ withinPortal: false }}
              data={years.map((y) => ({ value: String(y), label: String(y) }))}
              onChange={(value) => value && setYear(Number(value))}
            />
            <Select
              classNames={kitInputClassNames}
              label={t("invoices.book.period") as string}
              value={period}
              allowDeselect={false}
              comboboxProps={{ withinPortal: false }}
              data={periodOptions}
              onChange={(value) => value && setPeriod(value as Period)}
            />
          </div>
          <div className={modalClasses.note}>{t("invoices.book.contents")}</div>
          {error && (
            <p className={modalClasses.formError} role="alert">
              {error}
            </p>
          )}
        </div>
        <div className={modalClasses.footer}>
          <KitButton variant="secondary" onClick={onClose} disabled={downloading}>
            {t("bookingDetails.cancel")}
          </KitButton>
          <KitButton onClick={handleDownload} loading={downloading} disabled={!issuerId}>
            {t("invoices.book.download")}
          </KitButton>
        </div>
      </div>
    </Modal>
  );
}
