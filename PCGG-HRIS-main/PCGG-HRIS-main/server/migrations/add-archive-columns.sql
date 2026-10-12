-- Archive columns for records retention (AGENTS.md §5).
--
-- PCGG records are archived (archived_at set), never hard-deleted, until the
-- National Archives of the Philippines authorises disposal via NAP Form No. 3.
-- Services set archived_at/archived_by instead of DELETE; reads exclude
-- archived rows with `AND archived_at IS NULL`.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS.

ALTER TABLE attendance           ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
                                 ADD COLUMN IF NOT EXISTS archived_by VARCHAR(20);
ALTER TABLE dtr_corrections      ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
                                 ADD COLUMN IF NOT EXISTS archived_by VARCHAR(20);
ALTER TABLE holidays             ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
                                 ADD COLUMN IF NOT EXISTS archived_by VARCHAR(20);
ALTER TABLE work_suspensions     ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
                                 ADD COLUMN IF NOT EXISTS archived_by VARCHAR(20);
ALTER TABLE employee_shifts      ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
                                 ADD COLUMN IF NOT EXISTS archived_by VARCHAR(20);
ALTER TABLE shift_change_requests ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
                                 ADD COLUMN IF NOT EXISTS archived_by VARCHAR(20);
ALTER TABLE shift_templates      ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
                                 ADD COLUMN IF NOT EXISTS archived_by VARCHAR(20);
ALTER TABLE payroll_records      ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
                                 ADD COLUMN IF NOT EXISTS archived_by VARCHAR(20);
ALTER TABLE payroll_adjustments  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
                                 ADD COLUMN IF NOT EXISTS archived_by VARCHAR(20);
ALTER TABLE departments          ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
                                 ADD COLUMN IF NOT EXISTS archived_by VARCHAR(20);
ALTER TABLE divisions            ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
                                 ADD COLUMN IF NOT EXISTS archived_by VARCHAR(20);
ALTER TABLE plantilla_positions  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
                                 ADD COLUMN IF NOT EXISTS archived_by VARCHAR(20);

-- Filtered indexes keep "live rows only" lookups cheap.
CREATE INDEX IF NOT EXISTS idx_attendance_active   ON attendance (emp_id, date) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_payroll_records_active ON payroll_records (payroll_id) WHERE archived_at IS NULL;
