-- Indexes for foreign keys used as join / filter paths (audit 2026-12-19, D-03).
-- Idempotent (IF NOT EXISTS). Plain CREATE INDEX because startup migrations run
-- inside a transaction; these tables are small (hundreds of rows), so the lock
-- is momentary. Audit-trail "*_by" columns are deliberately left unindexed:
-- HR rows are archived, never deleted, and no report filters on them.
CREATE INDEX IF NOT EXISTS idx_employees_deployed_department ON employees (deployed_department_id);
CREATE INDEX IF NOT EXISTS idx_employees_official_department ON employees (official_department_id);
CREATE INDEX IF NOT EXISTS idx_employee_shifts_shift ON employee_shifts (shift_id);
CREATE INDEX IF NOT EXISTS idx_dtr_corrections_attendance ON dtr_corrections (attendance_id);
CREATE INDEX IF NOT EXISTS idx_employee_deductions_type ON employee_deductions (deduction_type_id);
CREATE INDEX IF NOT EXISTS idx_employee_earnings_type ON employee_earnings (earning_type_id);
CREATE INDEX IF NOT EXISTS idx_payroll_adjustments_earning_type ON payroll_adjustments (earning_type_id);
CREATE INDEX IF NOT EXISTS idx_plantilla_positions_dept_sub ON plantilla_positions (plantilla_department_id, plantilla_sub_unit_id);
CREATE INDEX IF NOT EXISTS idx_shift_change_requests_requested_shift ON shift_change_requests (requested_shift_id);
