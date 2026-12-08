---
id: booking-charges
title: Booking charges and VAT
summary: >-
  What the guest was charged for each booking, line by line, with the VAT of each line (IVA 10%
  on short-term rentals from 2026-12-01), plus tax rates and a monthly revenue report.
status: draft
owners: [api]
last_reviewed: 2026-12-07
paths:
  - "api/src/main/kotlin/**/*Charge*.kt"
  - "api/src/main/kotlin/**/*Tax*.kt"
  - "api/src/main/kotlin/**/*Revenue*.kt"
  - "api/src/main/kotlin/routes/Reports.kt"
  - "api/src/main/kotlin/services/tax/**"
  - "dashboard/app/types/booking-charges.ts"
code:
  - api/src/main/kotlin/routes/BookingCharges.kt
  - api/src/main/kotlin/routes/TaxRates.kt
  - api/src/main/kotlin/routes/Reports.kt
  - api/src/main/kotlin/services/BookingChargesService.kt
  - api/src/main/kotlin/services/tax/TaxCalculator.kt
  - api/src/main/kotlin/services/tax/TaxTreatmentResolver.kt
  - api/src/main/kotlin/db/BookingChargesRepository.kt
  - api/src/main/kotlin/db/TaxRatesRepository.kt
  - api/src/main/resources/db/migration/V4__tax_enums.sql
  - api/src/main/resources/db/migration/V5__tax_rates_and_booking_charges.sql
  - api/src/main/resources/db/seed/V6__tax_rates_seed.sql
tests:
  - api/src/test/kotlin/routes/BookingChargesRouteTest.kt
  - api/src/test/kotlin/services/tax/TaxCalculatorTest.kt
  - api/src/test/kotlin/services/tax/TaxTreatmentResolverTest.kt
  - api/src/test/kotlin/DatabaseMigrationsTest.kt
related: [bookings, invoicing]
---

# Booking charges and VAT

From 2026-12-01 short-term tourist rentals in Spain pay IVA at 10%. A booking's **charges** are
what the guest paid, split into lines; Kasify works out each line's VAT. They are
the base for the invoices (phase 2) and the VAT returns (modelos 303/390, phase 3).

## Glossary

- **Line type** (`booking_line_type`): what the line is. `stay` (the accommodation, exactly one),
  `stay_cleaning` (a cleaning during the stay), `tourist_tax` (at most one), `extra`
  (anything else; needs a description).
- **Tax category** (`tax_category`): the VAT group the law puts the line in:
  `accommodation_and_services`, `food_and_beverage`, `passenger_transport`, `standard`.
  Optional on input: it defaults from the type (`extra` → `standard`, the rest →
  `accommodation_and_services`). `stay` and `tourist_tax` always use
  `accommodation_and_services`.
- **Tax rate**: a row of `tax_rates` (country, optional fiscal region, regime, category,
  rate, validity). Seeded for mainland Spain + Balearics only.
- **Tax point date** (`tax_point_date`): the date whose rates apply. Defaults to the check-in
  date and follows it; once the owner sets it (`tax_point_date_overridden`), it stays.
- **Treatment**: `taxable` (rate applies) or `exempt` with a reason: `long_stay`,
  `before_reform`, `habitual_residence`, `other`.
- **Hotel services** (`properties.provides_hotel_services`): cleaning during the stay, linen
  change, reception… They make a long stay taxable.

## Features

### CHG-001 · Charges on a booking
status: available

- API: field `charges` on `GET /v1/bookings/{id}` (full) and on the booking lists (header only:
  no `lines`, `tax_summary` or `warnings`). Null when the booking has no charges.
- **Rules**
  - Owner-only (`@VisibleTo(OWNER)`): managers, staff and contractors never see it.
  - Amounts are integer cents; rates are strings with two decimals (`"10.00"`).
  - `tax_summary` groups taxable lines by regime and rate, as an invoice shows them.
  - `net_payout_cents` = total − `platform_commission_cents`, when the commission is known.
  - `description` is only set on `extra` lines; clients render a localized label for the others.

### CHG-002 · Save or delete charges
status: available

- API: `PUT /v1/bookings/{id}/charges`, `DELETE /v1/bookings/{id}/charges`
- **Rules**
  - Only the property owner: crew get 403.
  - PUT replaces all lines (send the full list; array order = position).
  - 1–50 lines; each `unit_price_cents`, quantity × unit price, the sum of the lines and the
    total with VAT on top 0..10,000,000; description ≤ 200 chars;
    `platform_commission_cents` 0..10,000,000; `tax_point_date` within 365 days of the
    check-in. Otherwise 400 `booking_charges.invalid`.
  - Each line is entered as `quantity` (1..9999, default 1; e.g. 30 tourist-tax units on one
    line) × `unit_price_cents`, with `price_includes_tax` (required): `true` when the price
    includes VAT (channel prices: Airbnb, Booking…), `false` when VAT goes on top (direct
    bookings). Both are saved as entered and come back in the response; VAT is computed on the
    line, never per unit (CHG-004). Otherwise 400 `booking_charges.invalid`.
  - UI: each line has a "VAT incl. / + VAT" selector. New lines start with "+ VAT" on direct
    bookings and "VAT incl." on the other channels.
  - Exactly one `stay` line: 400 `booking_charges.stay_line_required`.
  - At most one `tourist_tax` line: 400 `booking_charges.duplicate_line_type`.
  - `extra` lines need a description: 400 `booking_charges.description_required`.
  - `exemption_reason` is required with `treatment = exempt` and not allowed otherwise:
    400 `booking_charges.exemption_reason_required`.
  - On `stay` and `tourist_tax` a `tax_category` other than `accommodation_and_services` returns
    400 `booking_charges.category_fixed_for_type`. Sending that value itself is accepted.
  - Only EUR properties: 400 `booking_charges.unsupported_currency`.
  - Owner stays have no charges: 409 `booking_charges.owner_stay`.
  - No rate for a line's category where the property is: 409 `booking_charges.no_tax_rate`
    (always so in the Canary Islands, Ceuta and Melilla for now, see CHG-004).
  - A line forced `taxable` whose category isn't taxed yet on the tax point date: 409
    `booking_charges.not_taxed_on_date` (CHG-004).
  - Invoiced charges (`locked`) can't be changed or deleted: 409 `booking_charges.locked`.
    Issuing the booking's invoice locks them (INV-004, specs/invoicing.md); corrections go
    through a rectifying invoice (INV-007).
  - DELETE on a booking without charges: 404 `booking_charges.not_found`.
- **Side effects**
  - Header and lines are saved in one transaction.
  - Never bumps `bookings.updated_at` (the SES retry watermark).

### CHG-003 · Tax rates
status: available

- API: `GET /v1/tax-rates?country=ES&date=YYYY-MM-DD` (any authenticated user; defaults: all
  countries, today).
- **Rules**
  - Returns the rows in force on that date.
  - Seed (`db/seed/V6`): ES `accommodation_and_services` 10% from 2026-12-01; `standard` 21%,
    `food_and_beverage` 10%, `passenger_transport` 10% from 2012-09-01. No rows for ES-CN,
    ES-CE, ES-ML.

### CHG-004 · VAT of each line
status: available

Two steps: the type gives the category (code), then category + place + date give the rate
(`tax_rates`).

- **Rules**, in order:
  1. A treatment chosen by the owner wins (`overridden = true`). Forced `taxable` before the
     category's first rate is in force (accommodation before 2026-12-01) → 409
     `booking_charges.not_taxed_on_date`; with no rate at all → 409 `booking_charges.no_tax_rate`.
  2. **Long stay**: a line of category `accommodation_and_services` that follows the stay
     (`stay`, `stay_cleaning`, `tourist_tax`) is exempt (`long_stay`) when the stay is 31
     nights or more and the property has no hotel services. 30 nights is taxable.
  3. Otherwise the rate in force on the tax point date for the property's country and fiscal
     region.
     - **Before the reform**: no row in force yet but later ones exist → exempt
       (`before_reform`). `extra` lines keep their rate.
     - No row at all → 409 `booking_charges.no_tax_rate`.
  - One rate per place, category and date, whatever the regime (`tax_rates_no_overlap`). If
    two ever matched, the lookup fails with an error instead of picking one.
  - Place: a property whose province has a `tax_region_code` (ES-CN Canary Islands, ES-CE
    Ceuta, ES-ML Melilla) only looks up that region's rows, **never** falls back to Spain's.
  - VAT included: `amount = quantity × unit price`, `tax = round_half_up(amount × rate / (100 +
    rate))`, `base = amount − tax`.
  - VAT on top: `base = quantity × unit price`, `tax = round_half_up(base × rate / 100)`,
    `amount = base + tax`. The base is the one entered, to the cent.
  - Exempt lines have no VAT either way: base = amount = quantity × unit price. The header is
    the sum of the lines.

### CHG-005 · Preview
status: available

- API: `POST /v1/bookings/{id}/charges/preview`. Same body, rules and response as PUT; saves
  nothing. Unlike PUT it also works on locked (invoiced) charges: the invoice screen uses it to
  show each line's VAT while rectifying.

### CHG-006 · Warnings
status: available

Non-blocking hints in `warnings`, computed on every read, never stored. Only when the property
has no hotel services and there is a `stay_cleaning` line:

- `hotel_services_suggested`: the stay is exempt as a long stay. The cleanings may count as hotel
  services, which would make it taxable.
- `stay_cleaning_without_hotel_services`: otherwise. Informative only.

### CHG-007 · Recalculation after date changes
status: available

- Triggered by a date change from `PATCH /v1/bookings/{id}` (BOOK-003) and from the iCal sync
  (BOOK-005, `ChannelBookingService`).
- **Rules**
  - Same lines, categories and owner-chosen treatments; rates looked up again.
  - `tax_point_date` follows the new check-in unless the owner set it.
  - What the owner chose that no longer fits the new dates goes back to automatic (logged): a set
    `tax_point_date` now more than 365 days from the check-in (it follows the check-in again,
    `tax_point_date_overridden = false`), and a line forced `taxable` whose category isn't taxed
    yet on the new tax point date (`overridden = false`). The charges never keep the old dates'
    VAT.
  - Locked charges are left alone.
  - Best-effort: a failure is logged and never undoes the date change.

### CHG-008 · Revenue report
status: available

- API: `GET /v1/reports/revenue?from=&to=&property_id=` (both dates required, `to` ≥ `from`,
  the range at most one year: `to` no later than `from` + 1 year − 1 day, else 400
  `reports.invalid_range`).
- **Rules**
  - Only the caller's account's properties; a `property_id` of another account → 403.
  - Charges of properties deleted since are still reported: what was charged in a period is
    declared. `missing_charges` leaves deleted properties out.
  - Months by `tax_point_date`, each with totals, `by_rate`, `exempt_total_cents`,
    `extras_total_cents` and the platform commission.
  - Cancelled bookings are reported apart (`cancelled`), not in the months.
  - `missing_charges`: confirmed, non-owner bookings with check-in in the period and no charges.

## Gaps

- Only EUR, and only Spanish IVA for mainland Spain + Balearics. IGIC (Canary Islands, models
  420/425) and IPSI (Ceuta, Melilla) aren't supported.
