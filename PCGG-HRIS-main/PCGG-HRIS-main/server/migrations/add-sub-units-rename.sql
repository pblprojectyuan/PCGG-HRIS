-- ============================================================
-- Sub Units rename & restructure
--
-- Renames the deployment "sections" concept to "Sub Units":
--   sections -> sub_units table
--   sections.name (e.g. "Commission Secretariat") -> description
--   sub_units.name becomes the generic label "Sub Unit 1",
--     "Sub Unit 2", ... numbered per parent division/department
--   employees.deployed_section_id -> employees.deployed_sub_unit_id
--
-- IMPORTANT: this must run BEFORE add-org-structure.sql in
-- STARTUP_MIGRATIONS so the rename happens before that migration's
-- CREATE TABLE IF NOT EXISTS sub_units check.
--
-- Fully conditional: every step no-ops when its target doesn't
-- exist (fresh databases create sub_units directly via
-- add-org-structure.sql).
-- ============================================================

-- 1. Rename the table (no-op when `sections` doesn't exist)
ALTER TABLE IF EXISTS sections RENAME TO sub_units;

DO $$
BEGIN
  -- 2-4 only apply when sub_units exists (i.e. the rename just ran,
  -- or a database that already has the table)
  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name = 'sub_units') THEN

    -- 2. Add description and move the descriptive names into it
    ALTER TABLE sub_units ADD COLUMN IF NOT EXISTS description VARCHAR(160);
    UPDATE sub_units SET description = name
      WHERE description IS NULL AND name NOT LIKE 'Sub Unit %';

    -- 3. Renumber: name = 'Sub Unit N' within each parent
    WITH numbered AS (
      SELECT id,
             ROW_NUMBER() OVER (
               PARTITION BY department_id, division_id
               ORDER BY id
             ) AS rn
      FROM sub_units
    )
    UPDATE sub_units s
    SET name = 'Sub Unit ' || n.rn
    FROM numbered n
    WHERE s.id = n.id
      AND s.name <> 'Sub Unit ' || n.rn;
  END IF;

  -- 5. Rename the employee FK column
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'employees'
               AND column_name = 'deployed_section_id') THEN
    ALTER TABLE employees RENAME COLUMN deployed_section_id TO deployed_sub_unit_id;
  END IF;
END $$;

-- 6. Old supporting index name -> replaced by
--    idx_employees_deployed_sub_unit in add-org-structure.sql
DROP INDEX IF EXISTS idx_employees_deployed_section;
