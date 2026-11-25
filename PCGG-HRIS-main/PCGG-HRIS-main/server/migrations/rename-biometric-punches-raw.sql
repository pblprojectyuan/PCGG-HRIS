-- biometric_punches -> biometric_punches_raw (AGENTS.md §7.1, migration table).
--
-- Idempotent: renames in place (never drops — punches are public records,
-- §5), adds reconciliation columns, and extends the dedupe key with
-- check_type so the same instant from the same device+workno with different
-- punch types does not collapse.
--
-- emp_id keeps ON DELETE SET NULL only as a dead safety net: employees are
-- archived, never hard-deleted (§5), so the FK action never fires.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables
              WHERE table_schema = 'public' AND table_name = 'biometric_punches')
     AND NOT EXISTS (SELECT 1 FROM information_schema.tables
              WHERE table_schema = 'public' AND table_name = 'biometric_punches_raw') THEN
    ALTER TABLE biometric_punches RENAME TO biometric_punches_raw;
  END IF;
END $$;

ALTER TABLE biometric_punches_raw
  ADD COLUMN IF NOT EXISTS vendor_record_id VARCHAR(80);
ALTER TABLE biometric_punches_raw
  ADD COLUMN IF NOT EXISTS error_code VARCHAR(40);
ALTER TABLE biometric_punches_raw
  ADD COLUMN IF NOT EXISTS matched_at TIMESTAMPTZ;

-- check_type participates in the dedupe key; NULL would defeat dedupe, so
-- backfill to '' and require it.
UPDATE biometric_punches_raw SET check_type = '' WHERE check_type IS NULL;
ALTER TABLE biometric_punches_raw ALTER COLUMN check_type SET DEFAULT '';
ALTER TABLE biometric_punches_raw ALTER COLUMN check_type SET NOT NULL;

DROP INDEX IF EXISTS uq_biometric_punches_dedupe;
CREATE UNIQUE INDEX IF NOT EXISTS uq_biometric_punches_raw_dedupe
  ON biometric_punches_raw (device_sn, workno, check_time_utc, check_type);

-- Indexes survive a table rename; create the new-named set idempotently in
-- case the table was created fresh under the new name.
CREATE INDEX IF NOT EXISTS idx_biometric_punches_raw_emp_date
  ON biometric_punches_raw (emp_id, punch_date);
CREATE INDEX IF NOT EXISTS idx_biometric_punches_raw_unmapped
  ON biometric_punches_raw (workno) WHERE emp_id IS NULL;
