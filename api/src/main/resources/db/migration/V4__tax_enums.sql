-- Enums for booking charges and VAT (phase 1 of invoicing), used by V5.

-- Tax system a rate belongs to: Spanish VAT, Canary Islands IGIC, Ceuta/Melilla IPSI, or a
-- generic VAT for other countries.
CREATE TYPE tax_regime AS ENUM ('iva', 'igic', 'ipsi', 'vat');

-- What is sold, for tax purposes. The percentage comes from tax_rates, per country and date.
CREATE TYPE tax_category AS ENUM ('accommodation_and_services', 'food_and_beverage', 'passenger_transport', 'standard');

CREATE TYPE tax_treatment AS ENUM ('taxable', 'exempt');

CREATE TYPE tax_exemption_reason AS ENUM ('long_stay', 'before_reform', 'habitual_residence', 'other');

-- What a charge line is within the booking: the nights (final cleaning included), a cleaning
-- during the stay charged separately, the tourist tax, or any other extra.
CREATE TYPE booking_line_type AS ENUM ('stay', 'stay_cleaning', 'tourist_tax', 'extra');
