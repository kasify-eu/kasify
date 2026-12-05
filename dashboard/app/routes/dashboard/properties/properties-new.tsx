import { CloseButton, Container, Switch, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import { useNavigate } from "react-router";
import { ApiClient, ApiClientError, createApiConfig } from "~/lib/api-client";
import type { CreatePropertyRequest } from "~/types/properties";
import { SPAIN_ALPHA3 } from "~/types/geo";
import {
  IconBrandAirbnb,
  IconBrandBooking,
  IconCalendarShare,
  IconCheck,
  IconHome,
  IconMapPin,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { showSuccessToast } from "~/lib/toast";
import { ContentHeader } from "~/components/content-header";
import { ErrorMessage } from "~/components/error-message";
import { GeoLocationSelect } from "~/components/geo-location-select";
import {
  ChannelConnectCard,
  FieldRow,
  FormCard,
  FormSection,
  StepperField,
  StickyFormActions,
} from "~/components/form-kit";
import type { Route } from "./+types/properties-new";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Kasify | Add Property" }];
}

const isValidUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
};

/** API error codes that belong to a specific field, shown inline under it. */
const FIELD_FOR_ERROR_CODE: Record<string, "provinceId" | "cityId"> = {
  "property.province_required": "provinceId",
  "property.city_required": "cityId",
  "property.city_province_mismatch": "cityId",
  "property.unknown_city": "cityId",
};

export default function NewProperty() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const apiClient = useMemo(
    () => ApiClient.createFromBrowser(createApiConfig()),
    [],
  );

  const form = useForm({
    validateInputOnBlur: true,
    validateInputOnChange: ["zipCode", "airbnbIcalUrl", "bookingIcalUrl"],
    initialValues: {
      name: "",
      address: "",
      countryCode: SPAIN_ALPHA3,
      provinceId: "",
      cityId: "",
      cityText: "",
      zipCode: "",
      roomsCount: 1,
      hasInternet: true,
      airbnbIcalUrl: "",
      bookingIcalUrl: "",
    },
    validate: {
      name: (value) =>
        value.trim() ? null : t("propertiesNew.validateName"),
      address: (value) =>
        value.trim() ? null : t("propertiesNew.validateAddress"),
      provinceId: (value, values) =>
        values.countryCode === SPAIN_ALPHA3 && !value
          ? t("propertiesNew.validateProvince")
          : null,
      cityId: (value, values) =>
        values.countryCode === SPAIN_ALPHA3 && !value
          ? t("propertiesNew.validateCity")
          : null,
      cityText: (value, values) =>
        values.countryCode !== SPAIN_ALPHA3 && !value.trim()
          ? t("propertiesNew.validateCity")
          : null,
      zipCode: (value) => {
        if (!value.trim()) return t("propertiesNew.validateZipCodeRequired");
        return /^\d+$/.test(value)
          ? null
          : t("propertiesNew.validatePostalCode");
      },
      roomsCount: (value) =>
        Number.isInteger(value) && value >= 1
          ? null
          : t("propertiesNew.validateRooms"),
      airbnbIcalUrl: (value) =>
        !value || isValidUrl(value) ? null : t("propertiesNew.validateUrl"),
      bookingIcalUrl: (value) =>
        !value || isValidUrl(value) ? null : t("propertiesNew.validateUrl"),
    },
  });

  const isSpain = form.values.countryCode === SPAIN_ALPHA3;

  const FIELD_IDS = {
    name: "property-new-name",
    roomsCount: "property-new-rooms",
    address: "property-new-address",
    zipCode: "property-new-zip",
    countryCode: "property-new-country",
    provinceId: "property-new-province",
    cityId: "property-new-city",
    cityText: "property-new-city",
    airbnbIcalUrl: "property-new-airbnb",
    bookingIcalUrl: "property-new-booking",
  } as const;

  // Visual order of fields in the rendered form. The first one with an error wins.
  const FIELD_ORDER: (keyof typeof FIELD_IDS)[] = [
    "name",
    "roomsCount",
    "address",
    "zipCode",
    "countryCode",
    "provinceId",
    "cityId",
    "cityText",
    "airbnbIcalUrl",
    "bookingIcalUrl",
  ];

  const focusField = (field: keyof typeof FIELD_IDS) => {
    const el = document.getElementById(FIELD_IDS[field]);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    // Focus on the next paint so the smooth scroll has a chance to start.
    requestAnimationFrame(() => el.focus({ preventScroll: true }));
  };

  const handleSubmitError = (errs: Record<string, unknown>) => {
    const first = FIELD_ORDER.find((f) => Boolean(errs[f]));
    if (first) focusField(first);
  };

  const handleSubmit = async (values: typeof form.values) => {
    setLoading(true);
    setError(null);

    try {
      const propertyData: CreatePropertyRequest = {
        name: values.name.trim(),
        address: values.address.trim(),
        zip_code: values.zipCode,
        country_code: values.countryCode,
        rooms_count: values.roomsCount,
        has_internet: values.hasInternet,
      };

      if (isSpain) {
        propertyData.province_id = values.provinceId;
        propertyData.city_id = values.cityId;
      } else {
        propertyData.city = values.cityText;
      }

      if (values.airbnbIcalUrl) {
        propertyData.airbnb_ical_url = values.airbnbIcalUrl;
      }

      if (values.bookingIcalUrl) {
        propertyData.booking_ical_url = values.bookingIcalUrl;
      }

      await apiClient.createProperty(propertyData);
      showSuccessToast(t("propertiesNew.successToast"));
      navigate("/properties");
    } catch (err) {
      // Translate the stable error code; never show the backend's English message.
      const code = err instanceof ApiClientError ? err.code : null;
      const key = code ? `propertiesNew.error.${code}` : null;
      const translated = key && t(key) !== key ? t(key) : null;
      const field = code ? FIELD_FOR_ERROR_CODE[code] : undefined;
      if (field && translated) {
        form.setFieldError(field, translated);
        focusField(field);
      } else {
        setError(translated ?? t("propertiesNew.submitError"));
      }
    } finally {
      setLoading(false);
    }
  };

  const clearableUrl = (field: "airbnbIcalUrl" | "bookingIcalUrl") =>
    form.values[field] ? (
      <CloseButton
        size="sm"
        onClick={() => form.setFieldValue(field, "")}
        aria-label={t("propertiesNew.clearUrl")}
      />
    ) : null;

  const airbnbValid = !!form.values.airbnbIcalUrl && isValidUrl(form.values.airbnbIcalUrl);
  const bookingValid = !!form.values.bookingIcalUrl && isValidUrl(form.values.bookingIcalUrl);

  return (
    <Container fluid={true}>
      <ContentHeader
        title={t("propertiesNew.title")}
        subtitle={t("propertiesNew.subtitle")}
      />

      {error && <ErrorMessage message={error} />}

      <FormCard onSubmit={form.onSubmit(handleSubmit, handleSubmitError)}>
        <FormSection
          icon={IconHome}
          title={t("propertiesNew.sectionDetails")}
          description={t("propertiesNew.sectionDetailsDescription")}
        >
          <TextInput
            id={FIELD_IDS.name}
            label={t("propertiesNew.fieldName")}
            placeholder={t("propertiesNew.fieldNamePlaceholder")}
            required
            autoFocus
            autoComplete="off"
            disabled={loading}
            {...form.getInputProps("name")}
          />

          <FieldRow>
            <StepperField
              id={FIELD_IDS.roomsCount}
              label={t("propertiesNew.fieldRooms")}
              min={1}
              max={50}
              value={form.values.roomsCount}
              onChange={(value) => form.setFieldValue("roomsCount", value)}
              disabled={loading}
              error={form.errors.roomsCount}
              decreaseLabel={t("propertiesNew.roomsDecrease")}
              increaseLabel={t("propertiesNew.roomsIncrease")}
            />
            <Switch
              label={t("propertiesNew.fieldHasInternet")}
              description={t("propertiesNew.fieldHasInternetDescription")}
              checked={form.values.hasInternet}
              onChange={(e) => form.setFieldValue("hasInternet", e.currentTarget.checked)}
              disabled={loading}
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
          title={t("propertiesNew.sectionLocation")}
          description={t("propertiesNew.sectionLocationDescription")}
        >
          <TextInput
            id={FIELD_IDS.address}
            label={t("propertiesNew.fieldAddress")}
            placeholder={t("propertiesNew.fieldAddressPlaceholder")}
            required
            autoComplete="street-address"
            disabled={loading}
            {...form.getInputProps("address")}
          />

          <FieldRow columns="zip">
            <TextInput
              id={FIELD_IDS.zipCode}
              label={t("propertiesNew.fieldPostalCode")}
              placeholder={t("propertiesNew.fieldPostalCodePlaceholder")}
              required
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={10}
              disabled={loading}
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
              required
              ids={{
                country: FIELD_IDS.countryCode,
                province: FIELD_IDS.provinceId,
                city: FIELD_IDS.cityId,
              }}
              errors={{
                province: form.errors.provinceId as string | undefined,
                city:
                  (form.errors.cityId as string | undefined) ??
                  (form.errors.cityText as string | undefined),
              }}
              labels={{
                country: t("propertiesNew.fieldCountry"),
                countryPlaceholder: t("propertiesNew.fieldCountryPlaceholder"),
                province: t("propertiesNew.fieldProvince"),
                provincePlaceholder: t("propertiesNew.fieldProvincePlaceholder"),
                city: t("propertiesNew.fieldCity"),
                cityPlaceholder: t("propertiesNew.fieldCityPlaceholder"),
              }}
            />
          </FieldRow>
        </FormSection>

        <FormSection
          icon={IconCalendarShare}
          title={t("propertiesNew.sectionChannels")}
          description={t("propertiesNew.sectionChannelsDescription")}
          optionalLabel={t("propertiesNew.optional")}
        >
          <ChannelConnectCard
            logo={<IconBrandAirbnb size={24} stroke={1.75} color="#FF385C" />}
            name="Airbnb"
            description={t("propertiesNew.channelAirbnbDescription")}
            connectLabel={t("propertiesNew.connect")}
            laterLabel={t("propertiesNew.doLater")}
            helpLabel={t("propertiesNew.whereIsIcal")}
            helpContent={
              <ol>
                <li>{t("propertiesNew.airbnbHelpStep1")}</li>
                <li>{t("propertiesNew.airbnbHelpStep2")}</li>
                <li>{t("propertiesNew.airbnbHelpStep3")}</li>
              </ol>
            }
            valid={airbnbValid}
            validLabel={t("propertiesNew.linkReady")}
            onLater={() => {
              form.setFieldValue("airbnbIcalUrl", "");
              form.clearFieldError("airbnbIcalUrl");
            }}
            disabled={loading}
          >
            <TextInput
              id={FIELD_IDS.airbnbIcalUrl}
              label={t("propertiesNew.fieldAirbnbLabel")}
              placeholder={t("propertiesNew.fieldAirbnbPlaceholder")}
              type="url"
              inputMode="url"
              autoComplete="off"
              disabled={loading}
              {...form.getInputProps("airbnbIcalUrl")}
              rightSectionPointerEvents="auto"
              rightSection={clearableUrl("airbnbIcalUrl")}
            />
          </ChannelConnectCard>

          <ChannelConnectCard
            logo={<IconBrandBooking size={24} stroke={1.75} color="#003B95" />}
            name="Booking.com"
            description={t("propertiesNew.channelBookingDescription")}
            connectLabel={t("propertiesNew.connect")}
            laterLabel={t("propertiesNew.doLater")}
            helpLabel={t("propertiesNew.whereIsIcal")}
            helpContent={
              <ol>
                <li>{t("propertiesNew.bookingHelpStep1")}</li>
                <li>{t("propertiesNew.bookingHelpStep2")}</li>
                <li>{t("propertiesNew.bookingHelpStep3")}</li>
              </ol>
            }
            valid={bookingValid}
            validLabel={t("propertiesNew.linkReady")}
            onLater={() => {
              form.setFieldValue("bookingIcalUrl", "");
              form.clearFieldError("bookingIcalUrl");
            }}
            disabled={loading}
          >
            <TextInput
              id={FIELD_IDS.bookingIcalUrl}
              label={t("propertiesNew.fieldBookingLabel")}
              placeholder={t("propertiesNew.fieldBookingPlaceholder")}
              type="url"
              inputMode="url"
              autoComplete="off"
              disabled={loading}
              {...form.getInputProps("bookingIcalUrl")}
              rightSectionPointerEvents="auto"
              rightSection={clearableUrl("bookingIcalUrl")}
            />
          </ChannelConnectCard>
        </FormSection>

        <StickyFormActions
          hint={t("propertiesNew.requiredHint")}
          cancelLabel={t("propertiesNew.cancel")}
          onCancel={() => navigate("/properties")}
          submitLabel={t("propertiesNew.create")}
          submittingLabel={t("propertiesNew.creating")}
          submitting={loading}
          submitIcon={<IconCheck size={18} stroke={2.25} />}
        />
      </FormCard>
    </Container>
  );
}
