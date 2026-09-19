/**
 * Clear Legacy Salary Values
 * 
 * Sets the salary column to NULL for all employees that have been
 * migrated to the salary grade system (have position_id and salary_grade_id).
 * 
 * This ensures:
 * 1. No "Legacy" shows in the UI
 * 2. Clean data separation between legacy and salary grade systems
 * 3. API returns null for salary field (already handled in routes)
 * 
 * Run: psql -U postgres -d pcgg_hris -f server/migrations/clear-legacy-salary-values.sql
 */

BEGIN;

-- Update employees with salary grades to have NULL salary
UPDATE employees
SET salary = NULL
WHERE position_id IS NOT NULL 
  AND salary_grade_id IS NOT NULL
  AND salary IS NOT NULL;

-- Log the update
DO $
DECLARE
  updated_count INTEGER;
BEGIN
  GET DIAGNOSTICS updated_count = ROW_COUNT;
  RAISE NOTICE 'Updated % employees: Set salary to NULL for employees with salary grades', updated_count;
END $;

-- Verify the update
DO $
DECLARE
  with_grades INTEGER;
  with_legacy_salary INTEGER;
BEGIN
  SELECT COUNT(*) INTO with_grades
  FROM employees
  WHERE position_id IS NOT NULL AND salary_grade_id IS NOT NULL;
  
  SELECT COUNT(*) INTO with_legacy_salary
  FROM employees
  WHERE position_id IS NOT NULL AND salary_grade_id IS NOT NULL AND salary IS NOT NULL;
  
  RAISE NOTICE '';
  RAISE NOTICE 'Verification:';
  RAISE NOTICE '  Employees with salary grades: %', with_grades;
  RAISE NOTICE '  Employees with salary grades AND legacy salary: %', with_legacy_salary;
  
  IF with_legacy_salary = 0 THEN
    RAISE NOTICE '  ✓ All migrated employees have NULL salary';
  ELSE
    RAISE WARNING '  ⚠ % employees still have legacy salary values', with_legacy_salary;
  END IF;
END $;

COMMIT;

RAISE NOTICE '';
RAISE NOTICE 'Legacy salary values cleared successfully!';
RAISE NOTICE 'Employees with salary grades now have salary = NULL';
