-- Manual demo-data reconciliation only; never add to STARTUP_MIGRATIONS.
-- Retain historical offices, employee IDs and related HR records.
LOCK TABLE departments, divisions, sub_units, employees, plantilla_positions
  IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
  IF current_database() <> 'pcgg_hris_demo'
     AND current_database() !~ '^org_reconcile_test_[a-f0-9]+$' THEN
    RAISE EXCEPTION 'This migration is restricted to the local dummy database.';
  END IF;
  IF EXISTS (SELECT 1 FROM employees WHERE plantilla_id IS NOT NULL)
     OR EXISTS (SELECT 1 FROM plantilla_positions WHERE plantilla_sub_unit_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Review seated employees and plantilla sub-unit assignments before reconciliation.';
  END IF;
END $$;

CREATE TEMP TABLE dummy_office_mapping ON COMMIT DROP AS
SELECT source.name AS source_name, target.id AS department_id, target.name AS department_name,
       division.id AS division_id
FROM (VALUES
  ('Administration', 'Finance and Administration Department', 'Administrative Services Division'),
  ('Administrative', 'Finance and Administration Department', 'Administrative Services Division'),
  ('Finance', 'Finance and Administration Department', 'Accounting Division'),
  ('Human Resources', 'Finance and Administration Department', 'Human Resource Development Division'),
  ('Executive Office', 'Executive Offices', 'Office of the Chairperson'),
  ('Legal', 'Legal Department', 'Legal Services Division'),
  ('IT', 'Research and Development Department', 'Management Information Services Division'),
  ('Information Technology', 'Research and Development Department', 'Management Information Services Division')
) AS source(name, department_name, division_name)
JOIN departments target ON target.name = source.department_name
  AND target.archived_at IS NULL AND target.is_active
JOIN divisions division ON division.department_id = target.id AND division.name = source.division_name
  AND division.archived_at IS NULL AND division.is_active;

DO $$
BEGIN
  IF (SELECT count(*) FROM dummy_office_mapping) <> 8 THEN
    RAISE EXCEPTION 'The six official departments and destination divisions must be provisioned first.';
  END IF;
END $$;

UPDATE employees e
SET department = m.department_name,
    deployed_department_id = m.department_id,
    deployed_division_id = m.division_id,
    deployed_sub_unit_id = NULL,
    official_department_id = NULL,
    official_division_id = NULL
FROM dummy_office_mapping m
WHERE e.department = m.source_name;

-- Remaining official-department employees keep their department and deploy
-- directly to the parent division when a retired sub-unit was selected.
UPDATE employees SET deployed_sub_unit_id = NULL
WHERE deployed_sub_unit_id IS NOT NULL;

CREATE TEMP TABLE dummy_allowed_divisions ON COMMIT DROP AS
SELECT * FROM (VALUES
  ('Executive Offices', 'Office of the Chairperson'),
  ('Executive Offices', 'Office of the Commissioner (1)'),
  ('Executive Offices', 'Office of the Commissioner (2)'),
  ('Executive Offices', 'Office of the Commissioner (3)'),
  ('Executive Offices', 'Office of the Commissioner (4)'),
  ('Legal Department', 'Office of the Director'),
  ('Legal Department', 'Legal Services Division'),
  ('Legal Department', 'Legal Research Division'),
  ('Legal Department', 'Civil Litigation Division'),
  ('Legal Department', 'Criminal Litigation Division'),
  ('Sequestered Assets Group', 'Office of the Director'),
  ('Sequestered Assets Group', 'Custodianship and Monitoring Division'),
  ('Sequestered Assets Group', 'Special Projects Division'),
  ('Surrendered Assets Group', 'Office of the Director'),
  ('Surrendered Assets Group', 'Asset Management Division'),
  ('Surrendered Assets Group', 'Disposal and Privatization Division'),
  ('Research and Development Department', 'Office of the Director'),
  ('Research and Development Department', 'Financial Studies and Investigation Division'),
  ('Research and Development Department', 'Library and Records Division'),
  ('Research and Development Department', 'Management Information Services Division'),
  ('Finance and Administration Department', 'Policies and Plans Division'),
  ('Finance and Administration Department', 'Office of the Director'),
  ('Finance and Administration Department', 'Accounting Division'),
  ('Finance and Administration Department', 'Administrative Services Division'),
  ('Finance and Administration Department', 'Budget and Disbursement Division'),
  ('Finance and Administration Department', 'Human Resource Development Division'),
  ('Finance and Administration Department', 'International Accounts and Collection Division')
) AS allowed(department_name, division_name);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM employees e LEFT JOIN departments d ON d.id = e.deployed_department_id
    LEFT JOIN divisions v ON v.id = e.deployed_division_id
    WHERE e.deployed_department_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM dummy_allowed_divisions a WHERE a.department_name = d.name
        AND (e.deployed_division_id IS NULL OR a.division_name = v.name)
    )
  ) OR EXISTS (
    SELECT 1 FROM employees e WHERE NOT EXISTS (
      SELECT 1 FROM dummy_allowed_divisions a WHERE a.department_name = e.department
    )
  ) OR EXISTS (
    SELECT 1 FROM plantilla_positions p JOIN departments d ON d.id = p.plantilla_department_id
    LEFT JOIN divisions v ON v.id = p.plantilla_division_id
    WHERE p.archived_at IS NULL AND NOT EXISTS (
      SELECT 1 FROM dummy_allowed_divisions a WHERE a.department_name = d.name
        AND (p.plantilla_division_id IS NULL OR a.division_name = v.name)
    )
  ) THEN
    RAISE EXCEPTION 'Unmapped employee or plantilla office remains; reconciliation rolled back.';
  END IF;
END $$;

UPDATE sub_units SET is_active = FALSE WHERE is_active;
UPDATE divisions v SET is_active = FALSE, archived_at = NOW(), archived_by = 'DEMO-RECONCILE'
FROM departments d
WHERE v.department_id = d.id AND v.archived_at IS NULL AND NOT EXISTS (
  SELECT 1 FROM dummy_allowed_divisions a WHERE a.department_name = d.name AND a.division_name = v.name
);
UPDATE departments d SET is_active = FALSE, archived_at = NOW(), archived_by = 'DEMO-RECONCILE'
WHERE d.archived_at IS NULL AND NOT EXISTS (
  SELECT 1 FROM dummy_allowed_divisions a WHERE a.department_name = d.name
);
