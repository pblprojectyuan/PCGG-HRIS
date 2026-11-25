-- ============================================================
-- PHASE 1: CRITICAL FEATURES MIGRATION
-- ============================================================

-- 1. EMPLOYEE LICENSES
CREATE TABLE IF NOT EXISTS employee_licenses (
  id               SERIAL PRIMARY KEY,
  emp_id           VARCHAR(20) NOT NULL REFERENCES employees(emp_id) ON DELETE CASCADE,
  license_type     VARCHAR(100) NOT NULL,
  license_number   VARCHAR(100),
  issuing_authority VARCHAR(200),
  issue_date       DATE,
  expiration_date  DATE,
  status           VARCHAR(20) NOT NULL DEFAULT 'Active'
                   CHECK (status IN ('Active', 'Expired', 'Suspended', 'Revoked')),
  document_path    VARCHAR(500),
  notes            TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_licenses_emp        ON employee_licenses(emp_id);
CREATE INDEX IF NOT EXISTS idx_licenses_expiration ON employee_licenses(expiration_date);
CREATE INDEX IF NOT EXISTS idx_licenses_status     ON employee_licenses(status);

-- 2. ADMINISTRATIVE CASES
CREATE TABLE IF NOT EXISTS administrative_cases (
  id              SERIAL PRIMARY KEY,
  case_number     VARCHAR(50) NOT NULL UNIQUE,
  emp_id          VARCHAR(20) NOT NULL REFERENCES employees(emp_id) ON DELETE CASCADE,
  case_type       VARCHAR(100) NOT NULL,
  severity        VARCHAR(20) NOT NULL DEFAULT 'Minor'
                  CHECK (severity IN ('Minor', 'Moderate', 'Serious', 'Grave')),
  filed_date      DATE NOT NULL,
  filed_by        VARCHAR(20) REFERENCES employees(emp_id),
  description     TEXT,
  status          VARCHAR(30) NOT NULL DEFAULT 'Under Investigation'
                  CHECK (status IN ('Under Investigation', 'Hearing Scheduled', 'Hearing Completed', 'Resolved', 'Closed', 'Dismissed')),
  resolution      TEXT,
  resolution_date DATE,
  resolved_by     VARCHAR(20) REFERENCES employees(emp_id),
  penalty         TEXT,
  documents       JSONB DEFAULT '[]'::jsonb,
  is_confidential BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cases_emp       ON administrative_cases(emp_id);
CREATE INDEX IF NOT EXISTS idx_cases_status    ON administrative_cases(status);
CREATE INDEX IF NOT EXISTS idx_cases_filed     ON administrative_cases(filed_date);
CREATE INDEX IF NOT EXISTS idx_cases_severity  ON administrative_cases(severity);

-- 3. SALN RECORDS
CREATE TABLE IF NOT EXISTS saln_records (
  id                       SERIAL PRIMARY KEY,
  emp_id                   VARCHAR(20) NOT NULL REFERENCES employees(emp_id) ON DELETE CASCADE,
  year                     INTEGER NOT NULL CHECK (year >= 1990 AND year <= 2100),
  submission_date          DATE,
  assets                   JSONB DEFAULT '{}'::jsonb,
  liabilities              JSONB DEFAULT '{}'::jsonb,
  net_worth                NUMERIC(15, 2),
  business_interests       JSONB DEFAULT '[]'::jsonb,
  financial_connections    JSONB DEFAULT '[]'::jsonb,
  relatives_in_government  JSONB DEFAULT '[]'::jsonb,
  document_path            VARCHAR(500),
  status                   VARCHAR(30) NOT NULL DEFAULT 'Pending'
                           CHECK (status IN ('Pending', 'Submitted', 'Under Review', 'Approved', 'Rejected')),
  reviewed_by              VARCHAR(20) REFERENCES employees(emp_id),
  reviewed_date            DATE,
  notes                    TEXT,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (emp_id, year)
);
CREATE INDEX IF NOT EXISTS idx_saln_emp    ON saln_records(emp_id);
CREATE INDEX IF NOT EXISTS idx_saln_year   ON saln_records(year);
CREATE INDEX IF NOT EXISTS idx_saln_status ON saln_records(status);

-- 4. HOLIDAYS
CREATE TABLE IF NOT EXISTS holidays (
  id            SERIAL PRIMARY KEY,
  holiday_date  DATE NOT NULL UNIQUE,
  holiday_name  VARCHAR(200) NOT NULL,
  holiday_type  VARCHAR(50) NOT NULL DEFAULT 'Regular Holiday'
                CHECK (holiday_type IN ('Regular Holiday', 'Special Non-Working Holiday', 'Special Working Holiday', 'Local Holiday')),
  is_nationwide BOOLEAN NOT NULL DEFAULT TRUE,
  description   TEXT,
  created_by    VARCHAR(20) REFERENCES employees(emp_id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_holidays_date ON holidays(holiday_date);
CREATE INDEX IF NOT EXISTS idx_holidays_type ON holidays(holiday_type);

-- 5. WORK SUSPENSIONS
CREATE TABLE IF NOT EXISTS work_suspensions (
  id               SERIAL PRIMARY KEY,
  suspension_date  DATE NOT NULL,
  suspension_type  VARCHAR(50) NOT NULL
                   CHECK (suspension_type IN ('Weather', 'Emergency', 'Government Order', 'Other')),
  reason           TEXT,
  affected_areas   TEXT,
  announced_by     VARCHAR(20) REFERENCES employees(emp_id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_suspensions_date ON work_suspensions(suspension_date);

-- 6. SHIFT TEMPLATES
CREATE TABLE IF NOT EXISTS shift_templates (
  id             SERIAL PRIMARY KEY,
  shift_name     VARCHAR(100) NOT NULL,
  shift_code     VARCHAR(20) NOT NULL UNIQUE,
  time_in        TIME NOT NULL,
  time_out       TIME NOT NULL,
  break_duration INTEGER NOT NULL DEFAULT 60 CHECK (break_duration >= 0),
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_shift_time CHECK (time_out > time_in)
);
CREATE INDEX IF NOT EXISTS idx_shift_templates_active ON shift_templates(is_active);
CREATE INDEX IF NOT EXISTS idx_shift_templates_code   ON shift_templates(shift_code);

-- 7. EMPLOYEE SHIFTS (ASSIGNMENTS)
CREATE TABLE IF NOT EXISTS employee_shifts (
  id             SERIAL PRIMARY KEY,
  emp_id         VARCHAR(20) NOT NULL REFERENCES employees(emp_id) ON DELETE CASCADE,
  shift_id       INTEGER NOT NULL REFERENCES shift_templates(id),
  effective_date DATE NOT NULL,
  end_date       DATE,
  assigned_by    VARCHAR(20) REFERENCES employees(emp_id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_shift_dates CHECK (end_date IS NULL OR end_date >= effective_date)
);
CREATE INDEX IF NOT EXISTS idx_emp_shifts_emp  ON employee_shifts(emp_id);
CREATE INDEX IF NOT EXISTS idx_emp_shifts_date ON employee_shifts(effective_date);
