-- ============================================================
-- PHASE 2: EMPLOYEE SELF-SERVICE MIGRATION
-- ============================================================

-- 1. CTO BALANCES
CREATE TABLE IF NOT EXISTS cto_balances (
  id            SERIAL PRIMARY KEY,
  emp_id        VARCHAR(20) UNIQUE NOT NULL REFERENCES employees(emp_id) ON DELETE CASCADE,
  balance_hours NUMERIC(6, 2) NOT NULL DEFAULT 0,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cto_balances_emp ON cto_balances(emp_id);

-- 2. CTO REQUESTS
CREATE TABLE IF NOT EXISTS cto_requests (
  id                 SERIAL PRIMARY KEY,
  cto_id             VARCHAR(20) UNIQUE NOT NULL,
  emp_id             VARCHAR(20) NOT NULL REFERENCES employees(emp_id) ON DELETE CASCADE,
  overtime_reference VARCHAR(50),
  hours_earned       NUMERIC(5, 2),
  hours_to_use       NUMERIC(5, 2),
  request_type       VARCHAR(10) NOT NULL CHECK (request_type IN ('Earn', 'Use')),
  request_date       DATE NOT NULL,
  reason             TEXT,
  status             VARCHAR(20) NOT NULL DEFAULT 'Pending'
                     CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  approved_by        VARCHAR(20) REFERENCES employees(emp_id),
  approved_date      DATE,
  remarks            TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cto_requests_emp    ON cto_requests(emp_id);
CREATE INDEX IF NOT EXISTS idx_cto_requests_status ON cto_requests(status);

-- 3. PASS SLIPS
CREATE TABLE IF NOT EXISTS pass_slips (
  id             SERIAL PRIMARY KEY,
  pass_slip_id   VARCHAR(20) UNIQUE NOT NULL,
  emp_id         VARCHAR(20) NOT NULL REFERENCES employees(emp_id) ON DELETE CASCADE,
  date           DATE NOT NULL,
  time_out       TIME NOT NULL,
  time_in        TIME,
  destination    VARCHAR(200),
  purpose        TEXT NOT NULL,
  status         VARCHAR(20) NOT NULL DEFAULT 'Pending'
                 CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  approved_by    VARCHAR(20) REFERENCES employees(emp_id),
  approved_date  DATE,
  remarks        TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_pass_slips_emp  ON pass_slips(emp_id);
CREATE INDEX IF NOT EXISTS idx_pass_slips_date ON pass_slips(date);

-- 4. OVERTIME REQUESTS
CREATE TABLE IF NOT EXISTS overtime_requests (
  id                SERIAL PRIMARY KEY,
  overtime_id       VARCHAR(20) UNIQUE NOT NULL,
  emp_id            VARCHAR(20) NOT NULL REFERENCES employees(emp_id) ON DELETE CASCADE,
  request_date      DATE NOT NULL,
  overtime_date     DATE NOT NULL,
  planned_hours     NUMERIC(4, 2) NOT NULL,
  actual_hours      NUMERIC(4, 2),
  reason            TEXT NOT NULL,
  work_description  TEXT,
  status            VARCHAR(20) NOT NULL DEFAULT 'Pending'
                    CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  approved_by       VARCHAR(20) REFERENCES employees(emp_id),
  approved_date     DATE,
  compensation_type VARCHAR(10) NOT NULL DEFAULT 'Pay'
                    CHECK (compensation_type IN ('Pay', 'CTO')),
  is_paid           BOOLEAN NOT NULL DEFAULT FALSE,
  converted_to_cto  BOOLEAN NOT NULL DEFAULT FALSE,
  remarks           TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_overtime_emp    ON overtime_requests(emp_id);
CREATE INDEX IF NOT EXISTS idx_overtime_date   ON overtime_requests(overtime_date);
CREATE INDEX IF NOT EXISTS idx_overtime_status ON overtime_requests(status);

-- 5. SHIFT CHANGE REQUESTS
CREATE TABLE IF NOT EXISTS shift_change_requests (
  id                  SERIAL PRIMARY KEY,
  request_id          VARCHAR(20) UNIQUE NOT NULL,
  emp_id              VARCHAR(20) NOT NULL REFERENCES employees(emp_id) ON DELETE CASCADE,
  current_shift_id    INTEGER NOT NULL REFERENCES shift_templates(id),
  requested_shift_id  INTEGER NOT NULL REFERENCES shift_templates(id),
  change_type         VARCHAR(20) NOT NULL DEFAULT 'Temporary'
                      CHECK (change_type IN ('Temporary', 'Permanent')),
  effective_date      DATE NOT NULL,
  end_date            DATE,
  reason              TEXT NOT NULL,
  status              VARCHAR(20) NOT NULL DEFAULT 'Pending'
                      CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  approved_by         VARCHAR(20) REFERENCES employees(emp_id),
  approved_date       DATE,
  remarks             TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_shift_change_dates CHECK (end_date IS NULL OR end_date >= effective_date)
);
CREATE INDEX IF NOT EXISTS idx_shift_change_emp    ON shift_change_requests(emp_id);
CREATE INDEX IF NOT EXISTS idx_shift_change_status ON shift_change_requests(status);

-- 6. DTR CORRECTIONS
CREATE TABLE IF NOT EXISTS dtr_corrections (
  id                   SERIAL PRIMARY KEY,
  correction_id        VARCHAR(20) UNIQUE NOT NULL,
  emp_id               VARCHAR(20) NOT NULL REFERENCES employees(emp_id) ON DELETE CASCADE,
  attendance_id        INTEGER NOT NULL REFERENCES attendance(id),
  correction_date      DATE NOT NULL,
  field_to_correct     VARCHAR(50) NOT NULL,
  current_value        VARCHAR(100),
  corrected_value      VARCHAR(100) NOT NULL,
  reason               TEXT NOT NULL,
  supporting_document  VARCHAR(500),
  status               VARCHAR(20) NOT NULL DEFAULT 'Pending'
                       CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  approved_by          VARCHAR(20) REFERENCES employees(emp_id),
  approved_date        DATE,
  remarks              TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_dtr_correction_emp    ON dtr_corrections(emp_id);
CREATE INDEX IF NOT EXISTS idx_dtr_correction_status ON dtr_corrections(status);
