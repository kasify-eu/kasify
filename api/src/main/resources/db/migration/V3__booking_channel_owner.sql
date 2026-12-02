-- Owner stays: the owner staying in their own home. Never reported to SES Hospedajes,
-- but cleanings and access codes work as for any other booking.
ALTER TYPE booking_channel ADD VALUE IF NOT EXISTS 'owner';

-- Owner stays have no cost: 'none' marks a stay nothing was paid for (SES: OTRO).
ALTER TYPE payment_type ADD VALUE IF NOT EXISTS 'none';
