CREATE TABLE IF NOT EXISTS employment_actions (
  id                    BIGSERIAL PRIMARY KEY,
  emp_id                VARCHAR(20) NOT NULL REFERENCES employees(emp_id) ON DELETE RESTRICT,
  action_type           VARCHAR(20) NOT NULL
                        CHECK (action_type IN ('OFFBOARDING', 'PROMOTION')),
  status                VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED'
                        CHECK (status IN ('SCHEDULED', 'COMPLETED', 'CANCELLED', 'FAILED')),
  effective_date        DATE NOT NULL,
  apply_on              DATE NOT NULL,
  reason                TEXT NOT NULL,
  target_plantilla_id   INTEGER REFERENCES plantilla_positions(id) ON DELETE RESTRICT,
  target_step           INTEGER CHECK (target_step BETWEEN 1 AND 8),
  old_value             JSONB NOT NULL,
  new_value             JSONB,
  checklist             JSONB NOT NULL DEFAULT '{}'::jsonb,
  processing_error      TEXT,
  created_by            VARCHAR(20) REFERENCES employees(emp_id) ON DELETE SET NULL,
  completed_at          TIMESTAMPTZ,
  cancelled_at          TIMESTAMPTZ,
  cancelled_by          VARCHAR(20) REFERENCES employees(emp_id) ON DELETE SET NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (action_type <> 'PROMOTION' OR target_plantilla_id IS NOT NULL),
  CHECK (action_type <> 'OFFBOARDING' OR target_plantilla_id IS NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_employment_actions_scheduled_employee
  ON employment_actions(emp_id) WHERE status = 'SCHEDULED';

CREATE UNIQUE INDEX IF NOT EXISTS uq_employment_actions_scheduled_seat
  ON employment_actions(target_plantilla_id)
  WHERE status = 'SCHEDULED' AND action_type = 'PROMOTION';

CREATE INDEX IF NOT EXISTS idx_employment_actions_due
  ON employment_actions(apply_on, id) WHERE status = 'SCHEDULED';

CREATE INDEX IF NOT EXISTS idx_employment_actions_employee
  ON employment_actions(emp_id, created_at DESC);
