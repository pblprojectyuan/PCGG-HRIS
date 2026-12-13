ALTER TABLE attendance_simulation_sessions
  ADD COLUMN IF NOT EXISTS affects_attendance BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE attendance
  ADD COLUMN IF NOT EXISTS is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS simulation_minutes NUMERIC;

CREATE UNIQUE INDEX IF NOT EXISTS attendance_simulation_daily
  ON attendance (emp_id, date)
  WHERE is_simulated AND archived_at IS NULL;
