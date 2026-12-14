-- Invoicing, phase 2b (specs/invoicing.md INV-010, INV-011): the guest's invoice details asked at
-- check-in, and invoices emailed to the guest.

-- The guest's answer to "who should the invoice be made out to?". Every stay is invoiced, so
-- there is no "no invoice" answer.
--   guest: the guest who answered (their check-in data)
--   other: another person or a company, typed by the guest
CREATE TYPE invoice_request_choice AS ENUM ('guest', 'other');

-- A person or a company, for an invoice's recipient.
CREATE TYPE recipient_kind AS ENUM ('person', 'company');

-- Kind of tax ID, with the values VERI*FACTU uses for foreign IDs (IDType): a Spanish NIF/NIE, an
-- EU VAT number (02), a passport (03), an ID of the country of residence (04), a certificate of
-- residence (05) or another document (06).
CREATE TYPE tax_id_type AS ENUM ('nif', 'vat_number', 'passport', 'national_id', 'residence_certificate', 'other');

-- One answer per booking, given by the first guest who registers. Kept apart from `guests`: the
-- traveller registry goes to the Ministry of the Interior (SES), the invoice details don't.
CREATE TABLE booking_invoice_requests (
    booking_id UUID PRIMARY KEY REFERENCES bookings (id) ON DELETE CASCADE,
    choice     invoice_request_choice NOT NULL,
    -- The guest who answered, for `guest` (their data becomes the recipient).
    guest_id   UUID NULL REFERENCES guests (id) ON DELETE SET NULL,
    -- The recipient typed by the guest, for `other`: what a complete invoice needs (name and full
    -- address), the tax ID when given. Its kind follows the tax ID (a company NIF or a VAT number).
    recipient_kind           recipient_kind NULL,
    recipient_name           TEXT           NULL CHECK (char_length(recipient_name) BETWEEN 1 AND 200),
    recipient_tax_id_type    tax_id_type    NULL,
    recipient_tax_id_number  TEXT           NULL CHECK (char_length(recipient_tax_id_number) BETWEEN 1 AND 30),
    recipient_tax_id_country CHAR(2)        NULL,
    recipient_address        TEXT           NULL CHECK (char_length(recipient_address) BETWEEN 1 AND 300),
    recipient_postal_code    TEXT           NULL CHECK (char_length(recipient_postal_code) BETWEEN 1 AND 20),
    recipient_city           TEXT           NULL CHECK (char_length(recipient_city) BETWEEN 1 AND 100),
    recipient_province       TEXT           NULL CHECK (char_length(recipient_province) <= 100),
    -- ISO 3166-1 alpha-2, like the rest of the invoicing.
    recipient_country        CHAR(2)        NULL,
    -- Where the guest wants the invoice sent.
    email      TEXT NULL CHECK (char_length(email) <= 200),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- `other` carries a recipient with name and full address; `guest` none at all.
    CONSTRAINT bir_recipient CHECK (
        CASE choice
            WHEN 'other' THEN recipient_kind IS NOT NULL
                AND recipient_name IS NOT NULL
                AND recipient_address IS NOT NULL
                AND recipient_postal_code IS NOT NULL
                AND recipient_city IS NOT NULL
                AND recipient_country IS NOT NULL
            ELSE num_nonnulls(recipient_kind, recipient_name, recipient_tax_id_type, recipient_tax_id_number,
                              recipient_tax_id_country, recipient_address, recipient_postal_code,
                              recipient_city, recipient_province, recipient_country) = 0
        END
    ),
    -- The tax ID's type, number and country go together.
    CONSTRAINT bir_recipient_tax_id CHECK (
        num_nonnulls(recipient_tax_id_type, recipient_tax_id_number, recipient_tax_id_country) IN (0, 3)
    )
);

-- Whether the check-in asks for the invoice details. Only when the property also has an issuer
-- (its own or the account's default), so it turns on by itself with the first issuer.
ALTER TABLE properties ADD COLUMN checkin_asks_invoice BOOLEAN NOT NULL DEFAULT true;

-- Every time an invoice is emailed. Delivery goes through the notifications outbox: its status is
-- the one of the notifications row of `notification_group_id`.
CREATE TABLE invoice_emails (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id            UUID        NOT NULL REFERENCES invoices (id) ON DELETE RESTRICT,
    email                 TEXT        NOT NULL CHECK (char_length(email) BETWEEN 3 AND 200),
    locale                VARCHAR(5)  NOT NULL,
    sent_by               UUID        NULL REFERENCES users (id) ON DELETE SET NULL,
    notification_group_id UUID        NOT NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_invoice_emails_invoice ON invoice_emails (invoice_id);
