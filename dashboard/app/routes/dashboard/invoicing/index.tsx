import { useEffect, useState } from "react";
import { useLoaderData, useNavigate, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Container, Pagination } from "@mantine/core";
import { IconBuildingBank, IconDownload, IconFileInvoice, IconLock } from "@tabler/icons-react";
import dayjs from "dayjs";
import type { Route } from "./+types/index";
import { ApiClient, ApiClientError, createApiConfig, handleApiError } from "~/lib/api-client";
import { formatCents } from "~/lib/money";
import { invoicePdfUrl } from "~/lib/invoicing";
import { InvoiceBookModal } from "./invoice-book-modal";
import { ListEmpty, ListHeader, ListPage, PillMenu, SearchPill, StatusPill, listClasses } from "~/components/list-kit";
import { PropertyAccessLevel } from "~/types/properties";
import type { InvoiceKind } from "~/types/invoicing";
import classes from "./invoicing.module.css";

const PAGE_SIZE = 25;
const FIRST_YEAR = 2024;

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const currentYear = dayjs().year();
  const yearParam = Number(url.searchParams.get("year"));
  const year = Number.isInteger(yearParam) && yearParam >= FIRST_YEAR && yearParam <= currentYear + 1 ? yearParam : currentYear;
  const propertyId = url.searchParams.get("property_id") || "";
  const issuerId = url.searchParams.get("issuer_id") || "";
  const kindParam = url.searchParams.get("kind");
  const kind: InvoiceKind | "" = kindParam === "invoice" || kindParam === "rectifying" ? kindParam : "";
  const query = url.searchParams.get("q") || "";
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  try {
    const apiClient = await ApiClient.createAuthenticated(request, createApiConfig());
    const [propertiesResponse, issuersResponse, invoicesResponse] = await Promise.all([
      apiClient.getProperties(),
      apiClient.getIssuers(true),
      apiClient.getInvoices({
        from: `${year}-01-01`,
        to: `${year}-12-31`,
        propertyId: propertyId || undefined,
        issuerId: issuerId || undefined,
        kind: kind || undefined,
        query: query || undefined,
        page: page - 1,
        size: PAGE_SIZE,
      }),
    ]);
    const properties = propertiesResponse.data.properties.filter(
      (p) => (p.role ?? PropertyAccessLevel.Owner) === PropertyAccessLevel.Owner,
    );
    return {
      year,
      currentYear,
      propertyId,
      issuerId,
      kind,
      query,
      page,
      properties,
      hasSharedProperties: propertiesResponse.data.properties.length > properties.length,
      issuers: issuersResponse.data.issuers,
      invoices: invoicesResponse.data.invoices,
      total: invoicesResponse.data.total ?? invoicesResponse.data.invoices.length,
      error: null,
      errorCode: null,
    };
  } catch (error) {
    const apiError = handleApiError(error);
    return {
      year,
      currentYear,
      propertyId,
      issuerId,
      kind,
      query,
      page,
      properties: [],
      hasSharedProperties: false,
      issuers: [],
      invoices: [],
      total: 0,
      error: apiError.message,
      errorCode: error instanceof ApiClientError ? error.code : null,
    };
  }
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Kasify | Invoices" }];
}

export default function InvoicesPage() {
  const data = useLoaderData<typeof loader>();
  const { year, currentYear, propertyId, issuerId, kind, page, properties, issuers, invoices, total } = data;
  const { t, i18n } = useTranslation();
  const language = i18n.language || "es";
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(data.query);
  const [exporting, setExporting] = useState(false);

  const setParams = (patch: Record<string, string>) => {
    const params = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    if (!("page" in patch)) params.delete("page");
    navigate({ search: params.toString() ? `?${params}` : "" }, { preventScrollReset: true });
  };

  // Search as the owner types, without a request per key.
  useEffect(() => {
    if (search === data.query) return;
    const timer = setTimeout(() => setParams({ q: search.trim() }), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const years: number[] = [];
  for (let y = currentYear + 1; y >= FIRST_YEAR; y--) years.push(y);
  // Compact (11/12/26) so the date column takes as little room as possible.
  const date = (value: string) =>
    new Date(`${value}T00:00:00`).toLocaleDateString(language, { day: "2-digit", month: "2-digit", year: "2-digit" });
  const issuersAction = {
    label: t("invoices.page.issuers") as string,
    icon: <IconBuildingBank size={18} stroke={2} />,
    onClick: () => navigate("/invoicing/issuers"),
  };

  if (data.error) {
    const key = data.errorCode ? `invoices.error.${data.errorCode}` : null;
    return (
      <Container fluid={true}>
        <ListPage>
          <ListHeader title={t("invoices.page.title")} />
          <p className={classes.error}>{key && t(key) !== key ? t(key) : t("invoices.loadError")}</p>
        </ListPage>
      </Container>
    );
  }

  if (properties.length === 0) {
    return (
      <Container fluid={true}>
        <ListPage>
          <ListHeader title={t("invoices.page.title")} />
          <ListEmpty
            icon={<IconLock size={26} stroke={1.75} />}
            title={t("invoices.page.emptyNotOwnerTitle")}
            text={t("invoices.page.emptyNotOwnerText")}
          />
        </ListPage>
      </Container>
    );
  }

  const filtered = !!(propertyId || issuerId || kind || data.query);

  return (
    <Container fluid={true}>
      <ListPage>
        <ListHeader
          title={t("invoices.page.title")}
          summary={t("invoices.page.subtitle")}
          secondaryAction={issuersAction}
          action={issuers.length > 0 ? { label: t("invoices.book.export") as string, onClick: () => setExporting(true) } : undefined}
        />
        <InvoiceBookModal
          opened={exporting}
          onClose={() => setExporting(false)}
          issuers={issuers}
          initialIssuerId={issuerId}
          years={years.filter((y) => y <= currentYear)}
        />

        {issuers.length === 0 ? (
          <ListEmpty
            icon={<IconBuildingBank size={26} stroke={1.75} />}
            title={t("invoices.page.noIssuerTitle")}
            text={t("invoices.page.noIssuerText")}
            action={{ label: t("issuers.add"), to: "/invoicing/issuers" }}
          />
        ) : (
          <>
            <div className={listClasses.filters}>
              <div className={listClasses.filterRow}>
                <SearchPill value={search} onChange={setSearch} placeholder={t("invoices.page.search")} />
                <PillMenu
                  label={t("reports.revenue.year")}
                  value={String(year)}
                  options={years.map((y) => ({ value: String(y), label: String(y) }))}
                  onChange={(value) => setParams({ year: value === String(currentYear) ? "" : value })}
                />
                {properties.length > 1 && (
                  <PillMenu
                    label={t("bookingsList.propertiesLabel")}
                    value={propertyId}
                    options={[
                      { value: "", label: t("bookingsList.allProperties") },
                      ...properties.map((p) => ({ value: p.id, label: p.name })),
                    ]}
                    onChange={(value) => setParams({ property_id: value })}
                    active={!!propertyId}
                  />
                )}
                {issuers.length > 1 && (
                  <PillMenu
                    label={t("invoices.issuer")}
                    value={issuerId}
                    options={[
                      { value: "", label: t("invoices.page.allIssuers") },
                      ...issuers.map((i) => ({ value: i.id, label: i.legal_name })),
                    ]}
                    onChange={(value) => setParams({ issuer_id: value })}
                    active={!!issuerId}
                  />
                )}
                <PillMenu
                  label={t("invoices.page.kind")}
                  value={kind}
                  options={[
                    { value: "", label: t("invoices.page.allKinds") },
                    { value: "invoice", label: t("invoices.kind.invoice") },
                    { value: "rectifying", label: t("invoices.kind.rectifying") },
                  ]}
                  onChange={(value) => setParams({ kind: value })}
                  active={!!kind}
                />
              </div>
            </div>

            {invoices.length === 0 ? (
              <ListEmpty
                icon={<IconFileInvoice size={26} stroke={1.75} />}
                title={t(filtered ? "invoices.page.emptyFilteredTitle" : "invoices.page.emptyTitle")}
                text={t(filtered ? "invoices.page.emptyFilteredText" : "invoices.page.emptyText")}
              />
            ) : (
              <>
                <div className={classes.tableWrap}>
                  <table className={classes.table}>
                    <thead>
                      <tr>
                        <th className={classes.date}>{t("invoices.page.date")}</th>
                        <th className={classes.numberCol}>{t("invoices.page.number")}</th>
                        <th>
                          {t("invoices.page.property")}
                          {issuers.length > 1 && <span className={classes.second}>{t("invoices.issuer")}</span>}
                        </th>
                        <th>{t("invoices.page.recipient")}</th>
                        <th className={classes.num}>
                          {t("bookingCharges.total")}
                          <span className={classes.second}>
                            {t("invoices.page.base")} · {t("invoices.page.vat")}
                          </span>
                        </th>
                        <th aria-label={t("invoices.download")} />
                      </tr>
                    </thead>
                    <tbody>
                      {invoices.map((invoice) => (
                        <tr key={invoice.id}>
                          <td className={classes.date}>{date(invoice.issue_date)}</td>
                          <td className={classes.numberCol}>
                            <span className={classes.number}>{invoice.full_number}</span>
                            {invoice.kind === "rectifying" ? (
                              <span className={classes.kind}>
                                <StatusPill tone="warning">{t("invoices.kind.rectifying")}</StatusPill>
                              </span>
                            ) : (
                              invoice.type === "simplified" && (
                                <span className={classes.kind}>
                                  <StatusPill>{t("invoices.type.simplified")}</StatusPill>
                                </span>
                              )
                            )}
                          </td>
                          <td>
                            {invoice.property_name}
                            {issuers.length > 1 && <span className={classes.second}>{invoice.issuer_name}</span>}
                          </td>
                          <td>
                            {invoice.recipient_name ? (
                              <span className={classes.recipient} title={invoice.recipient_name}>
                                {invoice.recipient_name}
                              </span>
                            ) : (
                              <span className={classes.muted}>—</span>
                            )}
                          </td>
                          <td className={classes.num}>
                            <span className={classes.total}>
                              {formatCents(invoice.total_cents, invoice.currency, language)}
                            </span>
                            <span className={classes.second}>
                              {formatCents(invoice.base_cents, invoice.currency, language)} ·{" "}
                              {formatCents(invoice.tax_cents, invoice.currency, language)}
                            </span>
                          </td>
                          <td className={classes.num}>
                            <a
                              className={classes.download}
                              href={invoicePdfUrl(invoice.id)}
                              aria-label={t("invoices.download")}
                              title={t("invoices.download")}
                            >
                              <IconDownload size={16} />
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {total > PAGE_SIZE && (
                  <Pagination
                    className={classes.pagination}
                    total={Math.ceil(total / PAGE_SIZE)}
                    value={page}
                    onChange={(value) => setParams({ page: value > 1 ? String(value) : "" })}
                  />
                )}
              </>
            )}
          </>
        )}
      </ListPage>
    </Container>
  );
}
