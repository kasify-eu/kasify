---
id: invoicing
title: Invoicing
summary: >-
  Invoices of bookings: issuers, complete and simplified invoices numbered per issuer and year,
  a Spanish PDF stored once in a private bucket, rectifying invoices by differences, the
  guest's invoice details asked at check-in and invoices emailed to the guest. Owner-only.
status: draft
owners: [api]
last_reviewed: 2026-12-12
paths:
  - "api/src/main/kotlin/**/*Invoice*.kt"
  - "api/src/main/kotlin/**/*Issuer*.kt"
  - "api/src/main/kotlin/services/invoicing/**"
  - "api/src/main/kotlin/services/storage/**"
  - "dashboard/app/types/invoicing.ts"
  - "dashboard/app/routes/dashboard/invoicing/**"
  - "dashboard/app/components/checkin/**"
code:
  - api/src/main/kotlin/routes/Issuers.kt
  - api/src/main/kotlin/routes/Invoices.kt
  - api/src/main/kotlin/services/invoicing/IssuerService.kt
  - api/src/main/kotlin/services/invoicing/InvoiceService.kt
  - api/src/main/kotlin/services/invoicing/InvoiceBuilder.kt
  - api/src/main/kotlin/services/invoicing/InvoicePdfRenderer.kt
  - api/src/main/kotlin/services/invoicing/InvoiceBookService.kt
  - api/src/main/kotlin/services/invoicing/InvoiceBookRenderer.kt
  - api/src/main/kotlin/services/invoicing/InvoiceEmailService.kt
  - api/src/main/kotlin/services/invoicing/InvoiceAttachmentLoader.kt
  - api/src/main/kotlin/services/CheckinService.kt
  - api/src/main/kotlin/db/InvoiceRequestsRepository.kt
  - api/src/main/kotlin/model/InvoiceBook.kt
  - api/src/main/kotlin/services/storage/DocumentStorage.kt
  - api/src/main/kotlin/db/IssuersRepository.kt
  - api/src/main/kotlin/db/InvoicesRepository.kt
  - api/src/main/resources/db/migration/V8__issuers_and_invoices.sql
  - api/src/main/resources/db/migration/V9__invoice_requests_and_emails.sql
tests:
  - api/src/test/kotlin/routes/InvoicesRouteTest.kt
  - api/src/test/kotlin/routes/InvoiceCheckinAndEmailRouteTest.kt
  - dashboard/tests/e2e/checkin/checkin-guest.spec.ts
related: [booking-charges, bookings]
---

# Invoicing

The owner issues the invoice of a booking from its charges (specs/booking-charges.md). Kasify
numbers it, renders a Spanish PDF, stores it once and locks the charges. An
issued invoice never changes: mistakes are corrected with a rectifying invoice. Everything here is
owner-only: managers, staff and contractors see nothing.

Legal base: Reglamento de facturación (RD 1619/2012). Arts. 6 (complete invoice), 7 (simplified,
up to 400 € VAT included), 15 (rectifying invoices).

## Glossary

- **Issuer** (`issuers`): who invoices — the owner as a natural person or a company. An account
  may have several; one is the **default**. Each property invoices through its own issuer
  (`properties.issuer_id`) or, when unset, the default.
- **Series** (`invoice_series`): one per issuer, kind and year. Invoices `2026-0001…`, rectifying
  invoices `R2026-0001…`. Simplified invoices share the series with complete ones.
- **Type**: `complete` (with the recipient's name, address and tax ID) or `simplified`.
- **Kind**: `invoice` (the booking's original, at most one) or `rectifying`.
- **Current position**: what the booking is invoiced for right now — the lines of the latest
  document (original or rectifying) that aren't `cancelled`.

## Features

### INV-001 · Issuers
status: available

- API: `GET/POST /v1/issuers`, `GET/PATCH/DELETE /v1/issuers/{id}`. Scoped to the caller's
  account; another account's issuer answers 404 `issuers.not_found`.
- **Rules**
  - Required: legal name, tax ID, address, postal code, city, country (ISO alpha-2,
    unknown → 400 `issuers.unknown_country`). Lengths and email are checked: 400
    `issuers.invalid`. Tax IDs are normalized (upper case, no spaces).
  - The type is deduced from the tax ID, not chosen: a DNI or NIE is a person (`individual`), a
    CIF starting with E a community of property (`community`), any other CIF an entity
    (`company`).
  - A Spanish address picks the province and municipality from the geo tables (`province_id`,
    `city_id`), as properties and check-in do: missing → 400 `issuers.city_required`, unknown or
    from another province → 400 `issuers.unknown_city`. Their names fill `province` and `city`,
    which the invoices print. Other countries take the city (and optionally the province) as
    text. The issuer's address has no effect on taxes: the rate depends on the property's
    province (booking-charges CHG-003).
  - The account's first issuer is the default; `is_default: true` moves it.
  - Once an issuer has invoices, its tax ID can't change (409 `issuers.tax_id_locked`) and it
    can't be deleted (409 `issuers.has_invoices`); archive it instead. Other fields can change
    and apply to future invoices only: issued ones keep a snapshot.
  - Archiving or deleting the default: with one other active issuer, it becomes the default;
    with several, 409 `issuers.default_required` until the owner picks one. Properties that used
    an archived or deleted issuer go back to the default. An archived issuer can't be the
    default (409 `issuers.archived`).
  - `warnings`: `verifactu_check` (companies: VERI\*FACTU applies to them first).
  - Only Spanish IVA is supported.

### INV-002 · Issuer of a property
status: available

- API: `issuer_id` and `tourist_license_number` on the property (PUT/PATCH). `issuer_id` is
  owner-only in responses.
- **Rules**
  - `issuer_id` must be an active issuer of the property's account (else 400
    `properties.invalid_issuer`); `""` goes back to the default.
  - The issuer used is the property's when set and active, otherwise the account's default.
  - `arrendador_nif` stays apart (SES); it is only a suggestion when creating the first issuer.

### INV-003 · Proposal and preview
status: available

- API: `GET /v1/bookings/{id}/invoices/proposal`, `POST /v1/bookings/{id}/invoices/preview`
  (same body as issuing, returns the PDF watermarked BORRADOR across the page, saves nothing).
- **Rules**
  - `blocking`: `no_issuer`, `no_charges`, `owner_stay`, `already_issued`, `zero_total`.
  - The proposed recipient is what the guest asked for at check-in (INV-010), else the first
    registered guest, else the booking's principal guest (DNI/NIE → `nif` ES; passport →
    nationality). `guests` lists every registered guest as a ready-made recipient (`guest_id`,
    `recipient`) so the owner can bill any of them. `checkin_request` returns the guest's answer
    and `suggested_email` where to email the invoice (INV-011).
  - The body may carry edited `charges` (as in CHG-002): the preview uses them without saving.
  - Type: `complete` when the total is over 400 €, recipient data is given, or the guest asked at
    check-in for an invoice to themselves, another person or a company; otherwise `simplified`.
    The owner can force `complete`. Over 400 € a simplified invoice is refused
    (400 `invoices.simplified_over_limit`).
  - A complete invoice needs the recipient's name and full address (400
    `invoices.recipient_required`); a company also needs its tax ID (400
    `invoices.company_tax_id_required`). A person's tax ID is recommended
    (`recipient_tax_id_missing` warning). The preview doesn't apply these two rules: it draws the
    draft with whatever customer data there is, and only issuing requires it.
  - Warnings: `recipient_tax_id_missing`, `recipient_incomplete`, `booking_cancelled` (a
    cancelled booking with a penalty can still be invoiced), `tourist_license_missing`,
    `exemption_note_required`.
  - An exempt line with reason `other` needs the legal text from the owner (`exemption_note`,
    400 `invoices.exemption_note_required`). The other reasons print "art. 20.Uno.23º LIVA".

### INV-004 · Issue
status: available

- API: `POST /v1/bookings/{id}/invoices` → 201 with the invoice.
- **Rules**
  - One original invoice per booking (409 `invoices.already_issued`); never for owner stays
    (409 `invoices.owner_stay`); needs charges (409 `invoices.no_charges`), an issuer (409
    `invoices.no_issuer`) and a non-zero total (400 `invoices.zero_total`).
  - Issue date: today in the property's time zone. Operation date: the charges' tax point date.
    Issuing before the check-out, the invoice screen warns that the invoice will be dated today.
    A complete invoice without the customer's name and full address can't be issued from the
    screen: a red alert says what is missing and the issue button stays disabled.
  - The lines are a copy of the charge lines, with their quantity, unit price and whether it
    includes VAT (a rectifying invoice cancels lines with the unit price negated). Issuer,
    recipient and booking data are snapshotted on the invoice.
  - Edited `charges` in the body are validated as in CHG-002 and saved, locked, in the same
    transaction.
  - Issuing locks the booking and checks nothing was issued for it since the proposal: a second
    request at the same time gets 409 `invoices.already_issued` (a rectifying invoice: 409
    `invoices.changed`, the owner reviews it again).
  - The PDF is uploaded last in the transaction: a failed upload rolls the invoice back.
  - Issuing locks the charges (`locked_at`): they can't be changed or deleted afterwards
    (CHG-002).

### INV-005 · Numbering
status: available

- **Rules**
  - Numbers are consecutive without gaps per issuer, kind and year: number, PDF and row are
    created in one transaction that holds the issuer's row lock (and its series row). The issuer's
    concurrent issues, of any kind, wait.
  - `previous_invoice_id` chains each issuer's invoices, originals and rectifying ones, in order
    of issue (for VERI\*FACTU). It's set when issuing; the trigger keeps it fixed.

### INV-006 · Immutability
status: available

- **Rules**
  - A database trigger refuses any UPDATE or DELETE of `invoices` (except `hash` and
    `aeat_status`, reserved for VERI\*FACTU) and of `invoice_lines`.
  - Bookings and properties with invoices can't be hard-deleted (foreign keys RESTRICT).

### INV-007 · Rectifying invoices
status: available

- API: `POST /v1/invoices/{id}/rectifications` (and `/rectifications/preview`). `{id}` is the
  original invoice; a rectifying invoice can't be rectified (409 `invoices.not_original`).
- **Rules**
  - By differences: the rectifying invoice cancels the current position (lines `cancelled`,
    negated) and adds the corrected lines (`new`); its total is the difference.
  - `booking_cancelled`: cancels everything; only once (409 `invoices.already_cancelled` for any
    further rectification).
  - `amounts_changed`: takes the corrected `charges`, validated as in CHG-002; they replace the
    booking's charges in the same transaction and stay locked. It may also take the `recipient`:
    a simplified invoice corrected over 400 € becomes complete and needs one.
  - `recipient_changed`: takes the corrected `recipient` (e.g. to add the guest's data to a
    simplified invoice); the lines are cancelled and added again unchanged.
  - `other`: needs a `note`; may take corrected `charges` and `recipient`. The invoice screen
    lets the owner edit both.
  - No change at all → 400 `invoices.nothing_to_rectify`. A line's tax category counts as a
    change, even with the same rate.
  - Same type as the original, unless the corrected amount goes over 400 € (then complete).

### INV-008 · PDF and storage
status: available

- API: `GET /v1/invoices` (filters `issuer_id`, `property_id`, `from`, `to`, `kind`, `q`;
  paginated), `GET /v1/invoices/{id}`, `GET /v1/invoices/{id}/pdf`, `GET /v1/bookings/{id}/invoices`,
  and `invoices` (summaries) on `GET /v1/bookings/{id}` for the owner.
- **Rules**
  - The PDF is rendered once, when issuing, and stored in the private bucket (`BUCKET_PRIVATE`)
    at `accounts/{account_id}/invoices/{issuer_id}/{year}/{full_number}-{invoice_id}.pdf`. In
    development without the variable, files go to `data/documents/`; production refuses to
    start without it.
  - Downloads serve the stored bytes, never a re-render. The SHA-256 saved on the invoice is
    checked; a missing or altered file answers 500 `invoices.document_unavailable`.
  - Spanish, with the English name in small type under the issue date's label, under each
    heading of the lines table and under each line of the totals. Fonts embedded (DejaVu Sans). No logo yet.
  - Layout: issuer and invoice number/issue date on top; customer and stay side by side (the
    stay shows the property, its tourist licence number under it, the address, dates and
    nights, and `Ref:` with the channel reference); the lines; the totals per rate and the
    TOTAL; then the notes (the exemption mention and the invoice's notes); a footer on every
    page with the issuer's footer text and its name and NIF. The operation date is not printed (the stay dates
    show it).
  - Line columns: concept, quantity, unit price and base (amount on simplified invoices). A
    VAT column is added only when the lines carry more than one rate (exempt counts as one).
  - Lines show quantity and unit price: VAT included on simplified invoices, VAT excluded on
    complete ones (RD 1619/2012 art. 6.1.f). The price entered when it is of that kind;
    otherwise total (or base) / quantity, rounded half up.
  - The bucket should have an R2 bucket lock (retention 6 years, Código de Comercio art. 30).
- **UI:** `/bookings/{id}/invoice` issues and rectifies on one page: booking summary, issuer,
  editable lines (quantity × unit price, with VAT included or on top), simplified/complete
  cards, "Bill to" (see INV-010) with one customer form — "name or company name", tax ID and
  address, no person/company choice: a company NIF or an EU VAT number makes it a company — and
  a live PDF preview. The booking panel only lists the invoices with their PDFs and links
  to that page.

### INV-009 · Invoice book export
status: available

- API: `GET /v1/invoices/book?issuer_id=&from=&to=` → `application/zip`
  (`facturas-{NIF}-{period}.zip`, period `2026-T4`, `2026` or `{from}_{to}`).
- **Rules**
  - The book of invoices issued (libro registro de facturas expedidas) of one issuer: every
    invoice whose issue date falls in `from`..`to`, both included, in order of issue, originals
    and rectifying ones. `issuer_id`, `from` and `to` are required (400); the period can't go
    backwards nor last more than a year (400 `invoices.book_invalid_period`); another account's
    issuer answers 404 `issuers.not_found`. Archived issuers can be exported.
  - The ZIP holds `libro-facturas-emitidas-{NIF}-{period}.pdf`, the same as `.csv`, and
    `facturas/{full_number}.pdf` for each invoice. An empty period still gives the book (it says
    there are no invoices).
  - One row per invoice and VAT rate (exempt lines in one `Exento` row): number, issue date,
    operation date, type (Completa, Simplificada, Rectificativa, Rectificativa (simplificada)),
    the invoice it rectifies, recipient name and tax ID, base, rate, VAT; the invoice total on
    its first row only. Rectifying invoices count with their sign (by differences). Then the base
    and VAT per rate, the totals and the amount invoiced.
  - PDF: A4 landscape, Spanish, DejaVu Sans, the period's name ("4º trimestre 2026", "Año 2026"),
    a footer with the issuer and page numbers. Rendered on request, never stored.
  - CSV for Spanish Excel: UTF-8 with BOM, `;`, decimal comma without thousands separator, dates
    dd/mm/yyyy, CRLF. It also has the recipient's document type and country, the property and
    the booking reference. Text that Excel would run as a formula gets a leading `'`.
  - The invoice PDFs are the stored ones, checked against their SHA-256 (INV-008): a missing or
    altered one fails the whole export with 500 `invoices.document_unavailable`.
  - It's the readable book for the gestoría, not the AEAT file to import in Pre303 (phase 4).
- **UI:** "Exportar libro" on `/invoicing` opens a dialog: issuer (when there are several; the
  page's issuer filter, else the default), year and quarter or whole year (in the first 20 days
  of a quarter it proposes the one just ended), and downloads the ZIP.

### INV-010 · Invoice details at check-in
status: available

- API: `invoice_question` on `GET /v1/checkin/{code}`; `invoice` on `POST /v1/checkin/{code}/guests`
  (`choice`, `recipient`, `email`); `checkin_asks_invoice` on the property (PUT/PATCH, owner-only
  in responses); `checkin_request` on the proposal (INV-003).
- **Rules**
  - The check-in asks "who should the invoice be made out to?" before the first guest registers,
    when the property asks for it (`checkin_asks_invoice`, on by default), has an issuer (its own
    or the account's default, so it turns on by itself with the first issuer), isn't an owner
    stay and nobody answered yet. Later guests aren't asked; an answer they send is ignored.
  - Choices: `guest` ("for me": the guest who answers, with their check-in data) or `other`
    ("for another person or a company", typed by the guest). There is no "no invoice" choice:
    every stay is invoiced. Optional: without an answer the proposal works as before.
  - A typed recipient needs what a complete invoice needs: name (or company name), address,
    postal code, city and country (400 `validation_error`). Its `kind` follows the tax ID: an EU
    VAT number or a Spanish company NIF makes it a company, anything else a person.
  - `email` is where to send the invoice; for `guest`, the guest's own email when omitted.
  - One answer per booking, kept in `booking_invoice_requests`, apart from `guests`: the
    traveller registry goes to SES, the invoice details don't. The first answer wins.
  - The owner reviews it on the invoice screen and can bill someone else; once issued, the
    recipient is copied into the invoice (INV-004).
- **UI:** an "Invoice" section in the first guest's form: "for me" or "for another person or a
  company"; the latter shows one form with "name or company name", tax ID and address. An
  optional email. "Ask for the invoice details at check-in" in
  the property's taxes section. On the invoice screen, "Bill to" lists every source of customer
  data, grouped: what the guest gave at check-in (starred, picked when the screen opens), the
  registered guests ("Name · guest N"), the corrected invoice's customer when rectifying, the
  booking's main guest when nobody registered, and other details typed by hand. A guest's data
  show read-only, with "Edit details" to open the form (it opens by itself when a complete invoice
  needs data they lack); leaving a guest drops what was typed in its data. The other sources show
  the form and keep their edits when switching. "Undo my changes" goes back to a source's data.

### INV-011 · Email the invoice
status: available

- API: `POST /v1/invoices/{id}/emails` (`email`, `locale` es|en, default es) → 201 with the email;
  `emails` (each with `status` sending | sent | failed) on every invoice; `suggested_email` on
  `GET /v1/bookings/{id}/invoices` and on the proposal.
- **Rules**
  - Owner only, like the rest (another account's invoice: 404 `invoices.not_found`). Any
    invoice, original or rectifying, as many times as needed. A bad address: 400
    `invoices.invalid_email`.
  - Delivered through the notifications outbox (`invoice_to_guest`, email only) with retries; the
    stored PDF is attached when sending, checked against its SHA-256 (INV-008), never
    re-rendered. Replies go to the issuer's email when it has one.
  - Each send is recorded in `invoice_emails`; its status is the one of its notification.
  - The suggested address: the one given at check-in, else the first registered guest's, else
    the booking's principal guest's.
- **UI:** a mail button on each invoice of the booking panel opens "Send invoice": the address
  (the last one used, else the suggested one) and the email's language. Under each invoice, the
  last send and its status.

## Gaps

- VERI\*FACTU (hash chain, QR, AEAT submission) is not implemented; the columns are reserved.
- No drafts: a proposal is computed on the fly and nothing is saved until issuing.
- No exchange of a simplified invoice for a complete one (canje): a `recipient_changed`
  rectification adds the recipient's data but keeps the type.
