/**
 * Migration: Earnings Types + Employee Earnings
 *
 * Adds:
 *  - earning_types: configurable earning catalog (like deduction_types)
 *  - employee_earnings: recurring per-employee earnings (like employee_deductions)
 *  - payroll_adjustments.earning_type_id (optional) for typed one-off additions
 *
 * Run:
 *   psql -U postgres -d pcgg_hris -f server/migrations/add-earnings-module.sql
 */

-- ============================================
-- 1. EARNING TYPES CATALOG
-- ============================================
CREATE TABLE IF NOT EXISTS earning_types (
    id SERIAL PRIMARY KEY,
    earning_code VARCHAR(30) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    calculation_method VARCHAR(20) NOT NULL CHECK (calculation_method IN ('FIXED', 'PERCENTAGE_BASIC', 'PERCENTAGE_GROSS')),
    rate NUMERIC(10,4),
    fixed_amount NUMERIC(12,2),
    applies_to VARCHAR(20) DEFAULT 'ALL',
    is_taxable BOOLEAN DEFAULT TRUE,
    is_active BOOLEAN DEFAULT TRUE,
    effective_from DATE,
    effective_to DATE,
    created_by VARCHAR(20),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_earning_types_active ON earning_types(is_active);
CREATE INDEX IF NOT EXISTS idx_earning_types_code   ON earning_types(earning_code);

-- Seed baseline earning types (backward compatible codes)
INSERT INTO earning_types (earning_code, name, description, calculation_method, fixed_amount, applies_to, is_taxable, is_active)
VALUES
  ('rice',          'Rice Subsidy',              'Standard rice subsidy allowance',          'FIXED', 1500, 'ALL', FALSE, TRUE),
  ('transportation','Transportation Allowance',  'Standard transportation allowance',        'FIXED', 800,  'ALL', TRUE,  TRUE)
ON CONFLICT (earning_code) DO NOTHING;

-- ============================================
-- 2. EMPLOYEE EARNINGS (recurring assignments)
-- ============================================
CREATE TABLE IF NOT EXISTS employee_earnings (
    id SERIAL PRIMARY KEY,
    emp_id VARCHAR(20) REFERENCES employees(emp_id) ON DELETE CASCADE,
    earning_type_id INTEGER REFERENCES earning_types(id) ON DELETE CASCADE,
    custom_amount NUMERIC(12,2),
    start_date DATE NOT NULL,
    end_date DATE,
    is_recurring BOOLEAN DEFAULT TRUE,
    status VARCHAR(20) DEFAULT 'Active',
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_emp_earnings_emp    ON employee_earnings(emp_id);
CREATE INDEX IF NOT EXISTS idx_emp_earnings_status ON employee_earnings(status);

-- ============================================
-- 3. PAYROLL ADJUSTMENTS: optional typed addition
-- ============================================
ALTER TABLE payroll_adjustments
  ADD COLUMN IF NOT EXISTS earning_type_id INTEGER REFERENCES earning_types(id);

