/**
 * Migration: Remove Legacy Salary System
 * 
 * This migration permanently removes the legacy salary column and all related fallback logic.
 * 
 * ⚠️ WARNING: This is a DESTRUCTIVE operation that removes backward compatibility.
 * 
 * Prerequisites:
 * 1. All employees MUST have been migrated to the salary grade system
 * 2. Complete database backup MUST exist
 * 3. All stakeholders MUST be aware of this change
 * 
 * What this migration does:
 * 1. Verifies all active employees have salary grade assignments
 * 2. Archives legacy salary data to migration_log (if not already there)
 * 3. Drops the salary column from the employees table
 * 4. Updates database constraints and indexes
 * 
 * Run: psql -U postgres -d pcgg_hris -f server/migrations/remove-legacy-salary-system.sql
 */

BEGIN;

-- ============================================================================
-- STEP 1: PRE-MIGRATION VALIDATION
-- ============================================================================

DO $$
DECLARE
  unmigrated_count INTEGER;
  active_without_grade INTEGER;
BEGIN
  -- Check for active employees without salary grade assignments
  SELECT COUNT(*) INTO active_without_grade
  FROM employees
  WHERE status = 'Active'
    AND (position_id IS NULL OR salary_grade_id IS NULL);
  
  IF active_without_grade > 0 THEN
    RAISE EXCEPTION 'MIGRATION ABORTED: % active employee(s) do not have salary grade assignments. All active employees must be migrated before removing legacy salary system.', active_without_grade;
  END IF;
  
  RAISE NOTICE 'Pre-migration validation passed: All active employees have salary grade assignments';
END $$;

-- ============================================================================
-- STEP 2: ARCHIVE LEGACY SALARY DATA
-- ============================================================================

-- Ensure migration_log has all legacy salary data
-- This updates any employees that were migrated but don't have migration log entries
INSERT INTO migration_log (
  emp_id,
  original_salary,
  assigned_grade,
  assigned_step,
  new_salary,
  salary_difference,
  position_title,
  migration_date,
  migration_status,
  notes
)
SELECT 
  e.emp_id,
  e.salary as original_salary,
  sg.grade as assigned_grade,
  e.step as assigned_step,
  sg.monthly_salary as new_salary,
  (sg.monthly_salary - e.salary) as salary_difference,
  p.title as position_title,
  NOW() as migration_date,
  CASE 
    WHEN ABS(sg.monthly_salary - e.salary) < 100 THEN 'Success'
    WHEN ABS(sg.monthly_salary - e.salary) < 1000 THEN 'Warning'
    ELSE 'Error'
  END as migration_status,
  'Legacy salary archived before column removal' as notes
FROM employees e
JOIN positions p ON e.position_id = p.id
JOIN salary_grades sg ON e.salary_grade_id = sg.id
WHERE e.salary IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM migration_log ml WHERE ml.emp_id = e.emp_id
  );

-- Log the archival
DO $$
DECLARE
  archived_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO archived_count
  FROM migration_log
  WHERE notes = 'Legacy salary archived before column removal';
  
  IF archived_count > 0 THEN
    RAISE NOTICE 'Archived % legacy salary record(s) to migration_log', archived_count;
  ELSE
    RAISE NOTICE 'All legacy salaries already archived in migration_log';
  END IF;
END $$;

-- ============================================================================
-- STEP 3: DROP LEGACY SALARY COLUMN
-- ============================================================================

-- Drop the salary column from employees table
ALTER TABLE employees DROP COLUMN IF EXISTS salary;

RAISE NOTICE 'Dropped salary column from employees table';

-- ============================================================================
-- STEP 4: UPDATE CONSTRAINTS
-- ============================================================================

-- Make position_id and salary_grade_id required for active employees
-- Note: We use a CHECK constraint instead of NOT NULL to allow inactive employees
-- to have NULL values

-- Drop existing constraint if it exists
ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_active_employee_salary_grade;

-- Add new constraint: Active employees MUST have position and salary grade
ALTER TABLE employees ADD CONSTRAINT chk_active_employee_salary_grade
  CHECK (
    status != 'Active' OR 
    (position_id IS NOT NULL AND salary_grade_id IS NOT NULL AND step IS NOT NULL)
  );

RAISE NOTICE 'Added constraint: Active employees must have position and salary grade';

-- ============================================================================
-- STEP 5: CREATE AUDIT LOG ENTRY
-- ============================================================================

-- Log this migration to audit trail
INSERT INTO audit_trail (
  emp_id,
  action,
  entity_type,
  entity_id,
  old_value,
  new_value,
  performed_by,
  created_at
)
VALUES (
  'SYSTEM',
  'REMOVE_LEGACY_SALARY_SYSTEM',
  'system',
  NULL,
  JSON_BUILD_OBJECT(
    'migration_type', 'remove_legacy_salary',
    'description', 'Removed legacy salary column from employees table'
  ),
  JSON_BUILD_OBJECT(
    'salary_column_dropped', true,
    'constraint_added', 'chk_active_employee_salary_grade',
    'migration_date', NOW()
  ),
  'SYSTEM',
  NOW()
);

-- ============================================================================
-- STEP 6: VERIFICATION
-- ============================================================================

DO $$
DECLARE
  column_exists BOOLEAN;
  constraint_exists BOOLEAN;
  total_employees INTEGER;
  migrated_employees INTEGER;
BEGIN
  -- Verify salary column is dropped
  SELECT EXISTS (
    SELECT 1 
    FROM information_schema.columns 
    WHERE table_name = 'employees' 
      AND column_name = 'salary'
  ) INTO column_exists;
  
  IF column_exists THEN
    RAISE EXCEPTION 'VERIFICATION FAILED: salary column still exists';
  ELSE
    RAISE NOTICE '✓ Verified: salary column successfully dropped';
  END IF;
  
  -- Verify constraint exists
  SELECT EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE table_name = 'employees'
      AND constraint_name = 'chk_active_employee_salary_grade'
  ) INTO constraint_exists;
  
  IF NOT constraint_exists THEN
    RAISE EXCEPTION 'VERIFICATION FAILED: constraint chk_active_employee_salary_grade not found';
  ELSE
    RAISE NOTICE '✓ Verified: constraint chk_active_employee_salary_grade exists';
  END IF;
  
  -- Verify all active employees have salary grades
  SELECT COUNT(*) INTO total_employees
  FROM employees
  WHERE status = 'Active';
  
  SELECT COUNT(*) INTO migrated_employees
  FROM employees
  WHERE status = 'Active'
    AND position_id IS NOT NULL
    AND salary_grade_id IS NOT NULL
    AND step IS NOT NULL;
  
  IF total_employees != migrated_employees THEN
    RAISE EXCEPTION 'VERIFICATION FAILED: % active employees without salary grades', (total_employees - migrated_employees);
  ELSE
    RAISE NOTICE '✓ Verified: All % active employees have salary grade assignments', total_employees;
  END IF;
  
  RAISE NOTICE '';
  RAISE NOTICE '========================================';
  RAISE NOTICE 'MIGRATION COMPLETED SUCCESSFULLY';
  RAISE NOTICE '========================================';
  RAISE NOTICE 'Legacy salary system has been removed';
  RAISE NOTICE 'All salary data now comes from salary_grades table';
  RAISE NOTICE 'Legacy salary data archived in migration_log table';
  RAISE NOTICE '';
END $$;

COMMIT;
