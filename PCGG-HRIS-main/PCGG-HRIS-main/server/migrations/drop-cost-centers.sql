-- ============================================================================
-- drop-cost-centers.sql
--
-- Removes the legacy cost_centers feature entirely. Deployment tracking
-- (employees.deployed_department_id / deployed_division_id /
-- deployed_sub_unit_id) now covers where staff actually sit, so the
-- separate cost-center layer is retired.
-- Idempotent — but destructive (removes a table and columns) with no paired
-- rollback, so it is MANUAL ONLY since 2026-10-30 (AGENTS.md §6). Already
-- applied wherever cost_centers existed; database/schema.sql has none.
-- ============================================================================

ALTER TABLE IF EXISTS employees         DROP COLUMN IF EXISTS cost_center_id;
ALTER TABLE IF EXISTS payroll_schedules DROP COLUMN IF EXISTS cost_center_id;
ALTER TABLE IF EXISTS payroll_records   DROP COLUMN IF EXISTS cost_center_id;

DROP TABLE IF EXISTS cost_centers CASCADE;
