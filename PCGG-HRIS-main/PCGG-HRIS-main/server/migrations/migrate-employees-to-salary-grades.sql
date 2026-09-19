/**
 * Migration: Migrate All Employees to Salary Grade System
 * 
 * This migration ensures ALL employees are properly migrated to the salary grade system
 * before the legacy salary column is removed.
 * 
 * What this migration does:
 * 1. Verifies salary_grades table has all 258 records
 * 2. Creates positions from existing employee data (if not already created)
 * 3. Assigns all employees to positions and salary grades
 * 4. Logs all migrations to migration_log table
 * 5. Generates comprehensive migration report
 * 
 * Prerequisites:
 * - salary_grades table must exist with 258 records
 * - positions table must exist
 * - migration_log table must exist
 * 
 * Run: psql -U postgres -d pcgg_hris -f server/migrations/migrate-employees-to-salary-grades.sql
 */

BEGIN;

RAISE NOTICE '';
RAISE NOTICE '========================================';
RAISE NOTICE 'EMPLOYEE SALARY GRADE MIGRATION';
RAISE NOTICE '========================================';
RAISE NOTICE '';

-- ============================================================================
-- STEP 1: VERIFY PREREQUISITES
-- ============================================================================

DO $
DECLARE
  salary_grades_count INTEGER;
  positions_table_exists BOOLEAN;
  migration_log_table_exists BOOLEAN;
BEGIN
  -- Check salary_grades table
  SELECT COUNT(*) INTO salary_grades_count FROM salary_grades;
  
  IF salary_grades_count != 258 THEN
    RAISE EXCEPTION 'MIGRATION ABORTED: salary_grades table must have exactly 258 records. Found: %', salary_grades_count;
  END IF;
  
  -- Check positions table exists
  SELECT EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_name = 'positions'
  ) INTO positions_table_exists;
  
  IF NOT positions_table_exists THEN
    RAISE EXCEPTION 'MIGRATION ABORTED: positions table does not exist';
  END IF;
  
  -- Check migration_log table exists
  SELECT EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_name = 'migration_log'
  ) INTO migration_log_table_exists;
  
  IF NOT migration_log_table_exists THEN
    RAISE EXCEPTION 'MIGRATION ABORTED: migration_log table does not exist';
  END IF;
  
  RAISE NOTICE '✓ Prerequisites verified';
  RAISE NOTICE '  - Salary grades: % records', salary_grades_count;
  RAISE NOTICE '  - Positions table: exists';
  RAISE NOTICE '  - Migration log table: exists';
  RAISE NOTICE '';
END $;

-- ============================================================================
-- STEP 2: CREATE POSITIONS FROM EXISTING EMPLOYEE DATA
-- ============================================================================

-- Create positions from unique position titles in employees table
-- For each unique position, find the closest matching salary grade based on current salary
INSERT INTO positions (title, salary_grade_id, department, is_active)
SELECT DISTINCT 
    e.position as title,
    sg.id as salary_grade_id,
    e.department,
    TRUE as is_active
FROM employees e
CROSS JOIN LATERAL (
    -- Find closest salary grade-step combination based on employee's current salary
    -- Use minimum absolute difference to find the best match
    SELECT id, grade, step, monthly_salary,
           ABS(monthly_salary - e.salary) as diff
    FROM salary_grades
    ORDER BY diff ASC
    LIMIT 1
) sg
WHERE e.position IS NOT NULL 
  AND e.position != ''
  AND e.salary IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM positions p WHERE p.title = e.position
  )
ON CONFLICT (title) DO NOTHING;

-- Log the positions created
DO $
DECLARE
    positions_count INTEGER;
    new_positions_count INTEGER;
BEGIN
    SELECT COUNT(*) INTO positions_count FROM positions;
    SELECT COUNT(*) INTO new_positions_count 
    FROM positions 
    WHERE created_at >= NOW() - INTERVAL '1 minute';
    
    RAISE NOTICE '✓ Positions processed';
    RAISE NOTICE '  - Total positions: %', positions_count;
    RAISE NOTICE '  - New positions created: %', new_positions_count;
    RAISE NOTICE '';
END $;

-- ============================================================================
-- STEP 3: ASSIGN EMPLOYEES TO POSITIONS AND SALARY GRADES
-- ============================================================================

-- For each employee, assign position_id, salary_grade_id, and step
-- Match employees to positions by position title
-- Calculate step by finding the highest step where monthly_salary <= employee.salary
UPDATE employees e
SET 
    position_id = p.id,
    salary_grade_id = p.salary_grade_id,
    step = COALESCE(
        (SELECT step 
         FROM salary_grades 
         WHERE id = p.salary_grade_id 
           AND monthly_salary <= e.salary 
         ORDER BY monthly_salary DESC 
         LIMIT 1),
        1  -- Default to Step 1 if no matching step found
    )
FROM positions p
WHERE e.position = p.title
  AND e.position IS NOT NULL
  AND e.position != ''
  AND e.salary IS NOT NULL
  AND (e.position_id IS NULL OR e.salary_grade_id IS NULL);

-- Log the employee assignments
DO $
DECLARE
    total_employees INTEGER;
    migrated_employees INTEGER;
    unmigrated_employees INTEGER;
BEGIN
    SELECT COUNT(*) INTO total_employees 
    FROM employees 
    WHERE salary IS NOT NULL;
    
    SELECT COUNT(*) INTO migrated_employees 
    FROM employees 
    WHERE position_id IS NOT NULL 
      AND salary_grade_id IS NOT NULL;
    
    unmigrated_employees := total_employees - migrated_employees;
    
    RAISE NOTICE '✓ Employee assignments completed';
    RAISE NOTICE '  - Total employees: %', total_employees;
    RAISE NOTICE '  - Migrated employees: %', migrated_employees;
    RAISE NOTICE '  - Unmigrated employees: %', unmigrated_employees;
    RAISE NOTICE '';
    
    IF unmigrated_employees > 0 THEN
        RAISE WARNING 'WARNING: % employees could not be migrated', unmigrated_employees;
    END IF;
END $;

-- ============================================================================
-- STEP 4: LOG MIGRATIONS
-- ============================================================================

-- For each migrated employee, insert record into migration_log table
-- Only log employees that don't already have a migration log entry
INSERT INTO migration_log (
    emp_id, 
    original_salary, 
    assigned_grade, 
    assigned_step, 
    new_salary, 
    salary_difference, 
    position_title, 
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
    CASE 
        WHEN ABS(sg.monthly_salary - e.salary) < 100 THEN 'Success'
        WHEN ABS(sg.monthly_salary - e.salary) < 1000 THEN 'Warning'
        ELSE 'Error'
    END as migration_status,
    CASE 
        WHEN ABS(sg.monthly_salary - e.salary) >= 100 THEN 
            'Salary difference: ₱' || ABS(sg.monthly_salary - e.salary)::TEXT || 
            ' (' || 
            CASE 
                WHEN (sg.monthly_salary - e.salary) > 0 THEN 'increase'
                ELSE 'decrease'
            END || 
            ')'
        ELSE 'Perfect match'
    END as notes
FROM employees e
JOIN positions p ON e.position_id = p.id
JOIN salary_grades sg ON e.salary_grade_id = sg.id
WHERE e.position_id IS NOT NULL 
  AND e.salary_grade_id IS NOT NULL
  AND e.salary IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM migration_log ml WHERE ml.emp_id = e.emp_id
  );

-- Log migration statistics
DO $
DECLARE
    total_logged INTEGER;
    new_logged INTEGER;
    success_count INTEGER;
    warning_count INTEGER;
    error_count INTEGER;
BEGIN
    SELECT COUNT(*) INTO total_logged FROM migration_log;
    SELECT COUNT(*) INTO new_logged 
    FROM migration_log 
    WHERE migration_date >= NOW() - INTERVAL '1 minute';
    
    SELECT COUNT(*) INTO success_count FROM migration_log WHERE migration_status = 'Success';
    SELECT COUNT(*) INTO warning_count FROM migration_log WHERE migration_status = 'Warning';
    SELECT COUNT(*) INTO error_count FROM migration_log WHERE migration_status = 'Error';
    
    RAISE NOTICE '✓ Migration logging completed';
    RAISE NOTICE '  - Total migration logs: %', total_logged;
    RAISE NOTICE '  - New logs created: %', new_logged;
    RAISE NOTICE '  - Success (diff < ₱100): %', success_count;
    RAISE NOTICE '  - Warning (diff < ₱1000): %', warning_count;
    RAISE NOTICE '  - Error (diff >= ₱1000): %', error_count;
    RAISE NOTICE '';
END $;

-- ============================================================================
-- STEP 5: GENERATE MIGRATION REPORT
-- ============================================================================

RAISE NOTICE '========================================';
RAISE NOTICE 'MIGRATION REPORT';
RAISE NOTICE '========================================';
RAISE NOTICE '';

-- Display salary grade distribution
DO $
DECLARE
    grade_record RECORD;
    total_employees INTEGER;
BEGIN
    SELECT COUNT(*) INTO total_employees FROM employees WHERE position_id IS NOT NULL;
    
    IF total_employees > 0 THEN
        RAISE NOTICE 'Salary Grade Distribution:';
        
        FOR grade_record IN 
            SELECT 
                sg.grade,
                COUNT(e.emp_id) as employee_count,
                ROUND((COUNT(e.emp_id)::NUMERIC / total_employees::NUMERIC) * 100, 2) as percentage
            FROM salary_grades sg
            LEFT JOIN employees e ON e.salary_grade_id = sg.id
            WHERE sg.step = 1  -- Only count each grade once
            GROUP BY sg.grade
            HAVING COUNT(e.emp_id) > 0
            ORDER BY sg.grade
        LOOP
            RAISE NOTICE '  SG %: % employees (%.2f%%)', 
                grade_record.grade, 
                grade_record.employee_count, 
                grade_record.percentage;
        END LOOP;
        RAISE NOTICE '';
    END IF;
END $;

-- Display step distribution
DO $
DECLARE
    step_record RECORD;
    total_employees INTEGER;
BEGIN
    SELECT COUNT(*) INTO total_employees FROM employees WHERE position_id IS NOT NULL;
    
    IF total_employees > 0 THEN
        RAISE NOTICE 'Step Distribution:';
        
        FOR step_record IN 
            SELECT 
                e.step,
                COUNT(e.emp_id) as employee_count,
                ROUND((COUNT(e.emp_id)::NUMERIC / total_employees::NUMERIC) * 100, 2) as percentage
            FROM employees e
            WHERE e.position_id IS NOT NULL
            GROUP BY e.step
            ORDER BY e.step
        LOOP
            RAISE NOTICE '  Step %: % employees (%.2f%%)', 
                step_record.step, 
                step_record.employee_count, 
                step_record.percentage;
        END LOOP;
        RAISE NOTICE '';
    END IF;
END $;

-- Display top positions by employee count
DO $
DECLARE
    position_record RECORD;
    position_count INTEGER := 0;
BEGIN
    SELECT COUNT(*) INTO position_count FROM positions;
    
    IF position_count > 0 THEN
        RAISE NOTICE 'Top 10 Positions by Employee Count:';
        
        FOR position_record IN 
            SELECT 
                p.title,
                sg.grade,
                COUNT(e.emp_id) as employee_count
            FROM positions p
            LEFT JOIN employees e ON e.position_id = p.id
            LEFT JOIN salary_grades sg ON p.salary_grade_id = sg.id
            WHERE sg.step = 1  -- Get base grade info
            GROUP BY p.id, p.title, sg.grade
            ORDER BY COUNT(e.emp_id) DESC, p.title
            LIMIT 10
        LOOP
            RAISE NOTICE '  % (SG %): % employees', 
                position_record.title, 
                position_record.grade, 
                position_record.employee_count;
        END LOOP;
        RAISE NOTICE '';
    END IF;
END $;

-- Display salary difference statistics
DO $
DECLARE
    avg_diff NUMERIC(12,2);
    min_diff NUMERIC(12,2);
    max_diff NUMERIC(12,2);
    total_increase NUMERIC(12,2);
    total_decrease NUMERIC(12,2);
    increase_count INTEGER;
    decrease_count INTEGER;
BEGIN
    SELECT 
        ROUND(AVG(salary_difference), 2),
        ROUND(MIN(salary_difference), 2),
        ROUND(MAX(salary_difference), 2),
        ROUND(SUM(CASE WHEN salary_difference > 0 THEN salary_difference ELSE 0 END), 2),
        ROUND(SUM(CASE WHEN salary_difference < 0 THEN ABS(salary_difference) ELSE 0 END), 2),
        COUNT(CASE WHEN salary_difference > 0 THEN 1 END),
        COUNT(CASE WHEN salary_difference < 0 THEN 1 END)
    INTO avg_diff, min_diff, max_diff, total_increase, total_decrease, increase_count, decrease_count
    FROM migration_log;
    
    RAISE NOTICE 'Salary Difference Statistics:';
    RAISE NOTICE '  Average difference: ₱%', avg_diff;
    RAISE NOTICE '  Minimum difference: ₱%', min_diff;
    RAISE NOTICE '  Maximum difference: ₱%', max_diff;
    RAISE NOTICE '  Total increases: ₱% (% employees)', total_increase, increase_count;
    RAISE NOTICE '  Total decreases: ₱% (% employees)', total_decrease, decrease_count;
    RAISE NOTICE '';
END $;

-- ============================================================================
-- STEP 6: FINAL VERIFICATION
-- ============================================================================

DO $
DECLARE
    total_employees INTEGER;
    migrated_employees INTEGER;
    migration_percentage NUMERIC(5,2);
BEGIN
    SELECT COUNT(*) INTO total_employees FROM employees WHERE salary IS NOT NULL;
    SELECT COUNT(*) INTO migrated_employees FROM employees WHERE position_id IS NOT NULL AND salary_grade_id IS NOT NULL;
    
    IF total_employees > 0 THEN
        migration_percentage := (migrated_employees::NUMERIC / total_employees::NUMERIC) * 100;
    ELSE
        migration_percentage := 0;
    END IF;
    
    RAISE NOTICE '========================================';
    RAISE NOTICE 'MIGRATION COMPLETED';
    RAISE NOTICE '========================================';
    RAISE NOTICE '';
    RAISE NOTICE 'Migration Progress: % of % employees (%.2f%%)', 
        migrated_employees, total_employees, migration_percentage;
    
    IF migration_percentage = 100 THEN
        RAISE NOTICE '✓ All employees successfully migrated to salary grade system';
        RAISE NOTICE '';
        RAISE NOTICE 'Next steps:';
        RAISE NOTICE '1. Review migration_log table for any warnings or errors';
        RAISE NOTICE '2. Run remove-legacy-salary-system.sql to drop the salary column';
    ELSE
        RAISE WARNING 'WARNING: Not all employees were migrated (%.2f%% complete)', migration_percentage;
        RAISE WARNING 'Please review unmigrated employees before proceeding';
    END IF;
    RAISE NOTICE '';
END $;

COMMIT;
