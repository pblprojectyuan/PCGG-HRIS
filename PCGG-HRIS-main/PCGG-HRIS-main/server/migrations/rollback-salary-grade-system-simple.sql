/**
 * Rollback Migration: Salary Grade System (Simplified Version)
 * 
 * This script safely undoes the salary grade system migration by:
 * 1. Restoring employee data from migration_log table
 * 2. Setting position_id, salary_grade_id, step to NULL in employees table
 * 3. Removing position references from promotion_requirements table
 * 4. Dropping migration_log table
 * 5. Dropping positions table
 * 6. Dropping salary_grades table
 * 7. Dropping new columns (for complete rollback)
 * 
 * Run: psql -U postgres -d pcgg_hris -f server/migrations/rollback-salary-grade-system-simple.sql
 * 
 * IMPORTANT: This script preserves the original salary data and restores
 * employees to their pre-migration state.
 */

BEGIN;

-- ============================================
-- 1. RESTORE EMPLOYEE DATA FROM MIGRATION LOG
-- ============================================

-- Restore original salaries from migration_log
UPDATE employees e
SET salary = ml.original_salary
FROM migration_log ml
WHERE e.emp_id = ml.emp_id
  AND ml.original_salary IS NOT NULL
  AND e.salary != ml.original_salary;

-- ============================================
-- 2. CLEAR SALARY GRADE REFERENCES IN EMPLOYEES
-- ============================================

-- Set position_id, salary_grade_id, and step to NULL
UPDATE employees
SET 
    position_id = NULL,
    salary_grade_id = NULL,
    step = NULL
WHERE position_id IS NOT NULL 
   OR salary_grade_id IS NOT NULL 
   OR step IS NOT NULL;

-- ============================================
-- 3. CLEAR POSITION REFERENCES IN PROMOTION_REQUIREMENTS
-- ============================================

-- Set from_position_id and to_position_id to NULL
UPDATE promotion_requirements
SET 
    from_position_id = NULL,
    to_position_id = NULL
WHERE from_position_id IS NOT NULL 
   OR to_position_id IS NOT NULL;

-- ============================================
-- 4. DROP MIGRATION LOG TABLE
-- ============================================

DROP TABLE IF EXISTS migration_log CASCADE;

-- ============================================
-- 5. DROP POSITIONS TABLE
-- ============================================

DROP TABLE IF EXISTS positions CASCADE;

-- ============================================
-- 6. DROP SALARY GRADES TABLE
-- ============================================

DROP TABLE IF EXISTS salary_grades CASCADE;

-- ============================================
-- 7. DROP INDEXES
-- ============================================

DROP INDEX IF EXISTS idx_employees_position;
DROP INDEX IF EXISTS idx_employees_salary_grade;
DROP INDEX IF EXISTS idx_employees_step;
DROP INDEX IF EXISTS idx_promotion_req_from_pos;
DROP INDEX IF EXISTS idx_promotion_req_to_pos;

-- ============================================
-- 8. DROP NEW COLUMNS (COMPLETE ROLLBACK)
-- ============================================

-- Drop columns from employees table
ALTER TABLE employees 
    DROP COLUMN IF EXISTS position_id,
    DROP COLUMN IF EXISTS salary_grade_id,
    DROP COLUMN IF EXISTS step;

-- Drop columns from promotion_requirements table
ALTER TABLE promotion_requirements
    DROP COLUMN IF EXISTS from_position_id,
    DROP COLUMN IF EXISTS to_position_id;

COMMIT;

-- ============================================
-- 9. VERIFICATION QUERIES (Run separately after commit)
-- ============================================

-- Check if tables were dropped
SELECT 
    EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'migration_log') as migration_log_exists,
    EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'positions') as positions_exists,
    EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'salary_grades') as salary_grades_exists;

-- Check if columns were dropped from employees table
SELECT 
    EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'employees' AND column_name = 'position_id') as position_id_exists,
    EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'employees' AND column_name = 'step') as step_exists,
    EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'employees' AND column_name = 'salary_grade_id') as salary_grade_id_exists;

-- Check employee data
SELECT COUNT(*) as total_employees FROM employees;
SELECT COUNT(*) as employees_with_salary FROM employees WHERE salary IS NOT NULL;

-- Final summary
SELECT 'Rollback completed successfully' as status;
