-- Records retention (RA 9470 / NAP, AGENTS.md): administrative cases, licence
-- records, SALN records and announcements are archived, never hard-deleted.
-- Their DELETE endpoints now set archived_at/archived_by; reads exclude
-- archived rows. Idempotent. (Audit 2026-12-19, new finding S-10.)
ALTER TABLE administrative_cases ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
                                 ADD COLUMN IF NOT EXISTS archived_by VARCHAR(50);
ALTER TABLE employee_licenses    ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
                                 ADD COLUMN IF NOT EXISTS archived_by VARCHAR(50);
ALTER TABLE saln_records         ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
                                 ADD COLUMN IF NOT EXISTS archived_by VARCHAR(50);
ALTER TABLE announcements        ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
                                 ADD COLUMN IF NOT EXISTS archived_by VARCHAR(50),
                                 -- removed attachments: entry + archived_at/by; the file is kept
                                 ADD COLUMN IF NOT EXISTS archived_attachments JSONB NOT NULL DEFAULT '[]'::jsonb;

-- An archived licence must not block a new licence for the same PDS
-- eligibility, so the uniqueness applies to active rows only.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE indexname = 'uq_employee_licenses_pds_eligibility'
      AND indexdef NOT LIKE '%archived_at IS NULL%'
  ) THEN
    DROP INDEX uq_employee_licenses_pds_eligibility;
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS uq_employee_licenses_pds_eligibility
  ON employee_licenses (emp_id, pds_eligibility_id)
  WHERE pds_eligibility_id IS NOT NULL AND archived_at IS NULL;
