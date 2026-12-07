-- Dated tax rates and the charges of each booking (header + lines).
-- Rates are seeded in db/seed/V6__tax_rates_seed.sql (they reference the countries seed).

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Tax rate per country (or fiscal region), regime and category, valid between two dates.
-- Rows are never edited or deleted: a change closes the old row (valid_to) and opens a new one.
CREATE TABLE tax_rates (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    country_id      UUID          NOT NULL REFERENCES countries (id),
    region_code     TEXT          NULL,
    regime          tax_regime    NOT NULL,
    category        tax_category  NOT NULL,
    rate            NUMERIC(5, 2) NOT NULL CHECK (rate >= 0 AND rate <= 100),
    valid_from      DATE          NOT NULL,
    valid_to        DATE          NULL CHECK (valid_to IS NULL OR valid_to >= valid_from),
    legal_reference TEXT          NULL,
    created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
    -- Never two rates in force at once for the same place and category, whatever the regime: a
    -- place has a single indirect tax (IVA, IGIC or IPSI) and the rate lookup can't choose.
    CONSTRAINT tax_rates_no_overlap EXCLUDE USING gist (
        country_id WITH =,
        (coalesce(region_code, '')) WITH =,
        category WITH =,
        daterange(valid_from, valid_to, '[]') WITH &&
    )
);

-- Fiscal region of a province: Canary Islands, Ceuta and Melilla are outside the VAT territory.
ALTER TABLE provinces ADD COLUMN tax_region_code TEXT NULL;
UPDATE provinces SET tax_region_code = 'ES-CN' WHERE ine_code_pro IN ('35', '38');
UPDATE provinces SET tax_region_code = 'ES-CE' WHERE ine_code_pro = '51';
UPDATE provinces SET tax_region_code = 'ES-ML' WHERE ine_code_pro = '52';

-- Set by the owner: hotel services (cleaning during the stay, linen change, reception) make long
-- stays taxable. Kasify never infers it, it only warns.
ALTER TABLE properties ADD COLUMN provides_hotel_services BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE properties ADD COLUMN currency CHAR(3) NOT NULL DEFAULT 'EUR';

-- Charges header: at most one per booking. Totals are the sum of the lines, written by the
-- service in the same transaction. Kept out of `bookings` so saving charges never bumps
-- bookings.updated_at (the SES retry watermark).
CREATE TABLE booking_charges (
    booking_id                UUID PRIMARY KEY REFERENCES bookings (id) ON DELETE CASCADE,
    currency                  CHAR(3)     NOT NULL,
    total_cents               BIGINT      NOT NULL CHECK (total_cents >= 0),
    base_cents                BIGINT      NOT NULL,
    tax_cents                 BIGINT      NOT NULL,
    tax_point_date            DATE        NOT NULL,
    -- True when the owner chose tax_point_date; otherwise it follows the check-in date.
    tax_point_date_overridden BOOLEAN     NOT NULL DEFAULT false,
    platform_commission_cents BIGINT      NULL CHECK (platform_commission_cents >= 0),
    -- Set in phase 2 when an invoice is issued; a locked header is never recalculated.
    locked_at                 TIMESTAMPTZ NULL,
    updated_by                UUID        NOT NULL REFERENCES users (id),
    created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT booking_charges_sum CHECK (base_cents + tax_cents = total_cents)
);
CREATE INDEX idx_booking_charges_tax_point_date ON booking_charges (tax_point_date);

-- Charge lines: each one with its own treatment, category and a snapshot of the rate applied.
CREATE TABLE booking_charge_lines (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id       UUID                 NOT NULL REFERENCES booking_charges (booking_id) ON DELETE CASCADE,
    position         INT                  NOT NULL CHECK (position >= 1),
    type             booking_line_type    NOT NULL,
    description      TEXT                 NULL CHECK (char_length(description) <= 200),
    amount_cents     BIGINT               NOT NULL CHECK (amount_cents >= 0),
    treatment        tax_treatment        NOT NULL,
    exemption_reason tax_exemption_reason NULL,
    tax_category     tax_category         NOT NULL,
    -- True when the owner chose the treatment by hand; recalculation keeps it.
    overridden       BOOLEAN              NOT NULL DEFAULT false,
    -- The tax_rates row used (audit only); NULL when exempt.
    tax_rate_id      UUID                 NULL REFERENCES tax_rates (id),
    tax_regime       tax_regime           NULL,
    tax_rate         NUMERIC(5, 2)        NOT NULL,
    base_cents       BIGINT               NOT NULL,
    tax_cents        BIGINT               NOT NULL,
    CONSTRAINT bcl_sum CHECK (base_cents + tax_cents = amount_cents),
    CONSTRAINT bcl_exempt CHECK ((treatment = 'exempt') = (exemption_reason IS NOT NULL)),
    CONSTRAINT bcl_zero_tax CHECK (treatment = 'taxable' OR (tax_cents = 0 AND tax_rate = 0)),
    CONSTRAINT bcl_extra_description CHECK (type <> 'extra' OR description IS NOT NULL),
    -- The stay and the tourist tax always belong to accommodation_and_services.
    CONSTRAINT bcl_fixed_category CHECK (type NOT IN ('stay', 'tourist_tax') OR tax_category = 'accommodation_and_services'),
    UNIQUE (booking_id, position)
);
-- At most one stay line and one tourist tax line per booking (cleanings and extras repeat).
CREATE UNIQUE INDEX idx_bcl_one_per_type ON booking_charge_lines (booking_id, type)
    WHERE type IN ('stay', 'tourist_tax');
