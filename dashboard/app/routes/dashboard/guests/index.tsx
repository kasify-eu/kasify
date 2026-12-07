import { ApiClient, createApiConfig, handleApiError } from "~/lib/api-client";
import { useLoaderData, useNavigate, useRevalidator, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Container } from "@mantine/core";
import dayjs from "dayjs";
import type { Route } from "./+types/index";
import { LoaderError } from "~/components/loader-error";
import { useEffect, useRef, useState } from "react";
import { EmptyState } from "~/components/empty-state/empty-state";
import { GuestCardList } from "~/components/guests/guest-card-list";
import { GuestsEmpty, GuestsNoResults } from "~/components/guests/guests-empty";
import { GuestsTable } from "~/components/guests/guests-table";
import guestListClasses from "~/components/guests/guests.module.css";
import { ListHeader, ListPage, PillMenu, SearchPill, listClasses as classes } from "~/components/list-kit";
import { propertyColor } from "~/lib/agenda";
import { usePropertyMemory } from "~/lib/preferences";
import { GuestContextStrip, GuestDetailsDrawer } from "~/components/guest-details-drawer";
import { BookingDetailsPanel } from "~/components/booking-details-panel";
import type { Guest } from "~/types/bookings";

const PAGE_SIZE = 15;

export async function loader({ request }: Route.LoaderArgs) {
  try {
    const url = new URL(request.url);
    const page = parseInt(url.searchParams.get("page") || "0", 10);
    const propertyId = url.searchParams.get("property_id") || undefined;
    const query = url.searchParams.get("query") || undefined;

    const apiClient = await ApiClient.createAuthenticated(
      request,
      createApiConfig(),
    );
    const [guests, propertiesResponse] = await Promise.all([
      apiClient.getGuests({ propertyId, query, page, size: PAGE_SIZE }),
      apiClient.getProperties(),
    ]);
    const properties = propertiesResponse.data.properties;
    return {
      today: dayjs().format("YYYY-MM-DD"),
      guests: guests.data.guests,
      total: guests.data.total,
      hasProperties: properties.length > 0,
      properties,
      page,
      error: null,
    };
  } catch (error) {
    const apiError = handleApiError(error);
    return {
      today: dayjs().format("YYYY-MM-DD"),
      guests: [],
      total: 0,
      hasProperties: true,
      properties: [],
      page: 0,
      error: apiError.message,
    };
  }
}

/** "6 → 9 Dec" for two "YYYY-MM-DD" days. */
function formatStayRange(from: string, to: string, lang: string): string {
  const day = (value: string) => {
    const [y, m, d] = value.split("-").map(Number);
    return new Date(y, (m ?? 1) - 1, d ?? 1);
  };
  const a = day(from);
  const b = day(to);
  const sameMonth = a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();
  const start = sameMonth
    ? String(a.getDate())
    : a.toLocaleDateString(lang, { day: "numeric", month: "short" });
  return `${start} → ${b.toLocaleDateString(lang, { day: "numeric", month: "short" })}`;
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Kasify | Guests" }];
}

export default function DashboardGuests() {
  const { guests, total, page, hasProperties, properties, error, today } = useLoaderData<typeof loader>();
  const { t, i18n } = useTranslation();
  const [selectedGuest, setSelectedGuest] = useState<Guest | null>(null);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [bookingPanelOpened, setBookingPanelOpened] = useState(false);
  const [phoneSearchOpen, setPhoneSearchOpen] = useState(false);
  const phoneSearchRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const { revalidate } = useRevalidator();
  const [searchParams] = useSearchParams();

  // Search: local state, debounced into the URL (same as Reservas).
  const queryFromUrl = searchParams.get("query") ?? "";
  const [search, setSearch] = useState(queryFromUrl);
  const rememberProperty = usePropertyMemory("property_id", error ? null : properties.map((p) => p.id));
  const searchParamsRef = useRef(searchParams);
  searchParamsRef.current = searchParams;
  useEffect(() => setSearch(queryFromUrl), [queryFromUrl]);
  useEffect(() => {
    const timer = setTimeout(() => {
      const params = new URLSearchParams(searchParamsRef.current);
      // Only navigate when the value changes the URL, so loading the page keeps its `page`.
      if (search === (params.get("query") ?? "")) return;
      if (search) params.set("query", search);
      else params.delete("query");
      params.delete("page");
      navigate({ search: params.toString() ? `?${params}` : "" }, { preventScrollReset: true });
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const handleBookingClick = (bookingId: string) => {
    setSelectedBookingId(bookingId);
    setBookingPanelOpened(true);
  };

  const handleCloseBookingPanel = () => {
    setBookingPanelOpened(false);
    setSelectedBookingId(null);
  };

  const hasActiveFilters = ["property_id", "query"].some((key) => searchParams.has(key));

  if (error) {
    return <LoaderError title={t("guests.title")} />;
  }

  const handlePageChange = (newPage: number) => {
    const params = new URLSearchParams(searchParams);
    if (newPage > 0) params.set("page", String(newPage));
    else params.delete("page");
    navigate(`/guests${params.size ? `?${params}` : ""}`);
  };
  const pager = { page, pageSize: PAGE_SIZE, total, onPage: handlePageChange };
  const propertyNames = new Map(properties.map((p) => [p.id, p.name]));
  const propertyName = (id: string) => propertyNames.get(id) ?? "—";
  // Owners see "would host again"; a property shared with them (a role) does not show it.
  const ownProperties = new Set(properties.filter((p) => !p.role).map((p) => p.id));
  const isOwnProperty = (id: string) => ownProperties.has(id);

  const selectedProperty = searchParams.get("property_id") ?? "";
  const propertyIds = properties.map((p) => p.id);
  const propertyOptions = [
    { value: "", label: t("bookingsList.allProperties") },
    ...properties.map((p) => ({ value: p.id, label: p.name, color: propertyColor(p.id, propertyIds) })),
  ];
  const setProperty = (value: string) => {
    rememberProperty(value || null);
    const params = new URLSearchParams(searchParams);
    if (value) params.set("property_id", value);
    else params.delete("property_id");
    params.delete("page");
    navigate({ search: params.toString() ? `?${params}` : "" }, { preventScrollReset: true });
  };

  // Nothing to filter until there is a guest.
  const showFilters = hasProperties && (guests.length > 0 || hasActiveFilters);
  const searchPill = (className?: string) => (
    <SearchPill
      value={search}
      onChange={setSearch}
      placeholder={t("guests.searchPlaceholder")}
      inputRef={phoneSearchRef}
      className={className}
    />
  );

  return (
    <Container fluid={true}>
      <ListPage>
        <ListHeader
          title={t("guests.title")}
          summary={showFilters ? t("guests.count", { count: total }) : undefined}
          onSearchClick={
            showFilters
              ? () => {
                  setPhoneSearchOpen((o) => !o);
                  requestAnimationFrame(() => phoneSearchRef.current?.focus());
                }
              : undefined
          }
          searchLabel={t("guests.searchPlaceholder")}
        />

        {!hasProperties ? (
          <EmptyState
            title={t("guests.emptyNoPropertiesTitle")}
            subtitle={t("guests.emptyNoPropertiesSubtitle")}
            image="/icons/briefcase-metal.svg"
            button={{ name: t("common.addFirstProperty"), url: "/properties/new" }}
          />
        ) : guests.length === 0 && !hasActiveFilters ? (
          <GuestsEmpty />
        ) : (
          <>
            <div className={classes.filters}>
              {phoneSearchOpen && <div className={classes.phoneOnly}>{searchPill()}</div>}
              <div className={classes.filterRow}>
                {!phoneSearchOpen && searchPill(classes.hideOnPhone)}
                {properties.length > 1 && (
                  <PillMenu
                    label={t("bookingsList.propertiesLabel")}
                    value={selectedProperty}
                    options={propertyOptions}
                    onChange={setProperty}
                    active={!!selectedProperty}
                  />
                )}
              </div>
            </div>

            {guests.length === 0 ? (
              <GuestsNoResults />
            ) : (
              // Cards or table by the width the list has (sidebar open or not), see guests.module.css.
              <div className={guestListClasses.list}>
                <div className={guestListClasses.cardsOnly}>
                  <GuestCardList
                    guests={guests}
                    propertyName={propertyName}
                    isOwnProperty={isOwnProperty}
                    today={today}
                    selectedId={selectedGuest?.id ?? null}
                    onGuestClick={setSelectedGuest}
                    pager={pager}
                  />
                </div>
                <div className={guestListClasses.tableOnly}>
                  <GuestsTable
                    guests={guests}
                    propertyName={propertyName}
                    isOwnProperty={isOwnProperty}
                    today={today}
                    selectedId={selectedGuest?.id ?? null}
                    onGuestClick={setSelectedGuest}
                    onBookingClick={handleBookingClick}
                    pager={pager}
                  />
                </div>
              </div>
            )}

          </>
        )}
      </ListPage>

      <GuestDetailsDrawer
        guest={selectedGuest}
        opened={selectedGuest !== null}
        onClose={() => setSelectedGuest(null)}
        context={
          selectedGuest && (
            <GuestContextStrip
              actionLabel={t("guestDetailsDrawer.viewBooking") as string}
              onAction={() => {
                const bookingId = selectedGuest.booking_id;
                setSelectedGuest(null);
                handleBookingClick(bookingId);
              }}
            >
              <span>{propertyName(selectedGuest.property_id)}</span>
              {selectedGuest.check_in && selectedGuest.check_out && (
                <> · {formatStayRange(selectedGuest.check_in, selectedGuest.check_out, i18n.language)}</>
              )}
            </GuestContextStrip>
          )
        }
      />

      <BookingDetailsPanel
        bookingId={selectedBookingId}
        opened={bookingPanelOpened}
        onClose={handleCloseBookingPanel}
        onUpdate={revalidate}
      />
    </Container>
  );
}
