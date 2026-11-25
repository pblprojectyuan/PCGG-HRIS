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

DO $$
DECLARE
  convert_legacy BOOLEAN;
  temp_prefix TEXT;
  prefix_number INTEGER := 0;
BEGIN
  convert_legacy := EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'sections'
  );
  IF convert_legacy THEN
    ALTER TABLE sections RENAME TO sub_units;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name = 'sub_units') THEN
    convert_legacy := convert_legacy OR NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'sub_units'
        AND column_name = 'description'
    );

    IF convert_legacy THEN
      LOCK TABLE sub_units IN ACCESS EXCLUSIVE MODE;
      ALTER TABLE sub_units ADD COLUMN IF NOT EXISTS description VARCHAR(160);
      UPDATE sub_units SET description = name
        WHERE description IS NULL AND name NOT LIKE 'Sub Unit %';

      -- Clear the unique indexes before assigning final labels.
      LOOP
        temp_prefix := '__sub_unit_migration_' || prefix_number || '_';
        EXIT WHEN NOT EXISTS (
          SELECT 1 FROM sub_units WHERE left(name, length(temp_prefix)) = temp_prefix
        );
        prefix_number := prefix_number + 1;
      END LOOP;
      UPDATE sub_units SET name = temp_prefix || id;

      WITH numbered AS (
        SELECT id,
               ROW_NUMBER() OVER (
                 PARTITION BY division_id, CASE WHEN division_id IS NULL THEN department_id END
                 ORDER BY id
               ) AS rn
        FROM sub_units
      )
      UPDATE sub_units s
      SET name = 'Sub Unit ' || n.rn
      FROM numbered n
      WHERE s.id = n.id;
    END IF;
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
