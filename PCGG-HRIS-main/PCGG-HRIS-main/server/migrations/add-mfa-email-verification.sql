-- MFA + Email verification (Google Authenticator / TOTP compatible)

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS mfa_secret VARCHAR(64),
  ADD COLUMN IF NOT EXISTS mfa_pending_secret VARCHAR(64);

-- New accounts created after this migration should set email_verified = FALSE in application code.

CREATE TABLE IF NOT EXISTS email_verification_tokens (
  emp_id      VARCHAR(20) PRIMARY KEY REFERENCES users(emp_id) ON DELETE CASCADE,
  token       TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  used        BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_verification_token ON email_verification_tokens(token);
