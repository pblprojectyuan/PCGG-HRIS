ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS password_change_challenges (
  emp_id VARCHAR(20) PRIMARY KEY REFERENCES users(emp_id),
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  session_version INTEGER NOT NULL,
  used BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS password_reset_requests (
  id BIGSERIAL PRIMARY KEY,
  emp_id VARCHAR(20) NOT NULL REFERENCES users(emp_id),
  status VARCHAR(20) NOT NULL DEFAULT 'Pending',
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by VARCHAR(20) REFERENCES users(emp_id),
  reviewed_at TIMESTAMPTZ,
  code_hash TEXT,
  expires_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0,
  session_version INTEGER,
  completed_at TIMESTAMPTZ
);
ALTER TABLE password_reset_requests ADD COLUMN IF NOT EXISTS session_version INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS password_reset_requests_open_emp_idx
  ON password_reset_requests(emp_id) WHERE status IN ('Pending', 'Approved');
