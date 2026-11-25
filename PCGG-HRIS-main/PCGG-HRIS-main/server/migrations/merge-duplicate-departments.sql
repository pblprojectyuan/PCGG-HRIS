-- ============================================================
-- Merge duplicate departments
--
-- add-org-structure.sql seeded a second, PCGG-named set of
-- departments ('Executive Offices', 'Legal Department', 'Finance and
-- Administration Department', ...) to hang divisions/sub-units off
-- of, instead of reusing the app's existing departments
-- ('Executive Office', 'Legal', 'Finance', ...) that employees are
-- already assigned to. Net effect: divisions existed, but under
-- department rows nobody was actually deployed to, so the Employee
-- form's Division dropdown always came up empty.
--
-- This migration re-points divisions/sub_units/plantilla items from
-- the duplicate PCGG department rows onto the matching original
-- department, then removes the now-empty duplicate. Departments with
-- no original counterpart (Sequestered Assets Group, Surrendered
-- Assets Group, Research and Development Department) are left as
-- their own rows — they're real, distinct PCGG departments with no
-- pre-existing employees to reconcile against.
--
-- Idempotent: once the duplicate id no longer exists, every UPDATE
-- affects zero rows and the DELETE is a no-op.
--
-- MANUAL ONLY (not in STARTUP_MIGRATIONS since 2026-10-30): the pairs below
-- are hard-coded surrogate IDs from the original development database. On
-- any other database (e.g. production built from schema + reference data)
-- those IDs may be different, real departments. Verify the pairs by name
-- first, then run: node server/run-migration.js merge-duplicate-departments.sql
-- ============================================================

DO $$
DECLARE
  pair RECORD;
BEGIN
  FOR pair IN
    SELECT * FROM (VALUES
      (12, 1),  -- Executive Offices                     -> Executive Office
      (13, 4),  -- Legal Department                       -> Legal
      (17, 3)   -- Finance and Administration Department  -> Finance
    ) AS t(dup_id, keep_id)
  LOOP
    IF EXISTS (SELECT 1 FROM departments WHERE id = pair.dup_id) THEN
      UPDATE divisions SET department_id = pair.keep_id WHERE department_id = pair.dup_id;
      UPDATE sub_units SET department_id = pair.keep_id WHERE department_id = pair.dup_id;
      UPDATE plantilla_positions SET plantilla_department_id = pair.keep_id WHERE plantilla_department_id = pair.dup_id;
      UPDATE employees SET official_department_id = pair.keep_id WHERE official_department_id = pair.dup_id;
      UPDATE employees SET deployed_department_id = pair.keep_id WHERE deployed_department_id = pair.dup_id;
      DELETE FROM departments WHERE id = pair.dup_id;
    END IF;
  END LOOP;
END $$;
