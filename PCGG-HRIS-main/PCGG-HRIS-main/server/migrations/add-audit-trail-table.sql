-- ============================================================================
-- Migration: Add audit_trail table for salary grade system
-- ============================================================================
-- Creates the audit_trail table with full support for old/new value tracking.
-- Compatible with existing promotions.js usage (details column).
--
-- Run: psql -U postgres -d pcgg_hris -f server/migrations/add-audit-trail-table.sql
-- ============================================================================

CREATE TABLE IF NOT EXISTS audit_trail (
    id           SERIAL PRIMARY KEY,
    emp_id       VARCHAR(20),
    action       VARCHAR(100) NOT NULL,
    entity_type  VARCHAR(50),
    entity_id    VARCHAR(50),
    old_value    JSONB,
    new_value    JSONB,
    details      JSONB,
    performed_by VARCHAR(20),
    created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_trail_emp_id     ON audit_trail(emp_id);
CREATE INDEX IF NOT EXISTS idx_audit_trail_action     ON audit_trail(action);
CREATE INDEX IF NOT EXISTS idx_audit_trail_entity     ON audit_trail(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_trail_created_at ON audit_trail(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_trail_performed  ON audit_trail(performed_by);

SELECT 'audit_trail table created (or already exists)' AS status;
