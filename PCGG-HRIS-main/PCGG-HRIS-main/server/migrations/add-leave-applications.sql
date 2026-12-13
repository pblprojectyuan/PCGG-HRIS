-- ============================================================
-- LEAVE APPLICATIONS (CS Form No. 6, Revised 2020)
-- ============================================================
-- HRIS is the leave system of record again: employees file the CS Form 6
-- application here, HR certifies credits and approves/disapproves, approved
-- VL/SL days are deducted from leave_balances, and approved leave feeds the
-- attendance clock-in block and payroll LWOP. The pre-existing leave_requests
-- table (and its legacy rows) is extended rather than replaced.

CREATE TABLE IF NOT EXISTS leave_requests (
  id                 SERIAL PRIMARY KEY,
  leave_id           VARCHAR(20) UNIQUE NOT NULL,
  emp_id             VARCHAR(20) REFERENCES employees(emp_id) ON DELETE CASCADE,
  office_department  VARCHAR(100),
  position_at_filing VARCHAR(150),
  salary_at_filing   NUMERIC(12, 2),
  leave_type         VARCHAR(50) NOT NULL,
  leave_details      JSONB,
  start_date         DATE,
  end_date           DATE,
  days               NUMERIC(4, 1),
  reason             TEXT,
  commutation        VARCHAR(30),
  status             VARCHAR(20) DEFAULT 'Pending',
  date_filed         DATE,
  approved_by        VARCHAR(20),
  approved_date      DATE,
  hr_action          JSONB,
  created_at         TIMESTAMPTZ DEFAULT NOW()
);

-- Monetization and terminal leave have no inclusive dates.
ALTER TABLE leave_requests ALTER COLUMN start_date DROP NOT NULL;
ALTER TABLE leave_requests ALTER COLUMN end_date DROP NOT NULL;
-- Maternity (105), study/rehabilitation (up to 6 months) need more than NUMERIC(4,1).
DO $$
BEGIN
  IF (SELECT numeric_precision FROM information_schema.columns
      WHERE table_name = 'leave_requests' AND column_name = 'days') < 6 THEN
    ALTER TABLE leave_requests ALTER COLUMN days TYPE NUMERIC(6, 1);
  END IF;
END;
$$;

ALTER TABLE leave_requests
  ADD COLUMN IF NOT EXISTS leave_code       VARCHAR(20),
  ADD COLUMN IF NOT EXISTS working_dates    JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS attachments      JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS filing_flags     JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS required_documents JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS filed_by         VARCHAR(20) REFERENCES employees(emp_id),
  ADD COLUMN IF NOT EXISTS filed_by_role    VARCHAR(40),
  ADD COLUMN IF NOT EXISTS review_remarks   TEXT,
  ADD COLUMN IF NOT EXISTS cancelled_at     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_by     VARCHAR(20),
  ADD COLUMN IF NOT EXISTS cancel_reason    TEXT,
  ADD COLUMN IF NOT EXISTS updated_at       TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS archived_at      TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS archived_by      VARCHAR(20);

CREATE INDEX IF NOT EXISTS idx_leave_requests_emp_status ON leave_requests(emp_id, status);
CREATE INDEX IF NOT EXISTS idx_leave_requests_dates ON leave_requests(start_date, end_date);

-- Append-only movement history for VL/SL credits changed by leave decisions.
-- Balances stay in leave_balances; this explains every change HRIS makes.
CREATE TABLE IF NOT EXISTS leave_credit_ledger (
  id               SERIAL PRIMARY KEY,
  emp_id           VARCHAR(20) NOT NULL REFERENCES employees(emp_id),
  leave_request_id INTEGER REFERENCES leave_requests(id),
  credit_type      VARCHAR(2) NOT NULL CHECK (credit_type IN ('VL', 'SL')),
  change_days      NUMERIC(8, 3) NOT NULL,
  balance_before   NUMERIC(8, 3) NOT NULL,
  balance_after    NUMERIC(8, 3) NOT NULL,
  reason           VARCHAR(40) NOT NULL,
  performed_by     VARCHAR(20),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_leave_credit_ledger_emp ON leave_credit_ledger(emp_id, created_at);
