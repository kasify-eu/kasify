import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  showSuccessToast,
  showErrorToast,
  showWarningToast,
} from "~/lib/toast";
import {
  computeSesState,
  SES_STATE_LABEL_KEY,
  sesLockSubmittedAt,
} from "~/lib/ses-status";
import { Alert } from "@mantine/core";
import {
  IconCalendarEvent,
  IconKey,
  IconMessage2,
  IconFileInvoice,
  IconReceipt,
  IconShieldCheck,
  IconSparkles,
  IconUsers,
} from "@tabler/icons-react";
import { KitButton } from "~/components/modal-kit";
import { ApiClient, ApiClientError, createApiConfig } from "~/lib/api-client";
import {
  type Booking,
  DEFAULT_PAYMENT_TYPE,
  isOwnerStay,
} from "~/types/bookings";
import type { GuestRegistrationRequest } from "~/types/checkin";
import type { SmartLockInfo } from "~/types/properties";
import { PropertyAccessLevel } from "~/types/properties";
import {
  GuestContextStrip,
  GuestDetailsDrawer,
  type GuestDetailsDrawerMode,
} from "~/components/guest-details-drawer";
import { AccessCodesSection } from "./AccessCodesSection";
import { BookingInfoSection, RhSesBanner } from "./BookingInfoSection";
import { BookingModal, type BookingCardSpec } from "./BookingModal";
import { BookingModalHeader } from "./BookingModalHeader";
import { CancelBookingModal } from "./CancelBookingModal";
import { ChargesSection } from "./ChargesSection";
import { InvoiceSection } from "./InvoiceSection";
import { CheckinSection, PvSesBanner } from "./CheckinSection";
import { CleaningTaskSection } from "./CleaningTaskSection";
import { DeleteAccessCodeModal } from "./DeleteAccessCodeModal";
import { GuestDetailsForm } from "./GuestDetailsForm";
import {
  GuestStaySummarySection,
  type StaySummaryData,
} from "./GuestStaySummarySection";
import { useBookingDetails } from "./useBookingDetails";
import classes from "./booking-details-panel.module.css";

function formatLongDate(dateStr: string): string {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatMoney(cents: number, currency: string, lang: string): string {
  try {
    return new Intl.NumberFormat(lang, { style: "currency", currency }).format(
      cents / 100,
    );
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

function formatTaskWhen(iso: string, lang: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const day = d.toLocaleDateString(lang, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  const time = d.toLocaleTimeString(lang, {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${day}, ${time}`;
}

interface BookingDetailsPanelProps {
  bookingId: string | null;
  opened: boolean;
  onClose: () => void;
  onUpdate?: () => void;
  /**
   * Platform-admin mode: fetch the booking from the admin endpoint and render
   * read-only (no property side-load, so the edit/access-code sections stay
   * hidden). Used by the admin bookings list.
   */
  admin?: boolean;
}

export function BookingDetailsPanel({
  bookingId,
  opened,
  onClose,
  onUpdate,
  admin = false,
}: BookingDetailsPanelProps) {
  const { t, i18n } = useTranslation();
  const {
    booking,
    setBooking,
    loading,
    error,
    team,
    smartLocks,
    propertyRole,
    defaultCleanerId,
    refetch,
  } = useBookingDetails(bookingId, opened, admin);

  const [actionLoading, setActionLoading] = useState(false);
  const [accessCodeToDelete, setAccessCodeToDelete] = useState<string | null>(
    null,
  );
  const [cancelModalOpened, setCancelModalOpened] = useState(false);
  const [selectedGuestId, setSelectedGuestId] = useState<string | null>(null);
  const [guestDrawerMode, setGuestDrawerMode] =
    useState<GuestDetailsDrawerMode>("view");
  const [pendingSlotIndex, setPendingSlotIndex] = useState<number | null>(null);
  const [guestSaveError, setGuestSaveError] = useState<string | null>(null);
  const [guestSaving, setGuestSaving] = useState(false);

  const guestDrawerOpened =
    selectedGuestId !== null || pendingSlotIndex !== null;

  // Look up the selected guest from the already-loaded booking — the API has
  // no `GET /guests/{id}` endpoint yet, so we re-use the registered-guests
  // payload that comes back with the booking.
  const selectedGuest = useMemo(() => {
    if (!selectedGuestId || !booking?.guests) return null;
    return booking.guests.find((g) => g.id === selectedGuestId) ?? null;
  }, [selectedGuestId, booking]);

  // Clear the inner guest drawer when the booking drawer itself closes, so it
  // doesn't briefly re-appear next time the booking drawer is opened.
  useEffect(() => {
    if (!opened) {
      setCancelModalOpened(false);
      setSelectedGuestId(null);
      setPendingSlotIndex(null);
      setGuestDrawerMode("view");
      setGuestSaveError(null);
    }
  }, [opened]);

  const apiClient = useMemo(
    () => ApiClient.createFromBrowser(createApiConfig()),
    [],
  );

  const guestInitialData = useMemo(
    () => ({
      firstName: booking?.guest_first_name || "",
      lastName: booking?.guest_last_name || "",
      email: booking?.guest_email || "",
      phone: booking?.guest_phone || "",
      adults: booking?.adults_count || 0,
      children: booking?.children_count || 0,
      infants: booking?.infants_count || 0,
      paymentType: booking?.payment_type || DEFAULT_PAYMENT_TYPE,
      specialRequests: booking?.special_requests || "",
    }),
    [booking],
  );

  const staySummaryInitialData = useMemo<StaySummaryData>(
    () => ({
      wouldHostAgain: booking?.would_host_again ?? null,
      reviewNotes: booking?.guest_review_notes || "",
    }),
    [booking],
  );

  // Per CLAUDE.md, never show the raw English err.message: translate the stable
  // error code when a translation exists, else fall back to a generic localized key.
  const translateApiError = (err: unknown, fallbackKey: string): string => {
    const code = err instanceof ApiClientError ? err.code : null;
    const key = code ? `bookingDetails.error.${code}` : null;
    return key && t(key) !== key ? t(key) : t(fallbackKey);
  };

  const handleCreateAccessCode = async () => {
    if (!bookingId) return;
    setActionLoading(true);
    try {
      const createResponse = await apiClient.post<{
        accessCode: string;
        failedSmartlocks: SmartLockInfo[];
      }>(`/bookings/${bookingId}/accesscode`, {});
      await refetch();

      const failedLocks = createResponse.data?.failedSmartlocks ?? [];
      if (failedLocks.length === 0) {
        showSuccessToast(t("bookingDetails.toast.accessCodesCreated"));
      } else if ((booking?.access_codes?.length ?? 0) > 0) {
        showWarningToast(
          t("bookingDetails.toast.accessCodesPartiallyCreated", {
            names: failedLocks.map((l) => l.name).join(", "),
          }),
        );
      } else {
        showErrorToast(t("bookingDetails.toast.accessCodesAllFailed"));
      }
    } catch (err) {
      showErrorToast(
        translateApiError(err, "bookingDetails.toast.accessCodeCreateError"),
      );
    } finally {
      setActionLoading(false);
    }
  };

  const handleGuestDetailsSave = async (data: typeof guestInitialData) => {
    if (!bookingId) return;
    setActionLoading(true);
    try {
      const response = await apiClient.patch<Booking>(
        `/bookings/${bookingId}`,
        {
          guest_first_name: data.firstName,
          guest_last_name: data.lastName,
          // Send the raw string ("" clears one contact while the other remains); the backend's
          // ?.let update ignores null, so "" is how we express "cleared".
          guest_email: data.email.trim(),
          guest_phone: data.phone.trim(),
          adults_count: data.adults,
          children_count: data.children,
          infants_count: data.infants,
          payment_type: data.paymentType,
          special_requests: data.specialRequests,
        },
      );
      setBooking(response.data);
      showSuccessToast(t("bookingDetails.toast.guestUpdated"));
      onUpdate?.();
    } catch (err) {
      showErrorToast(
        translateApiError(err, "bookingDetails.toast.guestUpdateError"),
      );
    } finally {
      setActionLoading(false);
    }
  };

  const handleSaveStayTimes = async (
    checkinTime: string | null,
    checkoutTime: string | null,
  ) => {
    if (!bookingId) return;
    setActionLoading(true);
    try {
      const response = await apiClient.patch<Booking>(
        `/bookings/${bookingId}`,
        {
          checkin_time: checkinTime,
          checkout_time: checkoutTime,
        },
      );
      setBooking(response.data);
      showSuccessToast(t("bookingDetails.toast.timeUpdated"));
      onUpdate?.();
    } catch (err) {
      showErrorToast(
        translateApiError(err, "bookingDetails.toast.timeUpdateError"),
      );
    } finally {
      setActionLoading(false);
    }
  };

  const handleSaveStaySummary = async (data: StaySummaryData) => {
    if (!bookingId) return;
    setActionLoading(true);
    try {
      const response = await apiClient.patch<Booking>(
        `/bookings/${bookingId}`,
        {
          // null means "still unreviewed" — the backend's ?.let update skips it.
          would_host_again: data.wouldHostAgain,
          // "" is how we express "cleared", same as the guest contact fields above.
          guest_review_notes: data.reviewNotes,
        },
      );
      setBooking(response.data);
      showSuccessToast(t("bookingDetails.toast.staySummaryUpdated"));
      onUpdate?.();
    } catch (err) {
      showErrorToast(
        translateApiError(err, "bookingDetails.toast.staySummaryError"),
      );
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteAccessCode = async () => {
    if (!bookingId || !accessCodeToDelete) return;
    setActionLoading(true);
    try {
      await apiClient.delete(`/accesscodes/${accessCodeToDelete}`);
      await refetch();
      showSuccessToast(t("bookingDetails.toast.accessCodeDeleted"));
      onUpdate?.();
      setAccessCodeToDelete(null);
    } catch (err) {
      showErrorToast(
        translateApiError(err, "bookingDetails.toast.accessCodeDeleteError"),
      );
    } finally {
      setActionLoading(false);
    }
  };

  const handleCancelBooking = async () => {
    if (!bookingId) return;
    setActionLoading(true);
    try {
      const response = await apiClient.cancelBooking(bookingId);
      setBooking(response.data);
      setCancelModalOpened(false);
      // Codes still listed are the ones the smart lock couldn't revoke.
      if ((response.data.access_codes?.length ?? 0) > 0) {
        showWarningToast(t("bookingDetails.toast.bookingCancelledCodesLeft"));
      } else {
        showSuccessToast(t("bookingDetails.toast.bookingCancelled"));
      }
      onUpdate?.();
    } catch (err) {
      showErrorToast(
        translateApiError(err, "bookingDetails.toast.bookingCancelError"),
      );
    } finally {
      setActionLoading(false);
    }
  };

  const dateInfo = useMemo(() => {
    if (!booking) {
      return {
        totalNights: 0,
        createdAtLong: "",
      };
    }
    const fromDate = new Date(booking.from);
    const toDate = new Date(booking.to);
    const nights = Math.ceil(
      (toDate.getTime() - fromDate.getTime()) / (1000 * 60 * 60 * 24),
    );
    return {
      totalNights: nights,
      createdAtLong: booking.created_at
        ? formatLongDate(booking.created_at)
        : "",
    };
  }, [booking]);

  const showsCheckinSection =
    propertyRole === PropertyAccessLevel.Owner ||
    propertyRole === PropertyAccessLevel.Manager;
  // The stay-summary fields are owner-only end to end: the API strips them from
  // the payload and rejects PATCHes for everyone else, so don't render the
  // section at all for other roles (or in admin mode).
  const showStaySummary = propertyRole === PropertyAccessLevel.Owner && !admin;
  // Charges are owner-only too (the API strips them for everyone else); owner stays have none.
  const showCharges =
    propertyRole === PropertyAccessLevel.Owner &&
    !admin &&
    !isOwnerStay(booking?.channel);
  // Admins get the registered-guest / SES section too, but strictly read-only
  // (no edit callbacks below), so they can see who checked in without the
  // owner-only write actions.
  // Owner stays have no guest check-in and are never reported to SES.
  const ownerStay = isOwnerStay(booking?.channel);
  const showCheckin = (showsCheckinSection || admin) && !ownerStay;
  const canEditGuest = showsCheckinSection;
  const canEditTimes = showsCheckinSection;

  const isCancelled = booking?.status.toLowerCase() === "cancelled";
  // `to` is a plain YYYY-MM-DD, so compare it with today's local date in that format: a stay that ends
  // today can still be cancelled.
  const hasEnded =
    booking != null && booking.to < new Date().toLocaleDateString("en-CA");
  const canCancelBooking =
    booking != null &&
    !admin &&
    propertyRole === PropertyAccessLevel.Owner &&
    booking.synced_by_channel === false &&
    !isCancelled &&
    !hasEnded;

  const guestFullName = booking
    ? `${booking.guest_first_name || ""} ${booking.guest_last_name || ""}`.trim() ||
      (t("bookingDetails.unknownGuest") as string)
    : "";

  const handleCloseDeleteModal = () => setAccessCodeToDelete(null);

  const totalExpectedGuests = booking
    ? (booking.adults_count ?? 0) +
      (booking.children_count ?? 0) +
      (booking.infants_count ?? 0)
    : 0;

  const translateGuestError = (err: unknown): string => {
    const code = err instanceof ApiClientError ? err.code : null;
    const key = code ? `guestDetailsDrawer.error.${code}` : null;
    if (key && t(key) !== key) return t(key) as string;
    return t("guestDetailsDrawer.saveError");
  };

  const handleSaveGuest = async (data: GuestRegistrationRequest) => {
    if (!bookingId) return;
    setGuestSaveError(null);
    setGuestSaving(true);
    try {
      if (selectedGuestId) {
        await apiClient.updateGuest(selectedGuestId, data);
        showSuccessToast(t("guestDetailsDrawer.toast.updated"));
      } else {
        await apiClient.createBookingGuest(bookingId, data);
        showSuccessToast(t("guestDetailsDrawer.toast.created"));
      }
      await refetch();
      setSelectedGuestId(null);
      setPendingSlotIndex(null);
      setGuestDrawerMode("view");
      onUpdate?.();
    } catch (err) {
      setGuestSaveError(translateGuestError(err));
    } finally {
      setGuestSaving(false);
    }
  };

  const handleDeleteGuest = async () => {
    if (!selectedGuestId) return;
    try {
      await apiClient.deleteGuest(selectedGuestId);
      showSuccessToast(t("guestDetailsDrawer.toast.deleted"));
      setSelectedGuestId(null);
      setGuestDrawerMode("view");
      await refetch();
      onUpdate?.();
    } catch (err) {
      // Keep the confirmation modal open so the user can retry / cancel.
      showErrorToast(translateGuestError(err));
      throw err;
    }
  };

  const registeredCount = booking?.guests?.length ?? 0;
  const guestIds = booking?.guests?.map((g) => g.id) ?? [];
  const selectedGuestIndex = selectedGuestId
    ? guestIds.indexOf(selectedGuestId)
    : -1;
  const openGuest = (guestId: string) => {
    setPendingSlotIndex(null);
    setGuestSaveError(null);
    setGuestDrawerMode("view");
    setSelectedGuestId(guestId);
  };

  const closeGuest = () => {
    setSelectedGuestId(null);
    setPendingSlotIndex(null);
    setGuestDrawerMode("view");
    setGuestSaveError(null);
  };

  const cards: BookingCardSpec[] = [];
  if (booking) {
    const contactMissing =
      (booking.channel ?? "").toLowerCase() === "direct" &&
      !booking.guest_email?.trim() &&
      !booking.guest_phone?.trim();
    cards.push({
      id: "booking",
      title: t("bookingModal.section.booking") as string,
      icon: <IconCalendarEvent stroke={1.9} />,
      tone: "res",
      summary:
        [booking.guest_email, booking.guest_phone]
          .filter(Boolean)
          .join(" · ") || (t("bookingModal.summary.noContact") as string),
      pending:
        contactMissing && canEditGuest
          ? (t("bookingModal.pending.contact") as string)
          : null,
      content: (
        <>
          <BookingInfoSection
            bookedAt={dateInfo.createdAtLong}
            channel={booking.channel}
            channelId={ownerStay ? null : booking.channel_id}
            totalNights={dateInfo.totalNights}
          />
          <div className={classes.cardDivider} />
          <GuestDetailsForm
            initialData={guestInitialData}
            onSave={handleGuestDetailsSave}
            loading={actionLoading}
            canEdit={canEditGuest}
            showFirstName={canEditGuest || booking.guest_first_name != null}
            showLastName={canEditGuest || booking.guest_last_name != null}
            contactRequired={(booking.channel ?? "").toLowerCase() === "direct"}
            paymentTypeLocked={ownerStay}
            showContact={canEditGuest || booking.guest_email != null || booking.guest_phone != null}
            showPaymentType={canEditGuest || booking.payment_type != null}
          />
        </>
      ),
    });

    if (showCheckin) {
      const missing = Math.max(0, totalExpectedGuests - registeredCount);
      cards.push({
        id: "guests",
        title: t("bookingModal.section.guests") as string,
        icon: <IconUsers stroke={1.9} />,
        tone: "hue",
        summary:
          totalExpectedGuests > 0
            ? (t("bookingModal.summary.registered", {
                done: Math.min(registeredCount, totalExpectedGuests),
                total: totalExpectedGuests,
              }) as string)
            : (t("bookingModal.summary.noGuestCount") as string),
        pending:
          missing > 0 && !isCancelled
            ? (t("bookingModal.pending.guests", { count: missing }) as string)
            : null,
        content: (
          <CheckinSection
            booking={booking}
            // Admin mode is read-only, but registered guests stay clickable to inspect them.
            onGuestClick={openGuest}
            // Admin mode stays read-only: no callback keeps pending slots non-interactive.
            onPendingSlotClick={
              admin
                ? undefined
                : (slotIndex) => {
                    setSelectedGuestId(null);
                    setGuestSaveError(null);
                    setGuestDrawerMode("create");
                    setPendingSlotIndex(slotIndex);
                  }
            }
          />
        ),
      });

      const pvState = computeSesState(booking);
      const hasRh = (booking.ses_communications ?? []).some(
        (c) => c.type === "rh",
      );
      cards.push({
        id: "ses",
        title: t("bookingModal.section.ses") as string,
        icon: <IconShieldCheck stroke={1.9} />,
        tone: "ses",
        summary: pvState
          ? (t(SES_STATE_LABEL_KEY[pvState]) as string)
          : (t("bookingModal.summary.noSes") as string),
        pending:
          pvState === "error"
            ? (t("bookingModal.pending.sesError") as string)
            : null,
        content:
          pvState || hasRh ? (
            <div className={classes.sesStack}>
              <PvSesBanner booking={booking} />
              <RhSesBanner sesCommunications={booking.ses_communications} />
            </div>
          ) : (
            <p className={classes.cardEmpty}>
              {t("bookingModal.sesEmpty") as string}
            </p>
          ),
      });
    }

    if (showCharges) {
      const charges = booking.charges;
      cards.push({
        id: "charges",
        title: t("bookingCharges.title") as string,
        icon: <IconReceipt stroke={1.9} />,
        tone: "cob",
        summary: charges
          ? `${formatMoney(charges.total_cents, charges.currency, i18n.language)}${
              charges.locked ? ` · ${t("bookingCharges.locked") as string}` : ""
            }`
          : (t("bookingModal.summary.noCharges") as string),
        content: (
          <ChargesSection
            bookingId={booking.id}
            channel={booking.channel}
            charges={booking.charges}
            onChargesChanged={(next) => {
              setBooking((prev) => (prev ? { ...prev, charges: next } : prev));
              onUpdate?.();
            }}
          />
        ),
      });
    }

    if (showCharges) {
      const invoices = booking.invoices ?? [];
      const latest = invoices[invoices.length - 1];
      cards.push({
        id: "invoices",
        title: t("invoices.title") as string,
        icon: <IconFileInvoice stroke={1.9} />,
        tone: "cob",
        summary: latest
          ? `${latest.full_number}${invoices.length > 1 ? ` · ${t("invoices.summary.documents", { count: invoices.length }) as string}` : ""}`
          : (t("invoices.summary.none") as string),
        content: (
          <InvoiceSection
            bookingId={booking.id}
            invoices={booking.invoices}
            chargesKey={`${booking.charges?.updated_at ?? ""}:${booking.charges?.total_cents ?? ""}`}
          />
        ),
      });
    }

    if (smartLocks.length > 0) {
      const codes = booking.access_codes ?? [];
      const accessCompleted = isCancelled || new Date(booking.to) < new Date();
      cards.push({
        id: "access",
        title: t("bookingDetails.accessCodes") as string,
        icon: <IconKey stroke={1.9} />,
        tone: "acc",
        summary:
          codes.length > 0
            ? codes
                .map((c) => c.smartlock_name)
                .filter(Boolean)
                .join(" · ") ||
              (t("bookingDetails.codesActive", {
                count: codes.length,
              }) as string)
            : (t("bookingModal.summary.noCodes") as string),
        pending:
          codes.length === 0 && !accessCompleted
            ? (t("bookingModal.pending.access") as string)
            : null,
        content: (
          <AccessCodesSection
            accessCodes={codes}
            onCreateAccessCode={handleCreateAccessCode}
            onDeleteAccessCode={setAccessCodeToDelete}
            loading={actionLoading}
            isCompleted={accessCompleted}
          />
        ),
      });
    }

    if (booking.cleaning_task) {
      const task = booking.cleaning_task;
      cards.push({
        id: "cleaning",
        title: t("bookingDetails.cleaningTask") as string,
        icon: <IconSparkles stroke={1.9} />,
        tone: "lim",
        summary: [
          task.assigned_to_name ||
            (t("bookingModal.summary.unassigned") as string),
          formatTaskWhen(task.from, i18n.language),
        ]
          .filter(Boolean)
          .join(" · "),
        content: (
          <CleaningTaskSection
            task={task}
            team={team}
            defaultCleanerId={defaultCleanerId}
            onTaskUpdated={(next) =>
              setBooking((prev) =>
                prev ? { ...prev, cleaning_task: next } : prev,
              )
            }
            onChange={onUpdate}
          />
        ),
      });
    }

    if (showStaySummary) {
      const host = booking.would_host_again;
      cards.push({
        id: "summary",
        title: t("bookingDetails.staySummary") as string,
        icon: <IconMessage2 stroke={1.9} />,
        tone: "resu",
        summary:
          host == null
            ? (t("bookingModal.summary.notReviewed") as string)
            : (t(
                host
                  ? "bookingModal.summary.hostAgainYes"
                  : "bookingModal.summary.hostAgainNo",
              ) as string),
        content: (
          <GuestStaySummarySection
            initialData={staySummaryInitialData}
            checkoutReport={booking.cleaning_task?.job_report ?? null}
            onSave={handleSaveStaySummary}
            loading={actionLoading}
          />
        ),
      });
    }
  }

  return (
    <>
      <BookingModal
        opened={opened}
        onClose={onClose}
        loading={loading}
        resetKey={booking?.id ?? null}
        behind={guestDrawerOpened}
        header={(requestClose) =>
          booking && (
            <BookingModalHeader
              booking={booking}
              guestFullName={guestFullName}
              totalNights={dateInfo.totalNights}
              totalGuests={totalExpectedGuests}
              canEditTimes={canEditTimes}
              onSaveTimes={handleSaveStayTimes}
              onClose={requestClose}
            />
          )
        }
        notices={
          (error || isCancelled) && (
            <>
              {error && (
                <Alert
                  color="red"
                  radius="lg"
                  title={t("bookingDetails.error") as string}
                >
                  {error}
                </Alert>
              )}
              {isCancelled && (
                <Alert color="red" radius="lg">
                  {t("bookingDetails.cancelledNotice")}
                </Alert>
              )}
            </>
          )
        }
        cards={cards}
        footer={
          canCancelBooking && (
            <div className={classes.cancelBooking}>
              <KitButton
                size="sm"
                variant="danger"
                onClick={() => setCancelModalOpened(true)}
              >
                {t("bookingDetails.cancelBooking")}
              </KitButton>
            </div>
          )
        }
      />

      <CancelBookingModal
        opened={cancelModalOpened}
        onClose={() => setCancelModalOpened(false)}
        onConfirm={handleCancelBooking}
        loading={actionLoading}
      />

      <DeleteAccessCodeModal
        opened={accessCodeToDelete !== null}
        onClose={handleCloseDeleteModal}
        onConfirm={handleDeleteAccessCode}
        loading={actionLoading}
      />

      <GuestDetailsDrawer
        guest={selectedGuest}
        opened={guestDrawerOpened}
        mode={guestDrawerMode}
        onClose={closeGuest}
        bookingCode={booking?.channel_id ?? null}
        sesSubmittedAt={booking ? sesLockSubmittedAt(booking) : null}
        canEdit={canEditGuest}
        canDelete={canEditGuest && selectedGuestId !== null}
        onDelete={handleDeleteGuest}
        onSave={handleSaveGuest}
        saving={guestSaving}
        submitError={guestSaveError}
        slotIndex={pendingSlotIndex}
        totalSlots={totalExpectedGuests}
        bookingHasMinors={
          (booking?.children_count ?? 0) + (booking?.infants_count ?? 0) > 0
        }
        context={
          <GuestContextStrip
            direction="back"
            actionLabel={t("guestDetailsDrawer.backToBooking") as string}
            onAction={closeGuest}
          >
            {selectedGuestIndex >= 0
              ? (t("guestDetailsDrawer.guestOf", {
                  n: selectedGuestIndex + 1,
                  total: Math.max(totalExpectedGuests, guestIds.length),
                }) as string)
              : guestFullName}
          </GuestContextStrip>
        }
        onPrev={
          selectedGuestIndex > 0
            ? () => openGuest(guestIds[selectedGuestIndex - 1])
            : undefined
        }
        onNext={
          selectedGuestIndex >= 0 && selectedGuestIndex < guestIds.length - 1
            ? () => openGuest(guestIds[selectedGuestIndex + 1])
            : undefined
        }
      />
    </>
  );
}
