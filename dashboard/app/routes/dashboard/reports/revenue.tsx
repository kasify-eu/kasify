import { useLoaderData, useNavigate, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Container } from "@mantine/core";
import { IconAlertTriangle, IconBuildingCommunity, IconLock } from "@tabler/icons-react";
import dayjs from "dayjs";
import type { Route } from "./+types/revenue";
import { ApiClient, ApiClientError, createApiConfig, handleApiError } from "~/lib/api-client";
import { formatCents, formatRate } from "~/lib/money";
import { propertyColor } from "~/lib/agenda";
import { ListEmpty, ListHeader, ListPage, PillMenu, listClasses } from "~/components/list-kit";
import type { RevenueMonth, RevenueReport } from "~/types/booking-charges";
import { PropertyAccessLevel } from "~/types/properties";
import classes from "./revenue.module.css";

const FIRST_YEAR = 2024;

function yearFrom(value: string | null, currentYear: number): number {
  const year = Number(value);
  return Number.isInteger(year) && year >= FIRST_YEAR && year <= currentYear + 1 ? year : currentYear;
}

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const currentYear = dayjs().year();
  const year = yearFrom(url.searchParams.get("year"), currentYear);
  const propertyId = url.searchParams.get("property_id") || undefined;
  try {
    const apiClient = await ApiClient.createAuthenticated(request, createApiConfig());
    const propertiesResponse = await apiClient.getProperties();
    // The report only covers the caller's own properties: the API returns role "owner" for those
    // (a missing role is treated the same way, as elsewhere in the dashboard).
    const properties = propertiesResponse.data.properties.filter(
      (p) => (p.role ?? PropertyAccessLevel.Owner) === PropertyAccessLevel.Owner,
    );
    const ownProperty = propertyId && properties.some((p) => p.id === propertyId) ? propertyId : undefined;
    const report =
      properties.length > 0
        ? (
            await apiClient.getRevenueReport({
              from: `${year}-01-01`,
              to: `${year}-12-31`,
              propertyId: ownProperty,
            })
          ).data
        : null;
    // Crew on someone else's properties: they have properties, just none of their own to report on.
    const hasSharedProperties = propertiesResponse.data.properties.length > properties.length;
    return {
      year,
      currentYear,
      propertyId: ownProperty ?? "",
      properties,
      hasSharedProperties,
      report,
      error: null,
      errorCode: null,
    };
  } catch (error) {
    const apiError = handleApiError(error);
    return {
      year,
      currentYear,
      propertyId: "",
      properties: [],
      hasSharedProperties: false,
      report: null,
      error: apiError.message,
      errorCode: error instanceof ApiClientError ? error.code : null,
    };
  }
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Kasify | Revenue" }];
}

export default function RevenueReportPage() {
  const { year, currentYear, propertyId, properties, hasSharedProperties, report, error, errorCode } =
    useLoaderData<typeof loader>();
  const { t, i18n } = useTranslation();
  const language = i18n.language || "es";
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const setParam = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams);
    if (value) params.set(key, value);
    else params.delete(key);
    navigate({ search: params.toString() ? `?${params}` : "" }, { preventScrollReset: true });
  };

  const years: number[] = [];
  for (let y = currentYear + 1; y >= FIRST_YEAR; y--) years.push(y);
  const propertyIds = properties.map((p) => p.id);

  if (error) {
    const key = errorCode ? `reports.error.${errorCode}` : null;
    return (
      <Container fluid={true}>
        <ListPage>
          <ListHeader title={t("reports.revenue.title")} />
          <p className={classes.error}>{key && t(key) !== key ? t(key) : t("reports.revenue.loadError")}</p>
        </ListPage>
      </Container>
    );
  }

  return (
    <Container fluid={true}>
      <ListPage>
        <ListHeader title={t("reports.revenue.title")} summary={t("reports.revenue.subtitle")} />

        {properties.length === 0 || !report ? (
          hasSharedProperties ? (
            <ListEmpty
              icon={<IconLock size={26} stroke={1.75} />}
              title={t("reports.revenue.emptyNotOwnerTitle")}
              text={t("reports.revenue.emptyNotOwnerSubtitle")}
            />
          ) : (
            <ListEmpty
              icon={<IconBuildingCommunity size={26} stroke={1.75} />}
              title={t("reports.revenue.emptyNoPropertiesTitle")}
              text={t("reports.revenue.emptyNoPropertiesSubtitle")}
              action={{ label: t("calendar.addProperty"), to: "/properties/new" }}
            />
          )
        ) : (
          <>
            <div className={listClasses.filters}>
              <div className={listClasses.filterRow}>
                <PillMenu
                  label={t("reports.revenue.year")}
                  value={String(year)}
                  options={years.map((y) => ({ value: String(y), label: String(y) }))}
                  onChange={(value) => setParam("year", value === String(currentYear) ? "" : value)}
                />
                {properties.length > 1 && (
                  <PillMenu
                    label={t("bookingsList.propertiesLabel")}
                    value={propertyId}
                    options={[
                      { value: "", label: t("bookingsList.allProperties") },
                      ...properties.map((p) => ({ value: p.id, label: p.name, color: propertyColor(p.id, propertyIds) })),
                    ]}
                    onChange={(value) => setParam("property_id", value)}
                    active={!!propertyId}
                  />
                )}
              </div>
            </div>

            <ReportBody report={report} language={language} />
          </>
        )}
      </ListPage>
    </Container>
  );
}

function ReportBody({ report, language }: { report: RevenueReport; language: string }) {
  const { t } = useTranslation();
  const money = (cents: number) => formatCents(cents, report.currency, language);
  const monthName = (month: string) => {
    const label = dayjs(`${month}-01`).toDate().toLocaleDateString(language, { month: "long" });
    return label.charAt(0).toUpperCase() + label.slice(1);
  };
  const rates = (month: RevenueMonth) =>
    month.by_rate.map((r) => `${formatRate(r.tax_rate, language)}: ${money(r.tax_cents)}`).join(" · ");

  return (
    <>
      <div className={classes.tiles}>
        <div className={classes.tile}>
          <span className={classes.tileLabel}>{t("reports.revenue.total")}</span>
          <span className={classes.tileValue}>{money(report.totals.total_cents)}</span>
          <span className={classes.tileSub}>{t("reports.revenue.bookingsCount", { count: report.totals.bookings })}</span>
        </div>
        <div className={classes.tile}>
          <span className={classes.tileLabel}>{t("reports.revenue.base")}</span>
          <span className={classes.tileValue}>{money(report.totals.base_cents)}</span>
        </div>
        <div className={classes.tile}>
          <span className={classes.tileLabel}>{t("reports.revenue.vat")}</span>
          <span className={classes.tileValue}>{money(report.totals.tax_cents)}</span>
          <span className={classes.tileSub}>{t("reports.revenue.vatHelp")}</span>
        </div>
      </div>

      {report.missing_charges > 0 && (
        <p className={classes.notice}>
          <IconAlertTriangle size={16} />
          <span>{t("reports.revenue.missingCharges", { count: report.missing_charges })}</span>
        </p>
      )}

      {report.months.length === 0 ? (
        <p className={classes.empty}>{t("reports.revenue.emptyYear")}</p>
      ) : (
        <div className={classes.tableWrap}>
          <table className={classes.table}>
            <thead>
              <tr>
                <th>{t("reports.revenue.month")}</th>
                <th className={classes.num}>{t("reports.revenue.bookings")}</th>
                <th className={classes.num}>{t("reports.revenue.total")}</th>
                <th className={classes.num}>{t("reports.revenue.base")}</th>
                <th className={classes.num}>{t("reports.revenue.vat")}</th>
                <th className={classes.num}>{t("reports.revenue.exempt")}</th>
                <th className={classes.num}>{t("reports.revenue.commission")}</th>
              </tr>
            </thead>
            <tbody>
              {report.months.map((month) => (
                <tr key={month.month}>
                  <td>{monthName(month.month)}</td>
                  <td className={classes.num}>{month.bookings}</td>
                  <td className={classes.num}>{money(month.total_cents)}</td>
                  <td className={classes.num}>{money(month.base_cents)}</td>
                  <td className={classes.num} title={rates(month) || undefined}>
                    {money(month.tax_cents)}
                    {month.by_rate.length > 1 && <span className={classes.rates}>{rates(month)}</span>}
                  </td>
                  <td className={classes.num}>{money(month.exempt_total_cents)}</td>
                  <td className={classes.num}>{money(month.platform_commission_cents)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>{t("reports.revenue.yearTotal")}</td>
                <td className={classes.num}>{report.totals.bookings}</td>
                <td className={classes.num}>{money(report.totals.total_cents)}</td>
                <td className={classes.num}>{money(report.totals.base_cents)}</td>
                <td className={classes.num}>{money(report.totals.tax_cents)}</td>
                <td className={classes.num}>
                  {money(report.months.reduce((sum, m) => sum + m.exempt_total_cents, 0))}
                </td>
                <td className={classes.num}>
                  {money(report.months.reduce((sum, m) => sum + m.platform_commission_cents, 0))}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {report.cancelled.bookings > 0 && (
        <p className={classes.footnote}>
          {t("reports.revenue.cancelledNote", {
            count: report.cancelled.bookings,
            total: money(report.cancelled.total_cents),
          })}
        </p>
      )}
      <p className={classes.footnote}>{t("reports.revenue.disclaimer")}</p>
    </>
  );
}
