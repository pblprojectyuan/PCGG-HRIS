-- ============================================================
-- HRDD LEAVE/CTO SYNC
-- ============================================================
-- HRIS no longer files or approves leave/CTO — that now happens in a
-- separate system owned by HR Development Division (HRDD). This table is a
-- read-only mirror of HRDD's approved leave records, pushed here via the
-- /api/integrations/hrdd webhook endpoints, so that:
--   - Payroll can still calculate LWOP (leave without pay) deductions
--   - HR can see leave history without leaving HRIS
-- leave_balances and cto_balances already exist and are reused as-is for
-- balance sync; this migration only adds the leave-record mirror table.

CREATE TABLE IF NOT EXISTS external_leave_records (
  id                SERIAL PRIMARY KEY,
  -- HRDD's own record ID. Used as the upsert key so repeated/duplicate
  -- webhook deliveries update the same row instead of creating duplicates.
  external_id       VARCHAR(50) UNIQUE NOT NULL,
  emp_id            VARCHAR(20) NOT NULL REFERENCES employees(emp_id) ON DELETE CASCADE,
  leave_type        VARCHAR(50) NOT NULL DEFAULT 'Leave',
  start_date        DATE NOT NULL,
  end_date          DATE NOT NULL,
  days_with_pay     NUMERIC(4, 1) NOT NULL DEFAULT 0,
  days_without_pay  NUMERIC(4, 1) NOT NULL DEFAULT 0,
  status            VARCHAR(20) NOT NULL DEFAULT 'Approved'
                    CHECK (status IN ('Approved', 'Rejected', 'Cancelled')),
  source            VARCHAR(20) NOT NULL DEFAULT 'HRDD',
  synced_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_external_leave_dates CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_external_leave_emp    ON external_leave_records(emp_id);
CREATE INDEX IF NOT EXISTS idx_external_leave_dates  ON external_leave_records(start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_external_leave_status ON external_leave_records(status);
