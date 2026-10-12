-- ============================================================
-- Employment Types Module
--
-- Replaces the hardcoded employment type list in the Employees UI
-- with a database-driven lookup table that HR can manage.
--
-- Employment Type is a property of the plantilla POSITION an
-- employee occupies, so positions carry the FK and each employee's
-- employees.employee_type is kept in sync from their position.
--
-- Run: node server/run-migration.js add-employment-types.sql
-- ============================================================

CREATE TABLE IF NOT EXISTS employment_types (
  id           SERIAL PRIMARY KEY,
  code         VARCHAR(40)  NOT NULL UNIQUE,
  name         VARCHAR(100) NOT NULL UNIQUE,
  description  TEXT,
  sort_order   INTEGER      NOT NULL DEFAULT 0,
  is_active    BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Seed the CSC appointment statuses currently in use plus the
-- additional ones requested by HR.
INSERT INTO employment_types (code, name, description, sort_order) VALUES
  ('PERMANENT',             'Permanent',              'Issued to a person who meets all the minimum qualification requirements of the plantilla position.', 10),
  ('TEMPORARY',             'Temporary',              'Issued when no qualified eligible is available, valid for a maximum of twelve (12) months.',        20),
  ('CASUAL',                'Casual',                 'Issued for essential or intermittent work not requiring a regular plantilla item.',                 30),
  ('CONTRACTUAL',           'Contractual',            'Issued for work covered by a contract for a specific period.',                                      40),
  ('CO_TERMINUS',           'Co-terminus',            'Co-existent with the appointing authority, the project, or the incumbent''s tenure.',               50),
  ('CONTRACT_OF_SERVICE',   'Contract of Service',    'Lump-sum engagement with no employer-employee relationship and no plantilla item.',                 60),
  ('SPECIAL_LEGAL_COUNSEL', 'Special Legal Counsel',  'Engaged as special legal counsel (subject to confirmation).',                                       70)
ON CONFLICT (code) DO NOTHING;

-- Employment Type is dependent on the plantilla position. All of the
-- positions-dependent statements live inside this DO block so databases
-- that have not yet created `positions` still get the lookup table + seed.
DO $$
BEGIN
  IF to_regclass('public.positions') IS NULL THEN
    RAISE NOTICE 'positions table not present; skipping position linkage';
    RETURN;
  END IF;

  ALTER TABLE positions
    ADD COLUMN IF NOT EXISTS employment_type_id INTEGER REFERENCES employment_types(id);

  -- Backfill: give each position the employment type most commonly held by
  -- the employees currently occupying it, so existing data is preserved.
  UPDATE positions p
  SET employment_type_id = et.id
  FROM (
    SELECT DISTINCT ON (e.position_id)
           e.position_id, e.employee_type, COUNT(*) AS n
    FROM employees e
    WHERE e.position_id IS NOT NULL AND e.employee_type IS NOT NULL
    GROUP BY e.position_id, e.employee_type
    ORDER BY e.position_id, n DESC
  ) src
  JOIN employment_types et ON et.name = src.employee_type
  WHERE p.id = src.position_id
    AND p.employment_type_id IS NULL;

  -- Any remaining position (vacant / no history) defaults to Permanent.
  UPDATE positions
  SET employment_type_id = (SELECT id FROM employment_types WHERE code = 'PERMANENT')
  WHERE employment_type_id IS NULL;

  CREATE INDEX IF NOT EXISTS idx_positions_employment_type ON positions (employment_type_id);

  -- Re-sync every employee's denormalised employee_type from their position
  -- so the two never disagree after this migration.
  UPDATE employees e
  SET employee_type = et.name,
      updated_at    = NOW()
  FROM positions p
  JOIN employment_types et ON et.id = p.employment_type_id
  WHERE e.position_id = p.id
    AND (e.employee_type IS DISTINCT FROM et.name);
END $$;
