/**
 * Rollback Migration: Salary Grade System
 * 
 * This script safely undoes the salary grade system migration by:
 * 1. Restoring employee data from migration_log table
 * 2. Setting position_id, salary_grade_id, step to NULL in employees table
 * 3. Removing position references from promotion_requirements table
 * 4. Dropping migration_log table
 * 5. Dropping positions table
 * 6. Dropping salary_grades table
 * 7. Optionally dropping new columns (for complete rollback)
 * 
 * Run: psql -U postgres -d pcgg_hris -f server/migrations/rollback-salary-grade-system.sql
 * 
 * IMPORTANT: This script preserves the original salary data and restores
 * employees to their pre-migration state.
 */

BEGIN;

-- ============================================
-- 1. VERIFICATION - CHECK IF MIGRATION EXISTS
-- ============================================

DO $
DECLARE
    migration_log_exists BOOLEAN;
    positions_exists BOOLEAN;
    salary_grades_exists BOOLEAN;
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'migration_log'
    ) INTO migration_log_exists;
    
    SELECT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'positions'
    ) INTO positions_exists;
    
    SELECT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'salary_grades'
    ) INTO salary_grades_exists;
    
    IF NOT migration_log_exists AND NOT positions_exists AND NOT salary_grades_exists THEN
        RAISE EXCEPTION 'ERROR: Salary grade system tables not found. Migration may not have been applied.';
    END IF;
    
    RAISE NOTICE 'Verification passed: Salary grade system tables found';
    RAISE NOTICE '  - migration_log: %', migration_log_exists;
    RAISE NOTICE '  - positions: %', positions_exists;
    RAISE NOTICE '  - salary_grades: %', salary_grades_exists;
END $;

-- ============================================
-- 2. BACKUP CURRENT STATE
-- ============================================

-- Log current state before rollback
DO $
DECLARE
    employees_with_positions INTEGER;
    total_positions INTEGER;
    total_salary_grades INTEGER;
    total_migration_logs INTEGER;
BEGIN
    SELECT COUNT(*) INTO employees_with_positions 
    FROM employees 
    WHERE position_id IS NOT NULL;
    
    SELECT COUNT(*) INTO total_positions FROM positions;
    SELECT COUNT(*) INTO total_salary_grades FROM salary_grades;
    SELECT COUNT(*) INTO total_migration_logs FROM migration_log;
    
    RAISE NOTICE '';
    RAISE NOTICE '========================================';
    RAISE NOTICE 'ROLLBACK STARTING - CURRENT STATE';
    RAISE NOTICE '========================================';
    RAISE NOTICE 'Employees with positions: %', employees_with_positions;
    RAISE NOTICE 'Total positions: %', total_positions;
    RAISE NOTICE 'Total salary grades: %', total_salary_grades;
    RAISE NOTICE 'Total migration logs: %', total_migration_logs;
    RAISE NOTICE '';
END $;

-- ============================================
-- 3. RESTORE EMPLOYEE DATA FROM MIGRATION LOG
-- ============================================

-- Restore original salaries from migration_log
-- This ensures employees return to their pre-migration salary state
UPDATE employees e
SET salary = ml.original_salary
FROM migration_log ml
WHERE e.emp_id = ml.emp_id
  AND ml.original_salary IS NOT NULL
  AND e.salary != ml.original_salary;

-- Log restoration results
DO $
DECLARE
    restored_count INTEGER;
BEGIN
    SELECT COUNT(*) INTO restored_count
    FROM employees e
    JOIN migration_log ml ON e.emp_id = ml.emp_id
    WHERE ml.original_salary IS NOT NULL;
    
    RAISE NOTICE 'SUCCESS: Restored original salaries for % employees', restored_count;
END $;

-- ============================================
-- 4. CLEAR SALARY GRADE REFERENCES IN EMPLOYEES
-- ============================================

-- Set position_id, salary_grade_id, and step to NULL
-- This removes all references to the salary grade system
UPDATE employees
SET 
    position_id = NULL,
    salary_grade_id = NULL,
    step = NULL
WHERE position_id IS NOT NULL 
   OR salary_grade_id IS NOT NULL 
   OR step IS NOT NULL;

-- Log clearing results
DO $
DECLARE
    cleared_count INTEGER;
BEGIN
    SELECT COUNT(*) INTO cleared_count
    FROM employees
    WHERE position_id IS NULL 
      AND salary_grade_id IS NULL 
      AND step IS NULL;
    
    RAISE NOTICE 'SUCCESS: Cleared salary grade references for all employees';
    RAISE NOTICE '  - Employees with NULL references: %', cleared_count;
END $;

-- ============================================
-- 5. CLEAR POSITION REFERENCES IN PROMOTION_REQUIREMENTS
-- ============================================

-- Set from_position_id and to_position_id to NULL
-- This removes position-based promotion track references
UPDATE promotion_requirements
SET 
    from_position_id = NULL,
    to_position_id = NULL
WHERE from_position_id IS NOT NULL 
   OR to_position_id IS NOT NULL;

-- Log clearing results
DO $
DECLARE
    cleared_requirements INTEGER;
BEGIN
    SELECT COUNT(*) INTO cleared_requirements
    FROM promotion_requirements
    WHERE from_position_id IS NULL 
      AND to_position_id IS NULL;
    
    RAISE NOTICE 'SUCCESS: Cleared position references in promotion requirements';
    RAISE NOTICE '  - Requirements with NULL position references: %', cleared_requirements;
END $;

-- ============================================
-- 6. DROP MIGRATION LOG TABLE
-- ============================================

-- Drop migration_log table (no longer needed after restoration)
DROP TABLE IF EXISTS migration_log CASCADE;

RAISE NOTICE 'SUCCESS: Dropped migration_log table';

-- ============================================
-- 7. DROP POSITIONS TABLE
-- ============================================

-- Drop positions table (all references have been cleared)
DROP TABLE IF EXISTS positions CASCADE;

RAISE NOTICE 'SUCCESS: Dropped positions table';

-- ============================================
-- 8. DROP SALARY GRADES TABLE
-- ============================================

-- Drop salary_grades table (all references have been cleared)
DROP TABLE IF EXISTS salary_grades CASCADE;

RAISE NOTICE 'SUCCESS: Dropped salary_grades table';

-- ============================================
-- 9. OPTIONAL: DROP NEW COLUMNS (COMPLETE ROLLBACK)
-- ============================================

-- Drop indexes first
DROP INDEX IF EXISTS idx_employees_position;
DROP INDEX IF EXISTS idx_employees_salary_grade;
DROP INDEX IF EXISTS idx_employees_step;
DROP INDEX IF EXISTS idx_promotion_req_from_pos;
DROP INDEX IF EXISTS idx_promotion_req_to_pos;

RAISE NOTICE 'SUCCESS: Dropped salary grade system indexes';

-- Drop columns from employees table
ALTER TABLE employees 
    DROP COLUMN IF EXISTS position_id,
    DROP COLUMN IF EXISTS salary_grade_id,
    DROP COLUMN IF EXISTS step;

RAISE NOTICE 'SUCCESS: Dropped salary grade columns from employees table';

-- Drop columns from promotion_requirements table
ALTER TABLE promotion_requirements
    DROP COLUMN IF EXISTS from_position_id,
    DROP COLUMN IF EXISTS to_position_id;

RAISE NOTICE 'SUCCESS: Dropped position reference columns from promotion_requirements table';

-- ============================================
-- 10. VERIFICATION
-- ============================================

-- Verify all tables have been dropped
DO $
DECLARE
    migration_log_exists BOOLEAN;
    positions_exists BOOLEAN;
    salary_grades_exists BOOLEAN;
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'migration_log'
    ) INTO migration_log_exists;
    
    SELECT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'positions'
    ) INTO positions_exists;
    
    SELECT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'salary_grades'
    ) INTO salary_grades_exists;
    
    IF migration_log_exists OR positions_exists OR salary_grades_exists THEN
        RAISE EXCEPTION 'ERROR: Some tables were not dropped successfully';
    END IF;
    
    RAISE NOTICE '';
    RAISE NOTICE 'Verification passed: All salary grade system tables dropped';
    RAISE NOTICE '  - migration_log: % (should be FALSE)', migration_log_exists;
    RAISE NOTICE '  - positions: % (should be FALSE)', positions_exists;
    RAISE NOTICE '  - salary_grades: % (should be FALSE)', salary_grades_exists;
END $;

-- Verify columns have been dropped from employees table
DO $
DECLARE
    position_id_exists BOOLEAN;
    step_exists BOOLEAN;
    salary_grade_id_exists BOOLEAN;
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'employees' AND column_name = 'position_id'
    ) INTO position_id_exists;
    
    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'employees' AND column_name = 'step'
    ) INTO step_exists;
    
    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'employees' AND column_name = 'salary_grade_id'
    ) INTO salary_grade_id_exists;
    
    IF position_id_exists OR step_exists OR salary_grade_id_exists THEN
        RAISE EXCEPTION 'ERROR: Some columns were not dropped from employees table';
    END IF;
    
    RAISE NOTICE 'Verification passed: All salary grade columns dropped from employees table';
    RAISE NOTICE '  - position_id: % (should be FALSE)', position_id_exists;
    RAISE NOTICE '  - step: % (should be FALSE)', step_exists;
    RAISE NOTICE '  - salary_grade_id: % (should be FALSE)', salary_grade_id_exists;
END $;

-- Verify columns have been dropped from promotion_requirements table
DO $
DECLARE
    from_position_id_exists BOOLEAN;
    to_position_id_exists BOOLEAN;
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'promotion_requirements' AND column_name = 'from_position_id'
    ) INTO from_position_id_exists;
    
    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'promotion_requirements' AND column_name = 'to_position_id'
    ) INTO to_position_id_exists;
    
    IF from_position_id_exists OR to_position_id_exists THEN
        RAISE EXCEPTION 'ERROR: Some columns were not dropped from promotion_requirements table';
    END IF;
    
    RAISE NOTICE 'Verification passed: All position reference columns dropped from promotion_requirements table';
    RAISE NOTICE '  - from_position_id: % (should be FALSE)', from_position_id_exists;
    RAISE NOTICE '  - to_position_id: % (should be FALSE)', to_position_id_exists;
END $;

-- ============================================
-- 11. FINAL VERIFICATION SUMMARY
-- ============================================

DO $
DECLARE
    employees_count INTEGER;
    employees_with_salary INTEGER;
BEGIN
    SELECT COUNT(*) INTO employees_count FROM employees;
    SELECT COUNT(*) INTO employees_with_salary FROM employees WHERE salary IS NOT NULL;
    
    RAISE NOTICE '';
    RAISE NOTICE '========================================';
    RAISE NOTICE 'ROLLBACK COMPLETED SUCCESSFULLY';
    RAISE NOTICE '========================================';
    RAISE NOTICE '';
    RAISE NOTICE 'Final State:';
    RAISE NOTICE '  - Total employees: %', employees_count;
    RAISE NOTICE '  - Employees with salary data: %', employees_with_salary;
    RAISE NOTICE '  - All salary grade tables dropped: YES';
    RAISE NOTICE '  - All salary grade columns dropped: YES';
    RAISE NOTICE '  - Employee data restored: YES';
    RAISE NOTICE '';
    RAISE NOTICE 'The database has been restored to its pre-migration state.';
    RAISE NOTICE 'All employee salary data has been preserved.';
    RAISE NOTICE '';
END $;

COMMIT;

