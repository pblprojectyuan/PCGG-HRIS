-- ============================================================
-- Organizational Structure, Plantilla Positions & Deployment
--
-- Adds the official PCGG org hierarchy (departments -> divisions
-- -> deployment sections), the plantilla item registry, and
-- dual assignment columns on employees distinguishing OFFICIAL
-- plantilla assignment from ACTUAL deployment.
--
-- Idempotent: safe to run repeatedly.
-- Run: node server/run-migration.js add-org-structure.sql
-- ============================================================

-- ---------- Divisions / Offices (children of departments) ----------
CREATE TABLE IF NOT EXISTS divisions (
  id            SERIAL PRIMARY KEY,
  department_id INTEGER      NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  name          VARCHAR(160) NOT NULL,
  code          VARCHAR(40),
  is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  UNIQUE (department_id, name)
);

-- ---------- Deployment Sub Units ----------
-- Sub units a position is deployed to for administrative purposes even
-- though the plantilla item officially belongs to the parent office.
-- `name` is the generic label ('Sub Unit 1', 'Sub Unit 2', ...) and
-- `description` carries the real office name (e.g. 'Commission
-- Secretariat', 'Cash Section'). division_id is nullable: a sub unit
-- may attach directly to a department (e.g., Docket Section -> Legal
-- Department).
CREATE TABLE IF NOT EXISTS sub_units (
  id            SERIAL PRIMARY KEY,
  department_id INTEGER      NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  division_id   INTEGER      REFERENCES divisions(id) ON DELETE RESTRICT,
  name          VARCHAR(160) NOT NULL,
  description   VARCHAR(160),
  code          VARCHAR(40),
  is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sub_units_division_name
  ON sub_units (division_id, name) WHERE division_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sub_units_dept_name
  ON sub_units (department_id, name) WHERE division_id IS NULL;

-- ---------- Plantilla Positions ----------
CREATE TABLE IF NOT EXISTS plantilla_positions (
  id                      SERIAL PRIMARY KEY,
  item_number             VARCHAR(40)  NOT NULL UNIQUE,   -- alphanumeric plantilla no. e.g. PL-2026-001
  item_code               VARCHAR(40),                    -- internal code e.g. ATTY4-001
  position_title          VARCHAR(160) NOT NULL,
  salary_grade            INTEGER      NOT NULL CHECK (salary_grade BETWEEN 1 AND 33),
  appointment_status      VARCHAR(20)  NOT NULL DEFAULT 'PERMANENT'
                          CHECK (appointment_status IN ('PERMANENT','CO-TERMINUS','CONTRACTUAL','CASUAL')),
  plantilla_department_id INTEGER      NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  plantilla_division_id   INTEGER      REFERENCES divisions(id) ON DELETE RESTRICT,
  occupancy_status        VARCHAR(10)  NOT NULL DEFAULT 'VACANT'
                          CHECK (occupancy_status IN ('FILLED','VACANT')),
  is_active               BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

ALTER TABLE plantilla_positions ADD COLUMN IF NOT EXISTS plantilla_sub_unit_id INTEGER REFERENCES sub_units(id) ON DELETE RESTRICT;

-- ---------- Employee deployment columns ----------
ALTER TABLE employees ADD COLUMN IF NOT EXISTS plantilla_id            INTEGER REFERENCES plantilla_positions(id) ON DELETE SET NULL;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS official_department_id  INTEGER REFERENCES departments(id) ON DELETE SET NULL;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS official_division_id    INTEGER REFERENCES divisions(id)    ON DELETE SET NULL;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS deployed_department_id  INTEGER REFERENCES departments(id) ON DELETE SET NULL;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS deployed_division_id    INTEGER REFERENCES divisions(id)    ON DELETE SET NULL;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS deployed_sub_unit_id    INTEGER REFERENCES sub_units(id)    ON DELETE SET NULL;

-- Detached = actually deployed to a DIFFERENT division than the official
-- plantilla assignment. Generated so it can never drift out of sync.
-- Only true when both assignments are recorded and they differ.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS is_detached_deployment BOOLEAN
  GENERATED ALWAYS AS (
    deployed_division_id IS NOT NULL
    AND official_division_id IS NOT NULL
    AND deployed_division_id <> official_division_id
  ) STORED;

CREATE INDEX IF NOT EXISTS idx_employees_deployed_division ON employees (deployed_division_id);
CREATE INDEX IF NOT EXISTS idx_employees_official_division ON employees (official_division_id);
CREATE INDEX IF NOT EXISTS idx_employees_deployed_sub_unit ON employees (deployed_sub_unit_id);
CREATE INDEX IF NOT EXISTS idx_divisions_department        ON divisions (department_id);
CREATE INDEX IF NOT EXISTS idx_sub_units_division          ON sub_units (division_id);
CREATE INDEX IF NOT EXISTS idx_plantilla_division          ON plantilla_positions (plantilla_division_id);

-- ============================================================
-- SEED: Official PCGG Departments (skipped if the name exists)
-- ============================================================
INSERT INTO departments (code, name, description, is_active)
SELECT v.code, v.name, v.description, TRUE
FROM (VALUES
  ('EXO',  'Executive Offices',                    'Chairperson, Commissioners, and executive support offices'),
  ('LEGD', 'Legal Department',                     'Legal services, research, and litigation'),
  ('SAG',  'Sequestered Assets Group',             'Custodianship and monitoring of sequestered assets'),
  ('SUR',  'Surrendered Assets Group',             'Management and disposition of surrendered assets'),
  ('RDD',  'Research and Development Department',  'Financial studies, records, and information services'),
  ('FAD',  'Finance and Administration Department','Accounting, budget, HR development, and administration')
) AS v(code, name, description)
WHERE NOT EXISTS (SELECT 1 FROM departments d WHERE d.name = v.name);

-- ============================================================
-- SEED: Divisions / Offices under each department
-- ============================================================
INSERT INTO divisions (department_id, name, code)
SELECT d.id, v.name, v.code
FROM departments d
JOIN (VALUES
  ('Executive Offices', 'Office of the Chairperson',                 'EXO-OC'),
  ('Executive Offices', 'Office of the Commissioner (1)',            'EXO-OC1'),
  ('Executive Offices', 'Office of the Commissioner (2)',            'EXO-OC2'),
  ('Executive Offices', 'Office of the Commissioner (3)',            'EXO-OC3'),
  ('Executive Offices', 'Office of the Commissioner (4)',            'EXO-OC4'),

  ('Legal Department',  'Office of the Director',                    'LEGD-OD'),
  ('Legal Department',  'Legal Services Division',                   'LEGD-LSD'),
  ('Legal Department',  'Legal Research Division',                   'LEGD-LRD'),
  ('Legal Department',  'Civil Litigation Division',                 'LEGD-CLD'),
  ('Legal Department',  'Criminal Litigation Division',              'LEGD-CRLD'),

  ('Sequestered Assets Group', 'Office of the Director',             'SAG-OD'),
  ('Sequestered Assets Group', 'Custodianship and Monitoring Division', 'SAG-CMD'),
  ('Sequestered Assets Group', 'Special Projects Division',          'SAG-SPD'),

  ('Surrendered Assets Group', 'Office of the Director',             'SUR-OD'),
  ('Surrendered Assets Group', 'Asset Management Division',          'SUR-AMD'),
  ('Surrendered Assets Group', 'Disposal and Privatization Division','SUR-DPD'),

  ('Research and Development Department', 'Office of the Director',  'RDD-OD'),
  ('Research and Development Department', 'Financial Studies and Investigation Division', 'RDD-FSID'),
  ('Research and Development Department', 'Library and Records Division',                 'RDD-LRD'),
  ('Research and Development Department', 'Management Information Services Division',     'RDD-MISD'),

  ('Finance and Administration Department', 'Policies and Plans Division',                  'FAD-PPD'),
  ('Finance and Administration Department', 'Office of the Director',                       'FAD-OD'),
  ('Finance and Administration Department', 'Accounting Division',                          'FAD-ACCT'),
  ('Finance and Administration Department', 'Administrative Services Division',             'FAD-ASD'),
  ('Finance and Administration Department', 'Budget and Disbursement Division',             'FAD-BDD'),
  ('Finance and Administration Department', 'Human Resource Development Division',          'FAD-HRDD'),
  ('Finance and Administration Department', 'International Accounts and Collection Division','FAD-IACD')
) AS v(dept_name, name, code) ON d.name = v.dept_name
WHERE NOT EXISTS (
  SELECT 1 FROM divisions x WHERE x.department_id = d.id AND x.name = v.name
);

-- ============================================================
-- SEED: Special deployment sub units
-- name = 'Sub Unit N' (numbered per parent); description = real
-- office name. NOT EXISTS guards match on description so they work
-- both before and after the rename/renumber migration.
-- ============================================================
-- Sub Units 1-3 under Office of the Chairperson (Executive Offices)
INSERT INTO sub_units (department_id, division_id, name, description, code)
SELECT dv.department_id, dv.id, 'Sub Unit ' || v.ord, v.description, v.code
FROM divisions dv
JOIN departments d ON d.id = dv.department_id AND d.name = 'Executive Offices'
JOIN (VALUES
  (1, 'Commission Secretariat',   'EXO-OC-CS'),
  (2, 'Press Information Office', 'EXO-OC-PIO'),
  (3, 'Message Center',           'EXO-OC-MC')
) AS v(ord, description, code) ON TRUE
WHERE dv.name = 'Office of the Chairperson'
  AND NOT EXISTS (
    SELECT 1 FROM sub_units s
    WHERE s.division_id = dv.id
      AND (s.description = v.description OR s.name = v.description)
  );

-- Sub Unit 1 (Cash Section) under Budget and Disbursement Division (FAD)
INSERT INTO sub_units (department_id, division_id, name, description, code)
SELECT dv.department_id, dv.id, 'Sub Unit 1', 'Cash Section', 'FAD-BDD-CASH'
FROM divisions dv
JOIN departments d ON d.id = dv.department_id AND d.name = 'Finance and Administration Department'
WHERE dv.name = 'Budget and Disbursement Division'
  AND NOT EXISTS (
    SELECT 1 FROM sub_units s
    WHERE s.division_id = dv.id
      AND (s.description = 'Cash Section' OR s.name = 'Cash Section')
  );

-- Sub Unit 1 (Docket Section) attached directly to Legal Department
INSERT INTO sub_units (department_id, division_id, name, description, code)
SELECT d.id, NULL, 'Sub Unit 1', 'Docket Section', 'LEGD-DOCKET'
FROM departments d
WHERE d.name = 'Legal Department'
  AND NOT EXISTS (
    SELECT 1 FROM sub_units s
    WHERE s.department_id = d.id AND s.division_id IS NULL
      AND (s.description = 'Docket Section' OR s.name = 'Docket Section')
  );
