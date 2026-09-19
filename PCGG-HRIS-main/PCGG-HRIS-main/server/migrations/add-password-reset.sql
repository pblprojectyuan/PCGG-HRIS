/**
 * Database Migration: Password Reset
 * 
 * Adds password reset token table
 * 
 * Run: psql -U postgres -d pcgg_hris -f server/migrations/add-password-reset.sql
 */

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id SERIAL PRIMARY KEY,
    emp_id VARCHAR(20) REFERENCES employees(emp_id) ON DELETE CASCADE,
    token TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(emp_id)
);

CREATE INDEX IF NOT EXISTS idx_password_reset_emp ON password_reset_tokens(emp_id);
CREATE INDEX IF NOT EXISTS idx_password_reset_token ON password_reset_tokens(token);
