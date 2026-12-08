-- Invoicing, phase 2a (specs/invoicing.md): issuers, gapless series and immutable invoices.
-- The invoice PDFs live in the private R2 bucket; invoices only keep their key and checksum.

-- Who issues the invoices: a natural person, a company or a community of property (CB).
CREATE TYPE issuer_type AS ENUM ('individual', 'company', 'community');

-- An ordinary invoice or a rectifying one (own series, references the original).
CREATE TYPE invoice_kind AS ENUM ('invoice', 'rectifying');

-- Complete (recipient's details) or simplified (up to 400 €, no recipient needed).
CREATE TYPE invoice_type AS ENUM ('complete', 'simplified');

CREATE TYPE rectification_reason AS ENUM ('booking_cancelled', 'amounts_changed', 'recipient_changed', 'other');

-- Where an invoice line comes from: the original invoice, a line a rectifying invoice cancels
-- (negative amounts), or a line it adds.
CREATE TYPE invoice_line_source AS ENUM ('original', 'cancelled', 'new');

CREATE TABLE issuers (
    id                           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id                   UUID         NOT NULL REFERENCES accounts (id),
    type                         issuer_type  NOT NULL,
    legal_name                   TEXT         NOT NULL CHECK (char_length(legal_name) BETWEEN 1 AND 200),
    -- Locked once the issuer has invoices (a new holder is a new issuer).
    tax_id                       TEXT         NOT NULL CHECK (char_length(tax_id) BETWEEN 1 AND 30),
    vat_number                   TEXT         NULL CHECK (char_length(vat_number) <= 30),
    address                      TEXT         NOT NULL CHECK (char_length(address) BETWEEN 1 AND 300),
    postal_code                  TEXT         NOT NULL CHECK (char_length(postal_code) BETWEEN 1 AND 20),
    city                         TEXT         NOT NULL CHECK (char_length(city) BETWEEN 1 AND 100),
    province                     TEXT         NULL CHECK (char_length(province) <= 100),
    -- Spanish addresses pick the province and municipality from the geo tables (as properties
    -- do); city and province keep their names, which the invoices print. NULL elsewhere.
    province_id                  UUID         NULL REFERENCES provinces (id),
    city_id                      UUID         NULL REFERENCES cities (id),
    country_id                   UUID         NOT NULL REFERENCES countries (id),
    tax_regime                   tax_regime   NOT NULL DEFAULT 'iva',
    email                        TEXT         NULL CHECK (char_length(email) <= 200),
    phone                        TEXT         NULL CHECK (char_length(phone) <= 50),
    footer_text                  TEXT         NULL CHECK (char_length(footer_text) <= 500),
    is_default                   BOOLEAN      NOT NULL DEFAULT false,
    archived_at                  TIMESTAMPTZ  NULL,
    created_at                   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at                   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    -- An archived issuer can't be the default.
    CONSTRAINT issuers_default_not_archived CHECK (NOT (is_default AND archived_at IS NOT NULL))
);
CREATE INDEX idx_issuers_account ON issuers (account_id);
-- At most one default issuer per account.
CREATE UNIQUE INDEX uq_issuers_default ON issuers (account_id) WHERE is_default;

-- Which issuer invoices a property (NULL: the account's default) and its tourist licence number.
ALTER TABLE properties ADD COLUMN issuer_id UUID NULL REFERENCES issuers (id);
ALTER TABLE properties ADD COLUMN tourist_license_number TEXT NULL CHECK (char_length(tourist_license_number) <= 50);

-- One counter per issuer, kind and year of issue. Numbers are taken with SELECT ... FOR UPDATE in
-- the transaction that inserts the invoice, so they never repeat nor leave gaps.
CREATE TABLE invoice_series (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    issuer_id   UUID         NOT NULL REFERENCES issuers (id),
    kind        invoice_kind NOT NULL,
    year        INT          NOT NULL CHECK (year BETWEEN 2000 AND 9999),
    prefix      TEXT         NOT NULL,
    next_number INT          NOT NULL DEFAULT 1 CHECK (next_number >= 1),
    CONSTRAINT uq_invoice_series UNIQUE (issuer_id, kind, year)
);

-- An issued invoice. Never updated nor deleted (trigger below), except hash and aeat_status.
CREATE TABLE invoices (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    issuer_id            UUID                 NOT NULL REFERENCES issuers (id),
    booking_id           UUID                 NOT NULL REFERENCES bookings (id) ON DELETE RESTRICT,
    property_id          UUID                 NOT NULL REFERENCES properties (id) ON DELETE RESTRICT,
    series_id            UUID                 NOT NULL REFERENCES invoice_series (id),
    number               INT                  NOT NULL CHECK (number >= 1),
    full_number          TEXT                 NOT NULL,
    kind                 invoice_kind         NOT NULL,
    type                 invoice_type         NOT NULL,
    rectifies_invoice_id UUID                 NULL REFERENCES invoices (id),
    rectification_reason rectification_reason NULL,
    rectification_note   TEXT                 NULL CHECK (char_length(rectification_note) <= 500),
    issue_date           DATE                 NOT NULL,
    operation_date       DATE                 NOT NULL,
    issued_at            TIMESTAMPTZ          NOT NULL,
    issued_by            UUID                 NOT NULL REFERENCES users (id),
    currency             CHAR(3)              NOT NULL,
    base_cents           BIGINT               NOT NULL,
    tax_cents            BIGINT               NOT NULL,
    total_cents          BIGINT               NOT NULL,
    -- Copies taken when issuing: later edits of the issuer, guest or booking never reach them.
    issuer_snapshot      JSONB                NOT NULL,
    recipient_snapshot   JSONB                NULL,
    booking_snapshot     JSONB                NOT NULL,
    notes                TEXT                 NULL CHECK (char_length(notes) <= 500),
    -- Legal reference printed for exempt lines whose reason is 'other'.
    exemption_note       TEXT                 NULL CHECK (char_length(exemption_note) <= 200),
    pdf_key              TEXT                 NOT NULL,
    pdf_sha256           CHAR(64)             NOT NULL,
    pdf_size_bytes       INT                  NOT NULL CHECK (pdf_size_bytes > 0),
    -- VERI*FACTU (later phase). The previous invoice of the issuer is set when issuing (the
    -- issuer row is locked meanwhile); the record hash and submission status are filled later.
    previous_invoice_id  UUID                 NULL REFERENCES invoices (id),
    hash                 TEXT                 NULL,
    aeat_status          TEXT                 NULL,
    created_at           TIMESTAMPTZ          NOT NULL DEFAULT now(),
    CONSTRAINT uq_invoices_series_number UNIQUE (series_id, number),
    CONSTRAINT uq_invoices_issuer_full_number UNIQUE (issuer_id, full_number),
    CONSTRAINT invoices_rectifying_fields CHECK (
        (kind = 'rectifying') = (rectifies_invoice_id IS NOT NULL)
            AND (kind = 'rectifying') = (rectification_reason IS NOT NULL)
    ),
    CONSTRAINT invoices_sum CHECK (base_cents + tax_cents = total_cents)
);
-- One original invoice per booking; corrections are rectifying invoices.
CREATE UNIQUE INDEX uq_invoices_booking_original ON invoices (booking_id) WHERE kind = 'invoice';
CREATE INDEX idx_invoices_booking ON invoices (booking_id);
CREATE INDEX idx_invoices_issuer_issue_date ON invoices (issuer_id, issue_date);
CREATE INDEX idx_invoices_rectifies ON invoices (rectifies_invoice_id);

-- How each charge line was entered: quantity × a unit price, with VAT included (channel prices) or
-- VAT on top (direct bookings). What was entered is kept as is; base, tax and amount derive from it:
-- VAT included → amount = quantity × unit price, split into base and tax;
-- VAT on top   → base = quantity × unit price, tax = base × rate, amount = base + tax.
-- Existing lines were entered as a total with VAT included: one unit of that total.
ALTER TABLE booking_charge_lines
    ADD COLUMN quantity           INT     NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 9999),
    ADD COLUMN unit_price_cents   BIGINT  NULL CHECK (unit_price_cents >= 0),
    ADD COLUMN price_includes_tax BOOLEAN NOT NULL DEFAULT true;
UPDATE booking_charge_lines SET unit_price_cents = amount_cents;
ALTER TABLE booking_charge_lines
    ALTER COLUMN unit_price_cents SET NOT NULL,
    ALTER COLUMN quantity DROP DEFAULT,
    ALTER COLUMN price_includes_tax DROP DEFAULT,
    ADD CONSTRAINT bcl_unit_price CHECK (
        (CASE WHEN price_includes_tax THEN amount_cents ELSE base_cents END) = unit_price_cents * quantity
    );

-- Copy of the charge lines (or, on a rectifying invoice, the lines it cancels and adds).
CREATE TABLE invoice_lines (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id       UUID                 NOT NULL REFERENCES invoices (id),
    position         INT                  NOT NULL CHECK (position >= 1),
    source           invoice_line_source  NOT NULL,
    type             booking_line_type    NOT NULL,
    description      TEXT                 NULL,
    -- Negative on the lines a rectifying invoice cancels, like unit_price_cents, base and tax.
    amount_cents     BIGINT               NOT NULL,
    -- As entered on the charge line (see booking_charge_lines above).
    quantity           INT                NOT NULL CHECK (quantity BETWEEN 1 AND 9999),
    unit_price_cents   BIGINT             NOT NULL,
    price_includes_tax BOOLEAN            NOT NULL,
    treatment        tax_treatment        NOT NULL,
    exemption_reason tax_exemption_reason NULL,
    tax_category     tax_category         NOT NULL,
    tax_regime       tax_regime           NULL,
    tax_rate         NUMERIC(5, 2)        NOT NULL,
    base_cents       BIGINT               NOT NULL,
    tax_cents        BIGINT               NOT NULL,
    CONSTRAINT uq_invoice_lines_position UNIQUE (invoice_id, position),
    CONSTRAINT invoice_lines_sum CHECK (base_cents + tax_cents = amount_cents),
    CONSTRAINT invoice_lines_unit_price CHECK (
        (CASE WHEN price_includes_tax THEN amount_cents ELSE base_cents END) = unit_price_cents * quantity
    )
);

-- Issued invoices are immutable: no DELETE, and an UPDATE may only fill hash and aeat_status.
CREATE FUNCTION invoices_immutable() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Issued invoices can''t be deleted' USING ERRCODE = 'restrict_violation';
    END IF;
    IF (to_jsonb(NEW) - 'hash' - 'aeat_status') IS DISTINCT FROM (to_jsonb(OLD) - 'hash' - 'aeat_status') THEN
        RAISE EXCEPTION 'Issued invoices can''t be changed' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER trg_invoices_immutable
    BEFORE UPDATE OR DELETE ON invoices
    FOR EACH ROW EXECUTE FUNCTION invoices_immutable();

CREATE FUNCTION invoice_lines_immutable() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    RAISE EXCEPTION 'Invoice lines can''t be changed or deleted' USING ERRCODE = 'restrict_violation';
END;
$$;
CREATE TRIGGER trg_invoice_lines_immutable
    BEFORE UPDATE OR DELETE ON invoice_lines
    FOR EACH ROW EXECUTE FUNCTION invoice_lines_immutable();
