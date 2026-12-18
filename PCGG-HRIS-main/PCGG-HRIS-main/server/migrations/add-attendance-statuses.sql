-- Managed list of attendance statuses (DTR remarks). The five system statuses
-- cannot be removed or deactivated; HR can add more and deactivate those later.
-- Statuses are never deleted (records retention): deactivating only hides a
-- status from new choices, existing attendance rows keep their value.
CREATE TABLE IF NOT EXISTS attendance_statuses (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(20) NOT NULL,
  description TEXT,
  is_system   BOOLEAN NOT NULL DEFAULT FALSE,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_by  VARCHAR(20),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_statuses_name
  ON attendance_statuses (LOWER(name));

INSERT INTO attendance_statuses (name, description, is_system) VALUES
  ('Present',           'Reported for work and has a recorded time-in.', TRUE),
  ('Absent',            'No attendance, leave, official business or work from home on a working day.', TRUE),
  ('Work From Home',    'Worked from home (web WFH time clock).', TRUE),
  ('Leave',             'On approved leave.', TRUE),
  ('Official Business', 'Away on approved official business (O.B. slip).', TRUE)
ON CONFLICT DO NOTHING;
