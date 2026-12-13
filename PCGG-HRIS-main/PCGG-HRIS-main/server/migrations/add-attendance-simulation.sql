CREATE TABLE IF NOT EXISTS attendance_simulation_sessions (
  id BIGSERIAL PRIMARY KEY,
  emp_id VARCHAR(20) NOT NULL REFERENCES employees(emp_id),
  mode TEXT NOT NULL CHECK (mode IN ('regular', 'wfh')),
  effective_time_in TIMESTAMPTZ NOT NULL,
  effective_time_out TIMESTAMPTZ,
  actual_time_in TIMESTAMPTZ NOT NULL,
  actual_time_out TIMESTAMPTZ,
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE CHECK (is_simulated),
  duration_minutes NUMERIC GENERATED ALWAYS AS (
    EXTRACT(EPOCH FROM (effective_time_out - effective_time_in)) / 60
  ) STORED,
  archived_at TIMESTAMPTZ,
  archived_by VARCHAR(20),
  CHECK (effective_time_out IS NULL OR effective_time_out >= effective_time_in),
  CHECK ((effective_time_out IS NULL) = (actual_time_out IS NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS attendance_simulation_one_open
  ON attendance_simulation_sessions (emp_id)
  WHERE effective_time_out IS NULL AND archived_at IS NULL;
CREATE INDEX IF NOT EXISTS attendance_simulation_employee_time
  ON attendance_simulation_sessions (emp_id, effective_time_in)
  WHERE archived_at IS NULL;
