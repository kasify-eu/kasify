---
id: bookings
title: Bookings
summary: >-
  Booking features: create, view, edit, cancel and import from channels (iCal), with the
  rules and side effects of each.
status: draft
owners: [api]
last_reviewed: 2026-12-07
paths:
  - "api/src/main/kotlin/**/*Booking*.kt"
  - "api/src/main/kotlin/jobs/CalendarImportJob.kt"
  - "dashboard/app/routes/dashboard/bookings/**"
  - "dashboard/app/components/bookings/**"
  - "dashboard/app/components/booking-details-panel/**"
code:
  - api/src/main/kotlin/routes/Bookings.kt
  - api/src/main/kotlin/services/BookingService.kt
  - api/src/main/kotlin/db/BookingsRepository.kt
  - api/src/main/kotlin/jobs/CalendarImportJob.kt
  - api/src/main/kotlin/services/ChannelBookingService.kt
  - api/src/main/kotlin/services/BookingCancellationService.kt
  - api/src/main/kotlin/model/api/requests/BookingData.kt
tests:
  - api/src/test/kotlin/routes/BookingsPropertiesAccessControlTest.kt
  - api/src/test/kotlin/routes/BookingsUpdateRouteTest.kt
  - api/src/test/kotlin/routes/BookingsCancelRouteTest.kt
  - api/src/test/kotlin/jobs/CalendarImportJobTest.kt
  - api/src/test/kotlin/db/BookingsRepositoryTest.kt
  - api/src/test/kotlin/db/BookingsDateOverlapFilterTest.kt
related: [ses-hospedajes, tasks, smart-locks, crew-access, checkin, booking-charges]
---

# Bookings

A booking is a guest stay at a property: dates, channel, principal guest and guest counts.
It is the anchor for cleaning tasks, smart-lock access codes, guest check-in and SES filings.

## Glossary

- **Channel**: where the booking came from: `direct`, `airbnb`, `booking`, `vrbo`, `google`,
  `owner` (`BookingChannel`).
- **Direct booking**: created in Kasify by the host (`channel = direct`). Kasify owns it.
- **Owner stay**: the owner staying in their own home (`channel = owner`). Created in Kasify,
  which owns it like a direct booking. It isn't a hospitality contract, so it's never reported to
  SES (no PV, no RH) and has no cost, but it's a real stay: it gets a cleaning task and access
  codes as usual. Kasify-native channels (`direct`, `owner`) are
  `BookingChannel.isKasifyNative`.
- **Imported booking**: synced from an external channel's iCal feed. The channel owns it;
  Kasify holds a mirror. In code: the sync has seen it in the feed (`last_sync_at` is set).
- **Hand-entered channel booking**: created by the owner for a non-direct channel and never seen
  in its feed (`last_sync_at` is null). Nobody else owns it, so it's edited like a direct booking
  and the sync never cancels it. If its `channel_id` later shows up in the feed, it becomes
  imported.
- **channel_id**: the booking's id in its channel. For imported bookings the sync uses
  it to match feed events to rows: Airbnb's reservation code (from the event description) or
  the Booking.com event UID without its host. For direct bookings Kasify generates a random
  10-character code.
- **Status**: `confirmed` or `cancelled` (`BookingStatus`). There is no hard delete.

## Lifecycle

```
   create (owner)  ─┐
                    ├──►  confirmed  ──►  cancelled
   import (sync)   ─┘        │               ▲
                             │  others:   owner cancels          (BOOK-004)
                             └─ imported: sync cancels when the  (BOOK-005)
                                          booking leaves the feed
```

## Features

Each feature has a `status`: **available** (works as described), **partial** (works, but some
rules aren't enforced yet; see *Gaps*), or **planned** (not built yet).

### BOOK-001 · Create a booking
status: available

The owner creates a direct booking for a property.

- API: `POST /v1/properties/{id}/bookings` · UI: `dashboard/bookings/new`
- **Rules**
  - Only the property owner can create bookings; crew get 403.
  - `from` and `to` are required.
  - The stay can't overlap another **confirmed** booking on the property:
    409 `booking.dates_conflict`. Cancelled bookings don't block.
  - The channel defaults to `direct`. For `direct` and `owner` Kasify generates the `channel_id`;
    other channels must send one.
  - An owner stay (`channel = owner`) is created the same way. It has no cost: its `payment_type`
    is always `none`, and sending any other value returns 409 `booking.owner_stay_has_no_payment`.
    The dashboard hides the channel id and check-in/SES sections for it and shows the payment type
    read-only; the principal guest is the owner.
  - `payment_type = none` ("no payment") can also be used for any other free stay; SES has no such
    code, so it's reported as `OTRO`.
  - Stay times come from the property (check-in/check-out time, timezone) and are stored on
    the booking's calendar event, not on the booking row.
- **Side effects**
  - A cleaning task is created at check-out and assigned to the property's default cleaner.
    Best-effort: if it fails, the booking is still kept.
  - A check-in code is generated for guest self-registration.
- **Tests:** `BookingsPropertiesAccessControlTest` › "Owner can create bookings",
  "Crew cannot create bookings"; `BookingsRepositoryTest` › "createBooking generates a checkin code",
  "createBooking generates a channel id for an owner stay"; `BookingsPropertiesAccessControlTest` ›
  "Owner stay is created with no payment", "Owner stay with a payment type is rejected".

### BOOK-002 · View bookings
status: available

List and read bookings, with fields filtered by the caller's role.

- API: `GET /v1/bookings`, `GET /v1/properties/{id}/bookings`,
  `GET /v1/properties/{id}/bookings/current`, `GET /v1/bookings/{id}`
- **Rules**
  - **Owner:** all fields, including `charges` (booking-charges CHG-001) and, on the single
    booking, `invoices` (invoicing INV-008).
  - **Manager:** `MANAGER`-level fields, PII included, but no owner-only fields such as
    guest review notes.
  - **Staff:** bookings without PII.
  - **Contractor:** 403 on the property and single-booking endpoints; `GET /v1/bookings` leaves
    out the bookings of those properties. Their only booking view is the
    `booking_context` on a cleaning task (see crew-access).
  - List filters: `from`/`to` keep stays overlapping that range; `status` (`confirmed` or
    `cancelled`); `checkout_before` keeps stays whose check-out date is before that day;
    `sort_descending=true` lists the newest check-in first (default: oldest first).
  - The dashboard list splits bookings into Upcoming, In progress, Past and Cancelled, one
    `GET /v1/bookings` query per tab over the chosen period (its `total` is the tab's count).
    Cancelled bookings appear only under Cancelled, with a "Cancelled" badge and struck-through
    dates, and never count towards the other three or show as an ongoing stay.
- **Tests:** `BookingsPropertiesAccessControlTest`; filters in `BookingsDateOverlapFilterTest`
  and `BookingsStatusFilterTest`.

### BOOK-003 · Edit a booking
status: partial

The owner changes a booking's dates, guest details, counts or notes.

- API: `PATCH /v1/bookings/{id}` (all fields optional)
- **Rules**
  - Only the property owner can edit; crew get 403.
  - On an **imported** booking whose sync is still enabled, only the check-in/check-out *times* can change, not the days. The
    channel also owns `status`, `channel` and `channel_id`: changing any of them returns 409
    `booking.managed_by_channel` and applies nothing. Repeating the current value is allowed.
  - `status` can't be edited on any booking: 409 `booking.status_not_editable`. Use BOOK-004.
  - An owner stay's `payment_type` stays `none`: any other value returns 409
    `booking.owner_stay_has_no_payment`.
  - A booking can't be turned into an owner stay or back (changing `channel` to or from `owner`):
    409 `booking.owner_stay_not_convertible`. Switching would strand SES filings already made or
    still owed; cancel it and create a new one instead.
  - Dates go together: sending only one of `from`/`to` is rejected by validation.
  - Omitted or null fields are left unchanged, so a field can't be reset to null.
  - Guest counts (adults/children/infants) are locked once the SES PV report is filed:
    409 `booking.ses_already_submitted`. Before that, changing counts recomputes
    `checkin_completed_at`.
- **Side effects**
  - Changing dates or times moves the booking's smart-lock access codes to the new window.
    Best-effort. The cleaning task isn't moved (see *Gaps*).
  - Every edit bumps `updated_at`, the SES rejected-alta retry watermark (see ses-hospedajes).
  - Changing the dates recalculates the booking's charges and their VAT (booking-charges
    CHG-007). Best-effort.
  - Invoiced charges are locked and aren't recalculated; the owner corrects them with a
    rectifying invoice (invoicing INV-007).
- **Gaps**
  - No overlap check: moving dates can create a double booking.
  - Changing the check-out doesn't move the cleaning task (the sync does, BOOK-005).
  - `notes` of an imported booking can be edited, but the next sync replaces them with the feed's
    (BOOK-005).
  - `booking.ses_already_submitted` is an inline string, not a constant in `Errors.kt`.
- **Tests:** `BookingsPropertiesAccessControlTest` › "Owner can update bookings",
  "Crew cannot update bookings"; `BookingsUpdateRouteTest` (incl. "Cannot turn a booking into an
  owner stay").

### BOOK-004 · Cancel a booking
status: available

The owner cancels a booking Kasify owns: a direct one, an owner stay, or a hand-entered channel
booking nobody syncs. Imported bookings can't be cancelled in Kasify while their sync is enabled. The host
cancels them on the channel, and the sync mirrors it (BOOK-005).

- API: `POST /v1/bookings/{id}/cancel`, returns the cancelled booking · UI: "Cancel booking" in
  the booking panel, with a confirmation
- **Why not imported ones:** a cancel made in Kasify on an imported booking doesn't stick. The next
  sync sends the event again as `confirmed` and the booking comes back, while the channel
  still considers the guest booked.
- **Rules** (`BookingCancellationService.cancelByOwner`)
  - Only the property owner can cancel; crew get 403.
  - Imported booking: 409 `booking.managed_by_channel`.
  - Already cancelled: 409 `booking.already_cancelled`. There is no way to undo a cancellation.
  - Stay already ended (check-out before today at the property): 409 `booking.already_completed`.
    The guests did stay, so cancelling would withdraw their SES filing. Upcoming and ongoing stays
    can be cancelled.
  - The UI offers the action only to owners, when `synced_by_channel` is false and the stay hasn't
    ended.
- **Side effects**
  - Sets `status = cancelled` and `cancelled_at`.
  - Cancels the booking's pending tasks; started or completed ones stay on record.
  - Revokes its access codes. A code that can't be revoked doesn't block the cancellation: it stays
    in the response's `access_codes`, the UI warns the owner, and for direct bookings and owner stays
    `CalendarImportJob` retries it on every run until the stay ends.
  - An SES anulación is sent for any accepted alta, picked up by the next job tick (no hook).
  - An issued invoice is left as it is: the owner issues a `booking_cancelled` rectifying invoice
    if nothing is owed, or keeps it when a penalty was charged (invoicing INV-007).
- **Gaps**
  - The guest isn't notified.
  - A code left on a cancelled *hand-entered channel* booking isn't retried; the owner has to
    delete it. Older ones may have been cancelled by the sync by mistake, so the job skips them.
- **Tests:** `BookingsCancelRouteTest`; the retry in `CalendarImportJobTest`.

### BOOK-005 · Import bookings from channels (iCal sync)
status: partial

Kasify mirrors bookings from each property's channel calendars.

- Code: `CalendarImportJob` (scheduled per integration's `sync_interval_minutes`)
- **Rules**
  - Supported channels: `airbnb` and `booking`. `vrbo` and `google` integrations are
    skipped (no plugin yet).
  - Feed events are upserted by `(property, channel_id)`. An imported booking must have a
    `channel_id`, otherwise every tick would insert a duplicate.
  - **The channel owns** the dates, notes, `channel` and `status` (`ChannelBookingUpdate`). The
    sync compares and writes only those, and only when one differs. An owner edit to them is
    replaced by the feed's value on the next sync.
  - **Kasify owns everything else:** stay times, guest details, counts, special requests,
    payment type and review. The sync neither compares nor writes them.
  - When the channel moves a date, the booking keeps its local check-in/check-out time.
  - A cancelled booking whose event is still in the feed is confirmed again and its
    `cancelled_at` cleared.
  - Every booking in the feed gets `last_sync_at = now()`, without touching `updated_at`.
  - **Future, confirmed, imported** bookings of that channel whose `channel_id` is missing from
    the feed are cancelled. Hand-entered ones are left alone. Past bookings are never cancelled by the sync.
  - **An empty feed never cancels anything.** Zero events is far more likely an upstream or
    parser failure than a property with no bookings (`calendar.sync.feed.empty`).
  - Imports skip the overlap check: they mirror the channel even if they conflict with a
    direct booking.
- **Side effects**
  - New imported bookings get a cleaning task and a check-in code, the same as BOOK-001.
  - A cancellation by the sync triggers the same SES anulación as BOOK-004, and:
    - cancels the booking's pending tasks (started or completed ones stay on record);
    - revokes its access codes. A code that can't be revoked is retried on every run of the job
      until the stay ends.
  - If the booking comes back in the feed, the tasks cancelled with it are restored. Revoked
    access codes are not: the owner has to create new ones.
  - When the channel moves the dates, `ChannelBookingService` carries them over. Best-effort: a
    failure is logged and the booking is kept.
    - The smart-lock access codes move to the new window.
    - If the check-out moved, the booking's cleaning tasks shift by the same number of days and
      keep their times. Only pending ones dated on or after the old check-out: started or
      completed cleanings and mid-stay ones stay put.
    - The booking's charges are recalculated (booking-charges CHG-007).
- **Gaps**
  - `last_sync_at` was never written before 2026-11-30 and wasn't backfilled: an older booking counts
    as imported once the first sync sees it in the feed.
  - A failed smart-lock move isn't retried: on the next tick the booking already matches.
  - Codes can be created on a cancelled booking (`POST /v1/bookings/{id}/accesscode` doesn't check
    the status; the dashboard hides the button). The next run of the job revokes them.
- **Tests:** `CalendarImportJobTest`; the parsers are covered by `AirbnbCalendarSyncPluginTest`
  and `BookingCalendarSyncPluginTest`.
