-- ============================================================
-- EMPLOYMENT HISTORY (Service Record)
-- Tracks every significant change to an employee's record:
-- position changes, salary grade changes, status changes,
-- and employment type changes.
-- ============================================================

CREATE TABLE IF NOT EXISTS employment_history (
  id              SERIAL PRIMARY KEY,
  emp_id          VARCHAR(20) NOT NULL REFERENCES employees(emp_id) ON DELETE CASCADE,
  change_type     VARCHAR(50) NOT NULL
                  CHECK (change_type IN (
                    'HIRED',
                    'POSITION_CHANGE',
                    'SALARY_CHANGE',
                    'STEP_INCREMENT',
                    'STATUS_CHANGE',
                    'EMPLOYMENT_TYPE_CHANGE',
                    'DEPARTMENT_CHANGE',
                    'NOTE'
                  )),
  old_value       JSONB,
  new_value       JSONB NOT NULL,
  effective_date  DATE NOT NULL DEFAULT CURRENT_DATE,
  notes           TEXT,
  recorded_by     VARCHAR(20) REFERENCES employees(emp_id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_employment_history_emp    ON employment_history(emp_id);
CREATE INDEX IF NOT EXISTS idx_employment_history_date   ON employment_history(effective_date DESC);
CREATE INDEX IF NOT EXISTS idx_employment_history_type   ON employment_history(change_type);

COMMENT ON TABLE employment_history IS
  'Immutable log of significant changes to employee records — used to generate the Service Record.';
