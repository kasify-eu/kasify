-- Spanish VAT rates (peninsula and Balearic Islands). Canary Islands (IGIC), Ceuta and Melilla
-- (IPSI) have no rows yet: a property there gets booking_charges.no_tax_rate until an advisor
-- confirms how RDL 29/2026 applies to them. Before 2026-12-01 tourist rentals had no VAT, so the
-- accommodation row starts that day and earlier stays come out exempt (before_reform).
INSERT INTO tax_rates (country_id, region_code, regime, category, rate, valid_from, legal_reference)
SELECT id, NULL::text, 'iva'::tax_regime, 'accommodation_and_services'::tax_category, 10.00, DATE '2026-12-01', 'RDL 29/2026' FROM countries WHERE alpha_2 = 'ES'
UNION ALL
SELECT id, NULL::text, 'iva'::tax_regime, 'standard'::tax_category, 21.00, DATE '2012-09-01', 'Ley 37/1992 art. 90' FROM countries WHERE alpha_2 = 'ES'
UNION ALL
SELECT id, NULL::text, 'iva'::tax_regime, 'food_and_beverage'::tax_category, 10.00, DATE '2012-09-01', 'Ley 37/1992 art. 91.Uno.2.2º' FROM countries WHERE alpha_2 = 'ES'
UNION ALL
SELECT id, NULL::text, 'iva'::tax_regime, 'passenger_transport'::tax_category, 10.00, DATE '2012-09-01', 'Ley 37/1992 art. 91.Uno.2.1º' FROM countries WHERE alpha_2 = 'ES';
