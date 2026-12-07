-- Databases that existed before Flyway were baselined at V2, so V1 never ran on
-- them. Their marketing_suppressions table predates suppressed_at (and maybe
-- the audit columns), and every query that reads it failed with
-- "column marketing_suppressions.suppressed_at does not exist". Bring those
-- tables up to the V1 shape; on databases built from V1 this changes nothing.

ALTER TABLE marketing_suppressions
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE marketing_suppressions
    ADD COLUMN IF NOT EXISTS guest_id UUID NULL REFERENCES guests (id) ON DELETE SET NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'marketing_suppressions'
          AND column_name = 'suppressed_at'
    ) THEN
        ALTER TABLE marketing_suppressions
            ADD COLUMN suppressed_at TIMESTAMPTZ NOT NULL DEFAULT now();
        -- An existing opt-out took effect when it was recorded.
        UPDATE marketing_suppressions SET suppressed_at = created_at;
    END IF;
END
$$;
