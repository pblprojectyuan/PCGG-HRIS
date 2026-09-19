/**
 * Migration: Payroll Adjustments Table
 *
 * Stores manual additions and deductions applied on top of a generated
 * payroll record.  The payroll engine's computed figures are never
 * overwritten; adjustments are stored separately and summed at display /
 * release time so the audit trail is always clean.
 *
 * Run:
 *   psql -U postgres -d pcgg_hris -f server/migrations/add-payroll-adjustments.sql
 */

CREATE TABLE IF NOT EXISTS payroll_adjustments (
    id              SERIAL PRIMARY KEY,
    payroll_id      VARCHAR(50) NOT NULL REFERENCES payroll_records(payroll_id) ON DELETE CASCADE,
    emp_id          VARCHAR(20) NOT NULL REFERENCES employees(emp_id) ON DELETE CASCADE,
    adjustment_type VARCHAR(20) NOT NULL CHECK (adjustment_type IN ('addition', 'deduction')),
    category        VARCHAR(50) NOT NULL,   -- e.g. 'Holiday Pay', 'Correction', 'Bonus', 'Other'
    description     TEXT        NOT NULL,
    amount          NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    created_by      VARCHAR(20) NOT NULL REFERENCES employees(emp_id),
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payroll_adj_payroll ON payroll_adjustments(payroll_id);
CREATE INDEX IF NOT EXISTS idx_payroll_adj_emp     ON payroll_adjustments(emp_id);
