import {ApiClient, createApiConfig, handleApiError} from "~/lib/api-client";
import {Link, redirect, useActionData, useLoaderData, useNavigate, useNavigation, useSearchParams} from "react-router";
import {Container, Select, Stack, Text, Textarea, TextInput} from "@mantine/core";
import {DatePickerInput} from "@mantine/dates";
import {
    IconAlertCircle,
    IconArrowLeft,
    IconBrandAirbnb,
    IconBrandBooking,
    IconCalendarEvent,
    IconCalendarPlus,
    IconHome,
    IconMoon,
    IconPlus,
    IconReceipt,
    IconUser,
} from "@tabler/icons-react";
import dayjs from "dayjs";
import "dayjs/locale/es";
import type {Route} from "./+types/new";
import {ContentHeader} from "~/components/content-header";
import {useEffect, useState, type FormEvent} from "react";
import {useTranslation} from "react-i18next";
import {
    ChoiceGroup,
    FieldNote,
    FieldRow,
    FormCard,
    FormSection,
    FormSummary,
    StepperField,
    StickyFormActions,
} from "~/components/form-kit";
import {
    DEFAULT_BOOKING_CHANNEL,
    DEFAULT_PAYMENT_TYPE,
    isKasifyNativeChannel,
    isOwnerStay,
    type BookingChannel,
    type PaymentType,
} from "~/types/bookings";
import {paymentTypeDescription, paymentTypeOptions} from "~/lib/payment-types";

function FormError({message}: {message: string}) {
    return (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">
            <IconAlertCircle size={18} className="mt-0.5 shrink-0 text-red-500"/>
            <span className="leading-snug">{message}</span>
        </div>
    );
}

function LabelWithTag({label, tag}: {label: string; tag: string}) {
    return (
        <span style={{display: "inline-flex", alignItems: "baseline", gap: 6}}>
            {label}
            <Text component="span" size="xs" c="dimmed">{tag}</Text>
        </span>
    );
}

export async function loader({request}: Route.LoaderArgs) {
    try {
        const apiClient = await ApiClient.createAuthenticated(
            request,
            createApiConfig(),
        );
        const propertiesResponse = await apiClient.getProperties();

        return {
            properties: propertiesResponse.data.properties,
            error: null,
        };
    } catch (error) {
        const apiError = handleApiError(error);
        return {properties: [], error: apiError.message};
    }
}

type ActionResult = {
    /** Translation key for a validation the server repeated (the client normally catches it first). */
    errorKey: string | null;
    /** Stable API error code, translated in the component as `newBooking.error.<code>`. */
    apiCode: string | null;
};

export async function action({request}: Route.ActionArgs): Promise<ActionResult | Response> {
    try {
        const formData = await request.formData();

        const propertyId = formData.get("propertyId") as string;
        const firstName = ((formData.get("firstName") as string) ?? "").trim();
        const lastName = ((formData.get("lastName") as string) ?? "").trim();
        const email = ((formData.get("email") as string) ?? "").trim();
        const phone = ((formData.get("phone") as string) ?? "").trim();
        const checkIn = formData.get("checkIn") as string;
        const checkOut = formData.get("checkOut") as string;
        const adults = parseInt(formData.get("adults") as string, 10) || 1;
        const children = parseInt(formData.get("children") as string, 10) || 0;
        const infants = parseInt(formData.get("infants") as string, 10) || 0;
        const paymentType = (formData.get("paymentType") as string) || DEFAULT_PAYMENT_TYPE;
        const channel = (formData.get("channel") as string) || DEFAULT_BOOKING_CHANNEL;
        const channelId = ((formData.get("channelId") as string) ?? "").trim();
        const notes = formData.get("notes") as string | null;

        if (!propertyId || !firstName || !checkIn || !checkOut) {
            return {errorKey: "newBooking.validate.required", apiCode: null};
        }

        // The backend requires an external reference for bookings it doesn't create itself.
        if (!isKasifyNativeChannel(channel) && !channelId) {
            return {errorKey: "newBooking.validate.channelIdGeneric", apiCode: null};
        }

        // SES Hospedajes (Reserva de Hospedaje) requires the guest to have at least one contact.
        // RH is only filed for direct bookings — OTA channels report reservations themselves.
        if (channel === "Direct" && !email && !phone) {
            return {errorKey: "newBooking.validate.contact", apiCode: null};
        }

        const apiClient = await ApiClient.createAuthenticated(
            request,
            createApiConfig(),
        );

        const response = await apiClient.createBooking(propertyId, {
            guest_first_name: firstName,
            guest_last_name: lastName || undefined,
            guest_email: email || undefined,
            guest_phone: phone || undefined,
            from: checkIn,
            to: checkOut,
            adults_count: adults,
            children_count: children,
            infants_count: infants,
            // Owner stays have no cost: the backend always sets their payment type to "none".
            payment_type: isOwnerStay(channel) ? undefined : paymentType as PaymentType,
            channel: channel as BookingChannel,
            channel_id: channelId || undefined,
            notes: notes || undefined,
        });

        return redirect(`/bookings?bookingId=${response.data.id}`);
    } catch (error) {
        const apiError = handleApiError(error);
        return {errorKey: null, apiCode: apiError.code ?? null};
    }
}

function formatDateForInput(date: Date): string {
    return dayjs(date).format("YYYY-MM-DD");
}

export function meta({}: Route.MetaArgs) {
    return [{title: "Kasify | Create Booking"}];
}

type FieldKey = "propertyId" | "checkIn" | "checkOut" | "firstName" | "email" | "phone" | "channelId";

const FIELD_IDS: Record<FieldKey, string> = {
    propertyId: "booking-new-property",
    checkIn: "booking-new-checkin",
    checkOut: "booking-new-checkout",
    firstName: "booking-new-first-name",
    email: "booking-new-email",
    phone: "booking-new-phone",
    channelId: "booking-new-channel-id",
};

// Visual order of fields; the first one with an error gets focus.
const FIELD_ORDER: FieldKey[] = ["propertyId", "checkIn", "checkOut", "firstName", "email", "phone", "channelId"];

const CHANNEL_CHOICES = ["Direct", "Airbnb", "Booking", "Owner"] as const;

const isoDateParam = (value: string | null) =>
    value && /^\d{4}-\d{2}-\d{2}$/.test(value) && dayjs(value).isValid() ? value : null;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function NewBooking() {
    const {properties, error: loaderError} = useLoaderData<typeof loader>();
    const actionData = useActionData<typeof action>();
    const navigation = useNavigation();
    const navigate = useNavigate();
    const isSubmitting = navigation.state === "submitting";

    const {t, i18n} = useTranslation();
    // Preselected from ?property_id= (e.g. "Nueva reserva" on a property page); with a single
    // property there's nothing to choose.
    const [searchParams] = useSearchParams();
    const requestedProperty = searchParams.get("property_id");
    const [selectedProperty, setSelectedProperty] = useState<string | null>(
        properties.some((p) => p.id === requestedProperty)
            ? requestedProperty
            : properties.length === 1 ? properties[0].id : null,
    );
    const [paymentType, setPaymentType] = useState<string | null>(DEFAULT_PAYMENT_TYPE);
    const [channel, setChannel] = useState<string>(DEFAULT_BOOKING_CHANNEL);
    const isDirectChannel = channel === "Direct";
    const ownerStay = isOwnerStay(channel);
    // ?check_in=&check_out= (YYYY-MM-DD) prefill the dates, e.g. a range dragged on the calendar.
    const requestedCheckIn = isoDateParam(searchParams.get("check_in"));
    const requestedCheckOut = isoDateParam(searchParams.get("check_out"));
    const [checkIn, setCheckIn] = useState(requestedCheckIn ?? formatDateForInput(new Date()));
    const [checkOut, setCheckOut] = useState(
        requestedCheckOut && (!requestedCheckIn || requestedCheckOut > requestedCheckIn) ? requestedCheckOut : "",
    );
    const [adults, setAdults] = useState(1);
    const [children, setChildren] = useState(0);
    const [infants, setInfants] = useState(0);
    const [firstName, setFirstName] = useState("");
    const [lastName, setLastName] = useState("");
    const [email, setEmail] = useState("");
    const [phone, setPhone] = useState("");
    const [channelId, setChannelId] = useState("");
    const [showNotes, setShowNotes] = useState(false);
    const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});

    const lang = i18n.language?.startsWith("es") ? "es" : "en";
    const nights = checkIn && checkOut ? dayjs(checkOut).diff(dayjs(checkIn), "day") : 0;
    const propertyName = properties.find((p) => p.id === selectedProperty)?.name;
    const guestName = [firstName.trim(), lastName.trim()].filter(Boolean).join(" ");
    const totalGuests = adults + children + infants;

    const channelOptions = CHANNEL_CHOICES.map((value) => {
        switch (value) {
            case "Direct":
                return {value, label: t("timeline.channelDirect"), icon: <IconCalendarPlus size={18} stroke={1.75}/>};
            case "Airbnb":
                return {value, label: "Airbnb", icon: <IconBrandAirbnb size={18} stroke={1.75} color="#FF385C"/>};
            case "Booking":
                return {value, label: "Booking.com", icon: <IconBrandBooking size={18} stroke={1.75} color="#003B95"/>};
            case "Owner":
                return {value, label: t("bookings.ownerStay"), icon: <IconHome size={18} stroke={1.75}/>};
        }
    });
    const channelLabel = channelOptions.find((c) => c.value === channel)?.label;

    const summaryParts = [
        propertyName,
        nights > 0
            ? `${dayjs(checkIn).locale(lang).format("D MMM")} – ${dayjs(checkOut).locale(lang).format("D MMM")}`
            : undefined,
        totalGuests > 0 ? t("newBooking.guests", {count: totalGuests}) : undefined,
        channelLabel,
    ].filter((p): p is string => Boolean(p));

    const focusField = (field: FieldKey) => {
        const el = document.getElementById(FIELD_IDS[field]);
        if (!el) return;
        el.scrollIntoView({behavior: "smooth", block: "center"});
        requestAnimationFrame(() => el.focus({preventScroll: true}));
    };

    // Server-side failures: field-specific codes go under their field, the rest on top.
    const apiCode = actionData?.apiCode ?? null;
    // Hidden again as soon as the dates change, until the next submit.
    const [conflictDismissed, setConflictDismissed] = useState(false);
    const datesConflict = apiCode === "booking.dates_conflict" && !conflictDismissed;
    useEffect(() => {
        setConflictDismissed(false);
        if (actionData?.apiCode === "booking.dates_conflict") focusField("checkIn");
    }, [actionData]);

    const apiMessage = (() => {
        if (!actionData) return null;
        if (actionData.errorKey) return t(actionData.errorKey);
        const key = apiCode ? `newBooking.error.${apiCode}` : null;
        return key && t(key) !== key ? t(key) : t("newBooking.submitError");
    })();

    const validate = (): Partial<Record<FieldKey, string>> => {
        const next: Partial<Record<FieldKey, string>> = {};
        if (!selectedProperty) next.propertyId = t("newBooking.validate.property");
        if (!checkIn) next.checkIn = t("newBooking.validate.checkIn");
        if (!checkOut) next.checkOut = t("newBooking.validate.checkOut");
        else if (checkIn && nights <= 0) next.checkOut = t("newBooking.validate.checkOutAfter");
        if (!firstName.trim()) next.firstName = t("newBooking.validate.firstName");
        if (email.trim() && !EMAIL_PATTERN.test(email.trim())) next.email = t("newBooking.validate.email");
        if (isDirectChannel && !email.trim() && !phone.trim()) next.email = t("newBooking.validate.contact");
        if (!ownerStay && !isKasifyNativeChannel(channel) && !channelId.trim()) {
            next.channelId = t("newBooking.validate.channelId", {channel: channelLabel});
        }
        return next;
    };

    const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
        const next = validate();
        setErrors(next);
        const first = FIELD_ORDER.find((f) => next[f]);
        if (first) {
            e.preventDefault();
            focusField(first);
        }
    };

    const clearError = (field: FieldKey) =>
        setErrors((prev) => (prev[field] ? {...prev, [field]: undefined} : prev));

    if (loaderError) {
        return (
            <div>
                <Link to="/bookings" className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-600">
                    <IconArrowLeft size={16}/>
                    {t("newBooking.backToBookings")}
                </Link>
                <div className="mt-4">
                    <FormError message={t("newBooking.loadError")}/>
                </div>
            </div>
        );
    }

    const propertyOptions = properties.map((p) => ({
        value: p.id,
        label: p.name,
    }));

    const dateStyles = {input: {height: 44, minHeight: 44}} as const;

    return (
        <Container fluid={true}>
            <ContentHeader
                breadcrumbs={[
                    {title: t("newBooking.breadcrumbBookings"), href: "/bookings"},
                    {title: t("newBooking.title"), href: "#"},
                ]}
                subtitle={t("newBooking.subtitle")}
            />

            <FormCard method="post" onSubmit={handleSubmit}>
                {apiMessage && apiCode !== "booking.dates_conflict" && <FormError message={apiMessage}/>}

                {/* 1 · Stay */}
                <FormSection
                    icon={IconCalendarEvent}
                    title={t("newBooking.sectionStay")}
                    description={t("newBooking.sectionStayDescription")}
                >
                    <Select
                        id={FIELD_IDS.propertyId}
                        label={t("newBooking.fieldProperty")}
                        placeholder={t("newBooking.fieldPropertyPlaceholder")}
                        data={propertyOptions}
                        value={selectedProperty}
                        onChange={(v) => {
                            setSelectedProperty(v);
                            clearError("propertyId");
                        }}
                        required
                        searchable
                        autoFocus={properties.length !== 1}
                        allowDeselect={false}
                        name="propertyId"
                        error={errors.propertyId}
                    />

                    <Stack gap={10}>
                        <FieldRow>
                            <div>
                                <DatePickerInput
                                    id={FIELD_IDS.checkIn}
                                    label={t("newBooking.fieldCheckIn")}
                                    placeholder={t("newBooking.datePlaceholder")}
                                    value={checkIn || null}
                                    onChange={(value) => {
                                        setCheckIn(value ?? "");
                                        // Keep the stay valid: move check-out along if it would end up first.
                                        if (value && checkOut && !dayjs(checkOut).isAfter(dayjs(value), "day")) {
                                            setCheckOut("");
                                        }
                                        clearError("checkIn");
                                        setConflictDismissed(true);
                                    }}
                                    valueFormat="D MMM YYYY"
                                    locale={lang}
                                    leftSection={<IconCalendarEvent size={18} stroke={1.5}/>}
                                    styles={dateStyles}
                                    required
                                    error={errors.checkIn ?? (datesConflict ? apiMessage : undefined)}
                                />
                                <input type="hidden" name="checkIn" value={checkIn}/>
                            </div>
                            <div>
                                <DatePickerInput
                                    id={FIELD_IDS.checkOut}
                                    label={t("newBooking.fieldCheckOut")}
                                    placeholder={t("newBooking.datePlaceholder")}
                                    value={checkOut || null}
                                    onChange={(value) => {
                                        setCheckOut(value ?? "");
                                        clearError("checkOut");
                                        setConflictDismissed(true);
                                    }}
                                    valueFormat="D MMM YYYY"
                                    locale={lang}
                                    leftSection={<IconCalendarEvent size={18} stroke={1.5}/>}
                                    styles={dateStyles}
                                    required
                                    minDate={checkIn ? dayjs(checkIn).add(1, "day").format("YYYY-MM-DD") : undefined}
                                    defaultDate={checkIn || undefined}
                                    error={errors.checkOut}
                                />
                                <input type="hidden" name="checkOut" value={checkOut}/>
                            </div>
                        </FieldRow>
                        {nights > 0 && (
                            <FieldNote>
                                <IconMoon size={14} stroke={2}/>
                                {t("newBooking.nights", {count: nights})}
                            </FieldNote>
                        )}
                    </Stack>

                    <div className="grid grid-cols-3 gap-3 sm:gap-4">
                        <StepperField
                            label={t("newBooking.fieldAdults")}
                            min={1}
                            max={30}
                            value={adults}
                            onChange={setAdults}
                            decreaseLabel={t("newBooking.adultsDecrease")}
                            increaseLabel={t("newBooking.adultsIncrease")}
                        />
                        <StepperField
                            label={t("newBooking.fieldChildren")}
                            min={0}
                            max={30}
                            value={children}
                            onChange={setChildren}
                            decreaseLabel={t("newBooking.childrenDecrease")}
                            increaseLabel={t("newBooking.childrenIncrease")}
                        />
                        <StepperField
                            label={t("newBooking.fieldInfants")}
                            min={0}
                            max={30}
                            value={infants}
                            onChange={setInfants}
                            decreaseLabel={t("newBooking.infantsDecrease")}
                            increaseLabel={t("newBooking.infantsIncrease")}
                        />
                    </div>
                    <input type="hidden" name="adults" value={String(adults)}/>
                    <input type="hidden" name="children" value={String(children)}/>
                    <input type="hidden" name="infants" value={String(infants)}/>
                </FormSection>

                {/* 2 · Guest */}
                <FormSection
                    icon={IconUser}
                    title={t("newBooking.sectionGuest")}
                    description={
                        ownerStay
                            ? t("newBooking.sectionGuestOwnerDescription")
                            : isDirectChannel
                                ? t("newBooking.sectionGuestDirectDescription")
                                : t("newBooking.sectionGuestDescription")
                    }
                >
                    <FieldRow>
                        <TextInput
                            id={FIELD_IDS.firstName}
                            label={t("newBooking.fieldFirstName")}
                            placeholder={t("newBooking.fieldFirstNamePlaceholder")}
                            name="firstName"
                            value={firstName}
                            onChange={(e) => {
                                setFirstName(e.target.value);
                                clearError("firstName");
                            }}
                            autoFocus={properties.length === 1}
                            autoComplete="off"
                            required
                            error={errors.firstName}
                        />
                        <TextInput
                            label={t("newBooking.fieldLastName")}
                            placeholder={t("newBooking.fieldLastNamePlaceholder")}
                            name="lastName"
                            value={lastName}
                            autoComplete="off"
                            onChange={(e) => setLastName(e.target.value)}
                        />
                    </FieldRow>

                    <FieldRow>
                        <TextInput
                            id={FIELD_IDS.email}
                            label={
                                isDirectChannel
                                    ? t("newBooking.fieldEmail")
                                    : <LabelWithTag label={t("newBooking.fieldEmail")} tag={t("newBooking.optional")}/>
                            }
                            type="email"
                            inputMode="email"
                            autoComplete="off"
                            placeholder={t("newBooking.fieldEmailPlaceholder")}
                            name="email"
                            value={email}
                            onChange={(e) => {
                                setEmail(e.target.value);
                                clearError("email");
                            }}
                            error={errors.email}
                        />
                        <TextInput
                            id={FIELD_IDS.phone}
                            label={
                                isDirectChannel
                                    ? t("newBooking.fieldPhone")
                                    : <LabelWithTag label={t("newBooking.fieldPhone")} tag={t("newBooking.optional")}/>
                            }
                            type="tel"
                            inputMode="tel"
                            autoComplete="off"
                            placeholder={t("newBooking.fieldPhonePlaceholder")}
                            name="phone"
                            maxLength={20}
                            value={phone}
                            onChange={(e) => {
                                setPhone(e.target.value);
                                clearError("email");
                            }}
                            error={errors.phone}
                        />
                    </FieldRow>
                </FormSection>

                {/* 3 · Source & payment */}
                <FormSection
                    icon={IconReceipt}
                    title={t("newBooking.sectionSource")}
                    description={t("newBooking.sectionSourceDescription")}
                >
                    <ChoiceGroup
                        label={t("newBooking.channel")}
                        name="channel"
                        value={channel}
                        onChange={(value) => {
                            setChannel(value);
                            setErrors((prev) => ({...prev, channelId: undefined, email: undefined}));
                        }}
                        options={channelOptions}
                        description={ownerStay ? t("newBooking.ownerStayHint") : undefined}
                    />

                    {!ownerStay && (
                        <FieldRow>
                            <TextInput
                                id={FIELD_IDS.channelId}
                                label={
                                    isDirectChannel
                                        ? <LabelWithTag label={t("newBooking.channelId")} tag={t("newBooking.optional")}/>
                                        : t("newBooking.channelId")
                                }
                                description={
                                    isDirectChannel
                                        ? t("newBooking.channelIdOptional")
                                        : t("newBooking.channelIdRequired")
                                }
                                placeholder={t("newBooking.channelIdPlaceholder")}
                                name="channelId"
                                maxLength={255}
                                autoComplete="off"
                                value={channelId}
                                onChange={(e) => {
                                    setChannelId(e.target.value);
                                    clearError("channelId");
                                }}
                                required={!isDirectChannel}
                                error={errors.channelId}
                            />
                            <Select
                                label={t("bookingDetails.paymentType")}
                                description={t("newBooking.paymentTypeDescription")}
                                data={paymentTypeOptions(t)}
                                value={paymentType}
                                onChange={setPaymentType}
                                name="paymentType"
                                allowDeselect={false}
                                renderOption={({option}) => {
                                    const description = paymentTypeDescription(t, option.value);
                                    return (
                                        <Stack gap={2}>
                                            <Text size="sm">{option.label}</Text>
                                            {description && (
                                                <Text size="xs" c="dimmed">{description}</Text>
                                            )}
                                        </Stack>
                                    );
                                }}
                            />
                        </FieldRow>
                    )}

                    {ownerStay && (
                        // Owner stays have no cost (BOOK-001): shown read-only.
                        <FieldRow>
                            <Select
                                label={t("bookingDetails.paymentType")}
                                data={paymentTypeOptions(t)}
                                value="none"
                                disabled
                            />
                        </FieldRow>
                    )}

                    {showNotes ? (
                        <Textarea
                            label={t("newBooking.fieldNotes")}
                            placeholder={t("newBooking.fieldNotesPlaceholder")}
                            name="notes"
                            minRows={3}
                            autosize
                            autoFocus
                        />
                    ) : (
                        <button
                            type="button"
                            onClick={() => setShowNotes(true)}
                            className="inline-flex items-center gap-1.5 self-start text-[14px] font-semibold text-indigo-600 hover:text-indigo-700 hover:underline"
                        >
                            <IconPlus size={16} stroke={2}/>
                            {t("newBooking.addNote")}
                        </button>
                    )}
                </FormSection>

                <StickyFormActions
                    hint={<FormSummary strong={guestName || undefined} parts={summaryParts}/>}
                    cancelLabel={t("newBooking.cancel")}
                    onCancel={() => navigate("/bookings")}
                    submitLabel={t("newBooking.create")}
                    submittingLabel={t("newBooking.creating")}
                    submitting={isSubmitting}
                    submitIcon={<IconPlus size={18} stroke={2.25}/>}
                />
            </FormCard>
        </Container>
    );
}
