import { ApiClient, ApiClientError, createApiConfig, handleApiError } from "~/lib/api-client";
import { useLoaderData, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Box, CloseButton, Container, FileButton, Loader, Select, Switch, TextInput } from "@mantine/core";
import { TimePicker } from "@mantine/dates";
import { useForm } from "@mantine/form";
import {
  IconBrandAirbnb,
  IconBrandBooking,
  IconCalendarShare,
  IconCheck,
  IconClock,
  IconHome,
  IconId,
  IconMapPin,
  IconPhoto,
  IconReceiptTax,
  IconSparkles,
  IconTrash,
  IconUpload,
} from "@tabler/icons-react";
import type { Route } from "./+types/property-settings";
import { ContentHeader } from "~/components/content-header";
import { ErrorMessage } from "~/components/error-message";
import { useRef, useState } from "react";
import { showErrorToast, showSuccessToast } from "~/lib/toast";
import { isValidSpanishTaxId } from "~/lib/spanish-tax-id";
import { CleanerSelect } from "~/components/cleaner-select";
import { GeoLocationSelect } from "~/components/geo-location-select";
import { SPAIN_ALPHA3 } from "~/types/geo";
import {
  ChannelConnectCard,
  FieldRow,
  FormCard,
  FormSection,
  StepperField,
  StickyFormActions,
} from "~/components/form-kit";
import { PropertyAccessLevel } from "~/types/properties";
import classes from "./property-settings.module.css";

const isValidUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
};

/** API error codes that belong to a specific field, shown inline under it. */
const FIELD_FOR_ERROR_CODE: Record<string, "provinceId" | "cityId" | "defaultCleanerId"> = {
  "property.province_required": "provinceId",
  "property.city_required": "cityId",
  "property.city_province_mismatch": "cityId",
  "property.unknown_city": "cityId",
  "property.default_cleaner_not_in_property": "defaultCleanerId",
};

const FIELD_IDS = {
  name: "property-settings-name",
  roomsCount: "property-settings-rooms",
  address: "property-settings-address",
  zipCode: "property-settings-zip",
  provinceId: "property-settings-province",
  cityId: "property-settings-city",
  cityText: "property-settings-city",
  arrendadorNif: "property-settings-nif",
  defaultCleanerId: "property-settings-cleaner",
  airbnbIcalUrl: "property-settings-airbnb",
  bookingIcalUrl: "property-settings-booking",
} as const;

type FieldKey = keyof typeof FIELD_IDS;

// Visual order of the fields; the first one with an error gets focus.
const FIELD_ORDER: FieldKey[] = [
  "name",
  "roomsCount",
  "address",
  "zipCode",
  "provinceId",
  "cityId",
  "cityText",
  "arrendadorNif",
  "defaultCleanerId",
  "airbnbIcalUrl",
  "bookingIcalUrl",
];

function toTimeInputValue(value: string | undefined | null): string {
  if (!value) return "";
  const [h = "", m = ""] = value.split(":");
  if (!h || !m) return "";
  return `${h.padStart(2, "0")}:${m.padStart(2, "0")}`;
}

function fromTimeInputValue(value: string): string | null {
  if (!value) return null;
  const [h, m] = value.split(":");
  if (!h || !m) return null;
  return `${h.padStart(2, "0")}:${m.padStart(2, "0")}`;
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const propertyId = params.id;

  if (!propertyId) {
    throw new Response("Property ID is required", { status: 400 });
  }

  try {
    const apiClient = await ApiClient.createAuthenticated(
      request,
      createApiConfig(),
    );
    const response = await apiClient.getProperty(propertyId);
    // Issuers are the owner's (invoicing); crew can't list them.
    const isOwner = (response.data.role ?? PropertyAccessLevel.Owner) === PropertyAccessLevel.Owner;
    const issuers = isOwner ? await apiClient.getIssuers().then((r) => r.data.issuers).catch(() => []) : [];

    return {
      property: response.data,
      issuers,
      error: null,
    };
  } catch (error) {
    const apiError = handleApiError(error);
    return { property: null, issuers: [], error: apiError.message };
  }
}

export function meta({ data }: Route.MetaArgs) {
  const propertyName = data?.property?.name ?? "Property";
  return [{ title: `Kasify | ${propertyName} Settings` }];
}

export default function PropertySettings() {
  const { property, issuers, error: loadError } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const { t } = useTranslation();

  const airbnbCalendar = property?.calendars?.find(
    (c) => c.channel === "Airbnb",
  );
  const bookingCalendar = property?.calendars?.find(
    (c) => c.channel === "Booking",
  );

  const form = useForm({
    validateInputOnBlur: true,
    validateInputOnChange: ["zipCode", "airbnbIcalUrl", "bookingIcalUrl"],
    initialValues: {
      name: property?.name ?? "",
      address: property?.address ?? "",
      cityText: property?.city ?? "",
      zipCode: property?.zip_code ?? "",
      arrendadorNif: property?.arrendador_nif ?? "",
      roomsCount: property?.rooms_count ?? 1,
      hasInternet: property?.has_internet ?? true,
      countryCode: property?.country_code ?? SPAIN_ALPHA3,
      provinceId: property?.province_id ?? "",
      cityId: property?.city_id ?? "",
      airbnbIcalUrl: airbnbCalendar?.url ?? "",
      bookingIcalUrl: bookingCalendar?.url ?? "",
      defaultCleanerId: property?.default_cleaner?.id ?? "",
      checkinTime: toTimeInputValue(property?.checkin_time),
      checkoutTime: toTimeInputValue(property?.checkout_time),
      providesHotelServices: property?.provides_hotel_services ?? false,
      issuerId: property?.issuer_id ?? "",
      touristLicenseNumber: property?.tourist_license_number ?? "",
      checkinAsksInvoice: property?.checkin_asks_invoice ?? true,
    },
    validate: {
      name: (value) =>
        value.trim() ? null : t("propertySettings.validateName"),
      provinceId: (value, values) =>
        values.countryCode === SPAIN_ALPHA3 && !value
          ? t("propertySettings.validateProvince")
          : null,
      cityId: (value, values) =>
        values.countryCode === SPAIN_ALPHA3 && !value
          ? t("propertySettings.validateCity")
          : null,
      cityText: (value, values) =>
        values.countryCode !== SPAIN_ALPHA3 && !value.trim()
          ? t("propertySettings.validateCity")
          : null,
      zipCode: (value) => {
        if (!value.trim()) return null;
        return /^\d+$/.test(value)
          ? null
          : t("propertySettings.validatePostalCode");
      },
      arrendadorNif: (value) => {
        if (!value.trim()) return null;
        return isValidSpanishTaxId(value)
          ? null
          : t("propertySettings.validateArrendadorNif");
      },
      roomsCount: (value) =>
        Number.isInteger(value) && value >= 1
          ? null
          : t("propertySettings.validateRooms"),
      airbnbIcalUrl: (value) =>
        !value || isValidUrl(value) ? null : t("propertySettings.validateUrl"),
      bookingIcalUrl: (value) =>
        !value || isValidUrl(value) ? null : t("propertySettings.validateUrl"),
    },
  });

  // Owners and managers get the tax fields (only the owner can save this page).
  const canEditTaxes = property?.provides_hotel_services != null;
  // The issuer is owner-only, and only worth choosing once the account has one.
  const canEditInvoicing = issuers.length > 0;
  const defaultIssuer = issuers.find((i) => i.is_default);

  const focusField = (field: FieldKey) => {
    const el = document.getElementById(FIELD_IDS[field]);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    // Focus on the next paint so the smooth scroll has a chance to start.
    requestAnimationFrame(() => el.focus({ preventScroll: true }));
  };

  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [coverImageUrl, setCoverImageUrl] = useState<string | null>(
    property?.cover_image_url ?? null,
  );
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const [isDeletingCover, setIsDeletingCover] = useState(false);
  const resetFileRef = useRef<() => void>(null);

  const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
  const MAX_IMAGE_SIZE = 5 * 1024 * 1024; // 5 MB

  const handleCoverUpload = async (file: File | null) => {
    if (!file || !property) return;

    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      showErrorToast(t("propertySettings.coverImageInvalidType"));
      return;
    }
    if (file.size > MAX_IMAGE_SIZE) {
      showErrorToast(t("propertySettings.coverImageTooLarge"));
      return;
    }

    setIsUploadingCover(true);
    try {
      const apiClient = ApiClient.createFromBrowser(createApiConfig());
      const response = await apiClient.uploadPropertyCoverImage(
        property.id,
        file,
      );
      setCoverImageUrl(response.data.url);
      showSuccessToast(t("propertySettings.coverImageSuccess"));
    } catch {
      showErrorToast(t("propertySettings.coverImageError"));
    } finally {
      setIsUploadingCover(false);
      resetFileRef.current?.();
    }
  };

  const handleCoverRemove = async () => {
    if (!property) return;

    setIsDeletingCover(true);
    try {
      const apiClient = ApiClient.createFromBrowser(createApiConfig());
      await apiClient.deletePropertyCoverImage(property.id);
      setCoverImageUrl(null);
      showSuccessToast(t("propertySettings.coverImageRemoved"));
    } catch {
      showErrorToast(t("propertySettings.coverImageRemoveError"));
    } finally {
      setIsDeletingCover(false);
    }
  };

  if (loadError || !property) {
    return (
      <Box>
        <ErrorMessage
          title={t("propertySettings.error")}
          message={loadError ?? t("propertySettings.notFound")}
        />
      </Box>
    );
  }

  const breadcrumbItems = [
    { title: t("properties.title"), href: "/properties" },
    { title: property.name, href: `/properties/${property.id}` },
    { title: t("propertySettings.breadcrumbSettings"), href: "#" },
  ];

  const handleSave = async (values: typeof form.values) => {
    setIsSaving(true);
    setError(null);

    try {
      const apiClient = ApiClient.createFromBrowser(createApiConfig());
      const payload: Parameters<typeof apiClient.updateProperty>[1] = {
        name: values.name,
        address: values.address,
        zip_code: values.zipCode,
        // Always sent: the backend treats "" as "clear the NIF" (omitting it would keep the old one).
        arrendador_nif: values.arrendadorNif.trim().toUpperCase(),
        country_code: values.countryCode,
        rooms_count: values.roomsCount,
        has_internet: values.hasInternet,
        airbnb_ical_url: values.airbnbIcalUrl || undefined,
        booking_ical_url: values.bookingIcalUrl || undefined,
        default_cleaner_id: values.defaultCleanerId || undefined,
        checkin_time: fromTimeInputValue(values.checkinTime) ?? undefined,
        checkout_time: fromTimeInputValue(values.checkoutTime) ?? undefined,
        // Only the owner gets this field; omitting it keeps the stored value.
        provides_hotel_services: canEditTaxes ? values.providesHotelServices : undefined,
        // Owner only; "" goes back to the account's default issuer.
        issuer_id: canEditInvoicing ? values.issuerId : undefined,
        tourist_license_number: canEditTaxes ? values.touristLicenseNumber.trim() : undefined,
        checkin_asks_invoice: canEditInvoicing ? values.checkinAsksInvoice : undefined,
      };
      if (values.countryCode === SPAIN_ALPHA3) {
        payload.province_id = values.provinceId;
        payload.city_id = values.cityId;
      } else {
        payload.city = values.cityText;
      }
      await apiClient.updateProperty(property.id, payload);
      showSuccessToast(t("propertySettings.saveSuccess"));
      navigate(`/properties/${property.id}`);
    } catch (err) {
      // Translate the stable error code; never show the backend's English message.
      const code = err instanceof ApiClientError ? err.code : null;
      const key = code ? `propertySettings.error.${code}` : null;
      const translated = key && t(key) !== key ? t(key) : null;
      const field = code ? FIELD_FOR_ERROR_CODE[code] : undefined;
      if (field && translated) {
        form.setFieldError(field, translated);
        focusField(field);
      } else {
        setError(translated ?? t("propertySettings.saveError"));
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmitError = (errs: Record<string, unknown>) => {
    const first = FIELD_ORDER.find((f) => Boolean(errs[f]));
    if (first) focusField(first);
  };

  const handleCancel = () => {
    navigate(`/properties/${property.id}`);
  };

  const savedAirbnb = airbnbCalendar?.url ?? "";
  const savedBooking = bookingCalendar?.url ?? "";
  const linkState = (value: string, saved: string) => {
    if (!value || !isValidUrl(value)) return { valid: false, label: undefined };
    return {
      valid: true,
      label: saved && value === saved ? t("propertySettings.linkConnected") : t("propertySettings.linkReady"),
    };
  };
  const airbnbState = linkState(form.values.airbnbIcalUrl, savedAirbnb);
  const bookingState = linkState(form.values.bookingIcalUrl, savedBooking);

  const clearableUrl = (field: "airbnbIcalUrl" | "bookingIcalUrl") =>
    form.values[field] ? (
      <CloseButton
        size="sm"
        onClick={() => form.setFieldValue(field, "")}
        aria-label={t("propertySettings.clearUrl")}
      />
    ) : null;

  const coverBusy = isUploadingCover || isDeletingCover;

  return (
    <Container fluid={true}>
      <ContentHeader
        breadcrumbs={breadcrumbItems}
        subtitle={t("propertySettings.subtitle")}
      />

      {error && <ErrorMessage message={error} />}

      <FormCard onSubmit={form.onSubmit(handleSave, handleSubmitError)}>
        <FormSection
          icon={IconPhoto}
          title={t("propertySettings.sectionCoverImage")}
          description={t("propertySettings.coverImageDescription")}
        >
          {coverImageUrl ? (
            <div className={classes.cover}>
              <img src={coverImageUrl} alt={property.name} className={classes.coverImage} />
              <div className={classes.coverActions}>
                <FileButton
                  resetRef={resetFileRef}
                  onChange={handleCoverUpload}
                  accept={ACCEPTED_IMAGE_TYPES.join(",")}
                >
                  {(props) => (
                    <button {...props} type="button" className={classes.coverButton} disabled={coverBusy}>
                      <IconUpload size={15} stroke={2} />
                      {t("propertySettings.coverImageChange")}
                    </button>
                  )}
                </FileButton>
                <button
                  type="button"
                  className={classes.coverButton}
                  data-tone="danger"
                  onClick={handleCoverRemove}
                  disabled={coverBusy}
                >
                  {isDeletingCover ? <Loader size={14} /> : <IconTrash size={15} stroke={2} />}
                  {t("propertySettings.coverImageRemove")}
                </button>
              </div>
              {isUploadingCover && (
                <div className={classes.coverOverlay}>
                  <Loader color="white" size="sm" />
                  {t("propertySettings.coverImageUploading")}
                </div>
              )}
            </div>
          ) : (
            <FileButton
              resetRef={resetFileRef}
              onChange={handleCoverUpload}
              accept={ACCEPTED_IMAGE_TYPES.join(",")}
            >
              {(props) => (
                <button {...props} type="button" className={classes.dropzone} disabled={coverBusy}>
                  <span className={classes.dropzoneIcon}>
                    {isUploadingCover ? <Loader size="sm" /> : <IconUpload size={20} stroke={1.75} />}
                  </span>
                  <span className={classes.dropzoneTitle}>
                    {isUploadingCover
                      ? t("propertySettings.coverImageUploading")
                      : t("propertySettings.coverImageUpload")}
                  </span>
                  <span className={classes.dropzoneHint}>{t("propertySettings.coverImageHint")}</span>
                </button>
              )}
            </FileButton>
          )}
        </FormSection>

        <FormSection
          icon={IconHome}
          title={t("propertySettings.sectionDetails")}
          description={t("propertySettings.sectionDetailsDescription")}
        >
          <TextInput
            id={FIELD_IDS.name}
            label={t("propertySettings.fieldName")}
            placeholder={t("propertySettings.fieldNamePlaceholder")}
            required
            autoComplete="off"
            {...form.getInputProps("name")}
          />

          <FieldRow>
            <StepperField
              id={FIELD_IDS.roomsCount}
              label={t("propertySettings.fieldRooms")}
              min={1}
              max={50}
              value={form.values.roomsCount}
              onChange={(value) => form.setFieldValue("roomsCount", value)}
              error={form.errors.roomsCount}
              decreaseLabel={t("propertiesNew.roomsDecrease")}
              increaseLabel={t("propertiesNew.roomsIncrease")}
            />
            <Switch
              label={t("propertySettings.fieldHasInternet")}
              description={t("propertiesNew.fieldHasInternetDescription")}
              checked={form.values.hasInternet}
              onChange={(e) => form.setFieldValue("hasInternet", e.currentTarget.checked)}
              size="md"
              color="var(--kasify-accent, #4F46E5)"
              styles={{
                label: { fontSize: 13, fontWeight: 500, color: "var(--kasify-ink-2, #334155)", paddingBottom: 0 },
                description: { fontSize: 12.5, marginBottom: 0 },
              }}
            />
          </FieldRow>
        </FormSection>

        <FormSection
          icon={IconMapPin}
          title={t("propertySettings.sectionLocation")}
          description={t("propertySettings.sectionLocationDescription")}
        >
          <TextInput
            id={FIELD_IDS.address}
            label={t("propertySettings.fieldAddress")}
            placeholder={t("propertySettings.fieldAddressPlaceholder")}
            autoComplete="street-address"
            {...form.getInputProps("address")}
          />

          <FieldRow columns="zip">
            <TextInput
              id={FIELD_IDS.zipCode}
              label={t("propertySettings.fieldPostalCode")}
              placeholder={t("propertySettings.fieldPostalCodePlaceholder")}
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={10}
              {...form.getInputProps("zipCode")}
            />
            <GeoLocationSelect
              countryCode={form.values.countryCode}
              provinceId={form.values.provinceId || null}
              cityId={form.values.cityId || null}
              cityText={form.values.cityText}
              onChangeCountry={(code) => {
                form.setFieldValue("countryCode", code);
                form.setFieldValue("provinceId", "");
                form.setFieldValue("cityId", "");
                form.setFieldValue("cityText", "");
              }}
              onChangeProvince={(id) => {
                form.setFieldValue("provinceId", id ?? "");
                form.setFieldValue("cityId", "");
                form.clearFieldError("provinceId");
              }}
              onChangeCity={(id) => {
                form.setFieldValue("cityId", id ?? "");
                form.clearFieldError("cityId");
              }}
              onChangeCityText={(text) => form.setFieldValue("cityText", text)}
              hideCountry
              ids={{ province: FIELD_IDS.provinceId, city: FIELD_IDS.cityId }}
              errors={{
                province: form.errors.provinceId as string | undefined,
                city:
                  (form.errors.cityId as string | undefined) ??
                  (form.errors.cityText as string | undefined),
              }}
              labels={{
                country: t("propertySettings.fieldCountry"),
                countryPlaceholder: t("propertySettings.fieldCountryPlaceholder"),
                province: t("propertySettings.fieldProvince"),
                provincePlaceholder: t("propertySettings.fieldProvincePlaceholder"),
                city: t("propertySettings.fieldCity"),
                cityPlaceholder: t("propertySettings.fieldCityPlaceholder"),
              }}
            />
          </FieldRow>
        </FormSection>

        <FormSection
          icon={IconId}
          title={t("propertySettings.sectionRegistry")}
          description={t("propertySettings.sectionRegistryDescription")}
        >
          <FieldRow>
            <TextInput
              id={FIELD_IDS.arrendadorNif}
              label={t("propertySettings.fieldArrendadorNif")}
              placeholder={t("propertySettings.fieldArrendadorNifPlaceholder")}
              maxLength={12}
              autoComplete="off"
              styles={{ input: { textTransform: "uppercase" } }}
              {...form.getInputProps("arrendadorNif")}
            />
          </FieldRow>
        </FormSection>

        <FormSection
          icon={IconClock}
          title={t("propertySettings.sectionStayTimes")}
          description={t("propertySettings.stayTimesDescription")}
        >
          <FieldRow>
            <TimePicker
              label={t("propertySettings.fieldCheckinTime")}
              value={form.values.checkinTime}
              onChange={(value) => form.setFieldValue("checkinTime", value)}
              styles={{ input: { height: 44 } }}
            />
            <TimePicker
              label={t("propertySettings.fieldCheckoutTime")}
              value={form.values.checkoutTime}
              onChange={(value) => form.setFieldValue("checkoutTime", value)}
              styles={{ input: { height: 44 } }}
            />
          </FieldRow>
        </FormSection>

        <FormSection
          icon={IconSparkles}
          title={t("propertySettings.sectionCleaning")}
          description={t("propertySettings.defaultCleanerDescription")}
        >
          <Box id={FIELD_IDS.defaultCleanerId} tabIndex={-1}>
            <CleanerSelect
              team={property.team ?? []}
              label={t("propertySettings.defaultCleaner")}
              value={form.values.defaultCleanerId || null}
              onChange={(value) => {
                form.setFieldValue("defaultCleanerId", value ?? "");
                form.clearFieldError("defaultCleanerId");
              }}
            />
            {form.errors.defaultCleanerId && (
              <p className="mt-1.5 text-[12.5px] text-red-600">{form.errors.defaultCleanerId}</p>
            )}
          </Box>
        </FormSection>

        {canEditTaxes && (
          <FormSection
            icon={IconReceiptTax}
            title={t("propertySettings.sectionTaxes")}
            description={t("propertySettings.sectionTaxesDescription")}
          >
            <Switch
              label={t("propertySettings.fieldProvidesHotelServices")}
              description={t("propertySettings.fieldProvidesHotelServicesDescription")}
              checked={form.values.providesHotelServices}
              onChange={(e) => form.setFieldValue("providesHotelServices", e.currentTarget.checked)}
              size="md"
              color="var(--kasify-accent, #4F46E5)"
              styles={{
                label: { fontSize: 13, fontWeight: 500, color: "var(--kasify-ink-2, #334155)", paddingBottom: 0 },
                description: { fontSize: 12.5, marginBottom: 0 },
              }}
            />
            {property.tax_region_code && (
              <p className="mt-1.5 text-[12.5px] text-amber-700">{t("propertySettings.taxRegionNotSupported")}</p>
            )}
            <FieldRow>
              <TextInput
                label={t("propertySettings.fieldTouristLicense")}
                description={t("propertySettings.fieldTouristLicenseDescription")}
                maxLength={50}
                autoComplete="off"
                {...form.getInputProps("touristLicenseNumber")}
              />
              {canEditInvoicing && (
                <Select
                  label={t("propertySettings.fieldIssuer")}
                  description={t("propertySettings.fieldIssuerDescription")}
                  value={form.values.issuerId}
                  allowDeselect={false}
                  data={[
                    {
                      value: "",
                      label: t("propertySettings.issuerDefault", { name: defaultIssuer?.legal_name ?? "" }),
                    },
                    ...issuers.map((i) => ({ value: i.id, label: i.legal_name })),
                  ]}
                  onChange={(value) => form.setFieldValue("issuerId", value ?? "")}
                />
              )}
            </FieldRow>
            {canEditInvoicing && (
              <Switch
                label={t("propertySettings.fieldCheckinAsksInvoice")}
                description={t("propertySettings.fieldCheckinAsksInvoiceDescription")}
                checked={form.values.checkinAsksInvoice}
                onChange={(e) => form.setFieldValue("checkinAsksInvoice", e.currentTarget.checked)}
                size="md"
                color="var(--kasify-accent, #4F46E5)"
                styles={{
                  label: { fontSize: 13, fontWeight: 500, color: "var(--kasify-ink-2, #334155)", paddingBottom: 0 },
                  description: { fontSize: 12.5, marginBottom: 0 },
                }}
              />
            )}
          </FormSection>
        )}

        <FormSection
          icon={IconCalendarShare}
          title={t("propertiesNew.sectionChannels")}
          description={t("propertySettings.sectionChannelsDescription")}
        >
          <ChannelConnectCard
            logo={<IconBrandAirbnb size={24} stroke={1.75} color="#FF385C" />}
            name="Airbnb"
            description={
              savedAirbnb
                ? t("propertySettings.channelConnectedDescription")
                : t("propertiesNew.channelAirbnbDescription")
            }
            connectLabel={t("propertiesNew.connect")}
            laterLabel={savedAirbnb ? undefined : t("propertySettings.notNow")}
            helpLabel={t("propertiesNew.whereIsIcal")}
            helpContent={
              <ol>
                <li>{t("propertiesNew.airbnbHelpStep1")}</li>
                <li>{t("propertiesNew.airbnbHelpStep2")}</li>
                <li>{t("propertiesNew.airbnbHelpStep3")}</li>
              </ol>
            }
            valid={airbnbState.valid}
            validLabel={airbnbState.label}
            defaultOpened={!!savedAirbnb}
            onLater={() => {
              form.setFieldValue("airbnbIcalUrl", "");
              form.clearFieldError("airbnbIcalUrl");
            }}
          >
            <TextInput
              id={FIELD_IDS.airbnbIcalUrl}
              label={t("propertiesNew.fieldAirbnbLabel")}
              placeholder={t("propertySettings.fieldAirbnbPlaceholder")}
              type="url"
              inputMode="url"
              autoComplete="off"
              {...form.getInputProps("airbnbIcalUrl")}
              rightSectionPointerEvents="auto"
              rightSection={clearableUrl("airbnbIcalUrl")}
            />
          </ChannelConnectCard>

          <ChannelConnectCard
            logo={<IconBrandBooking size={24} stroke={1.75} color="#003B95" />}
            name="Booking.com"
            description={
              savedBooking
                ? t("propertySettings.channelConnectedDescription")
                : t("propertiesNew.channelBookingDescription")
            }
            connectLabel={t("propertiesNew.connect")}
            laterLabel={savedBooking ? undefined : t("propertySettings.notNow")}
            helpLabel={t("propertiesNew.whereIsIcal")}
            helpContent={
              <ol>
                <li>{t("propertiesNew.bookingHelpStep1")}</li>
                <li>{t("propertiesNew.bookingHelpStep2")}</li>
                <li>{t("propertiesNew.bookingHelpStep3")}</li>
              </ol>
            }
            valid={bookingState.valid}
            validLabel={bookingState.label}
            defaultOpened={!!savedBooking}
            onLater={() => {
              form.setFieldValue("bookingIcalUrl", "");
              form.clearFieldError("bookingIcalUrl");
            }}
          >
            <TextInput
              id={FIELD_IDS.bookingIcalUrl}
              label={t("propertiesNew.fieldBookingLabel")}
              placeholder={t("propertySettings.fieldBookingPlaceholder")}
              type="url"
              inputMode="url"
              autoComplete="off"
              {...form.getInputProps("bookingIcalUrl")}
              rightSectionPointerEvents="auto"
              rightSection={clearableUrl("bookingIcalUrl")}
            />
          </ChannelConnectCard>
        </FormSection>

        <StickyFormActions
          hint={form.isDirty() ? t("propertySettings.unsavedChanges") : undefined}
          cancelLabel={t("propertySettings.cancel")}
          onCancel={handleCancel}
          submitLabel={t("propertySettings.saveChanges")}
          submittingLabel={t("propertySettings.saving")}
          submitting={isSaving}
          submitIcon={<IconCheck size={18} stroke={2.25} />}
        />
      </FormCard>
    </Container>
  );
}
