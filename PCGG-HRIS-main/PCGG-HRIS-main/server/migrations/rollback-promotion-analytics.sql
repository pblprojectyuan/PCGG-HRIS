/**
 * Rollback Migration: Remove Automated Promotion Analytics
 * 
 * This migration removes all database tables and columns created by the
 * automated promotion analytics feature while preserving the salary grade
 * system and promotion tracks functionality.
 * 
 * IMPORTANT: This will delete all data in the promotion analytics tables.
 * Make sure to backup your database before running this migration.
 * 
 * To run this migration:
 * node server/run-migration.js rollback-promotion-analytics.sql
 */

-- ============================================================================
-- DROP TABLES (in reverse order of dependencies)
-- ============================================================================

-- Drop promotion list candidates first (has foreign key to promotion_lists)
DROP TABLE IF EXISTS promotion_list_candidates CASCADE;

-- Drop promotion lists
DROP TABLE IF EXISTS promotion_lists CASCADE;

-- Drop promotion thresholds
DROP TABLE IF EXISTS promotion_thresholds CASCADE;

-- Drop attendance flags
DROP TABLE IF EXISTS attendance_flags CASCADE;

-- Drop promotion calculations
DROP TABLE IF EXISTS promotion_calculations CASCADE;

-- Drop credential uploads
DROP TABLE IF EXISTS credential_uploads CASCADE;

-- ============================================================================
-- REMOVE COLUMNS FROM EMPLOYEES TABLE
-- ============================================================================

-- Remove promotion analytics score columns from employees table
ALTER TABLE employees 
  DROP COLUMN IF EXISTS credential_score,
  DROP COLUMN IF EXISTS performance_score,
  DROP COLUMN IF EXISTS attendance_score,
  DROP COLUMN IF EXISTS promotion_points,
  DROP COLUMN IF EXISTS last_calculated;

-- Drop the promotion points index if it exists
DROP INDEX IF EXISTS idx_employees_promotion_points;

-- ============================================================================
-- PRESERVE SALARY GRADE SYSTEM TABLES
-- ============================================================================

-- The following tables are PRESERVED (part of salary-grade-system):
-- - promotion_requirements (promotion tracks)
-- - salary_grades
-- - positions
-- - All other existing tables

-- ============================================================================
-- VERIFICATION QUERIES (Optional - uncomment to verify)
-- ============================================================================

-- Verify tables are dropped
-- SELECT table_name 
-- FROM information_schema.tables 
-- WHERE table_schema = 'public' 
--   AND table_name IN (
--     'credential_uploads', 
--     'promotion_calculations', 
--     'attendance_flags', 
--     'promotion_thresholds', 
--     'promotion_lists', 
--     'promotion_list_candidates'
--   );

-- Verify columns are removed from employees table
-- SELECT column_name 
-- FROM information_schema.columns 
-- WHERE table_name = 'employees' 
--   AND column_name IN (
--     'credential_score', 
--     'performance_score', 
--     'attendance_score', 
--     'promotion_points', 
--     'last_calculated'
--   );

-- Verify promotion_requirements table still exists (should return 1 row)
-- SELECT COUNT(*) as promotion_requirements_exists
-- FROM information_schema.tables 
-- WHERE table_schema = 'public' 
--   AND table_name = 'promotion_requirements';

-- ============================================================================
-- MIGRATION COMPLETE
-- ============================================================================

-- Log completion
DO $$
BEGIN
  RAISE NOTICE 'Promotion Analytics Rollback Migration Complete';
  RAISE NOTICE 'Dropped tables: credential_uploads, promotion_calculations, attendance_flags, promotion_thresholds, promotion_lists, promotion_list_candidates';
  RAISE NOTICE 'Removed columns from employees: credential_score, performance_score, attendance_score, promotion_points, last_calculated';
  RAISE NOTICE 'Preserved tables: promotion_requirements (promotion tracks), salary_grades, positions, and all other tables';
END $$;
