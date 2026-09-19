/**
 * Database Migration: Salary Grade System
 * 
 * Implements comprehensive salary grade structure following the official
 * Philippine government salary schedule with 33 grades and 8 steps each
 * (except SG 33 which has only 2 steps).
 * 
 * This migration creates:
 * 1. salary_grades table with 258 records (32 grades × 8 steps + 1 grade × 2 steps)
 * 2. positions table for organizational job titles
 * 3. migration_log table for audit trail
 * 4. Updates to employees table (position_id, step, salary_grade_id columns)
 * 5. Updates to promotion_requirements table (position references)
 * 
 * Run: psql -U postgres -d pcgg_hris -f server/migrations/add-salary-grade-system.sql
 */

BEGIN;

-- ============================================
-- 1. SALARY GRADES TABLE
-- ============================================

CREATE TABLE IF NOT EXISTS salary_grades (
    id SERIAL PRIMARY KEY,
    grade INTEGER NOT NULL CHECK (grade >= 1 AND grade <= 33),
    step INTEGER NOT NULL CHECK (step >= 1 AND step <= 8),
    monthly_salary NUMERIC(12, 2) NOT NULL CHECK (monthly_salary > 0),
    effective_date DATE NOT NULL DEFAULT CURRENT_DATE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(grade, step),
    CHECK (
        (grade = 33 AND step <= 2) OR 
        (grade < 33 AND step <= 8)
    )
);

CREATE INDEX IF NOT EXISTS idx_salary_grades_grade ON salary_grades(grade);
CREATE INDEX IF NOT EXISTS idx_salary_grades_effective ON salary_grades(effective_date);

-- ============================================
-- 2. POPULATE SALARY GRADES WITH GOVERNMENT SCHEDULE
-- ============================================

-- Salary Grade 1
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(1, 1, 14061.00),
(1, 2, 14164.00),
(1, 3, 14278.00),
(1, 4, 14393.00),
(1, 5, 14509.00),
(1, 6, 14626.00),
(1, 7, 14743.00),
(1, 8, 14862.00);

-- Salary Grade 2
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(2, 1, 14925.00),
(2, 2, 15035.00),
(2, 3, 15146.00),
(2, 4, 15258.00),
(2, 5, 15371.00),
(2, 6, 15484.00),
(2, 7, 15599.00),
(2, 8, 15714.00);

-- Salary Grade 3
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(3, 1, 15852.00),
(3, 2, 15971.00),
(3, 3, 16088.00),
(3, 4, 16208.00),
(3, 5, 16329.00),
(3, 6, 16448.00),
(3, 7, 16571.00),
(3, 8, 16693.00);

-- Salary Grade 4
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(4, 1, 16833.00),
(4, 2, 16958.00),
(4, 3, 17084.00),
(4, 4, 17209.00),
(4, 5, 17337.00),
(4, 6, 17464.00),
(4, 7, 17594.00),
(4, 8, 17724.00);

-- Salary Grade 5
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(5, 1, 17866.00),
(5, 2, 18000.00),
(5, 3, 18133.00),
(5, 4, 18267.00),
(5, 5, 18401.00),
(5, 6, 18538.00),
(5, 7, 18676.00),
(5, 8, 18813.00);

-- Salary Grade 6
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(6, 1, 18957.00),
(6, 2, 19098.00),
(6, 3, 19239.00),
(6, 4, 19383.00),
(6, 5, 19526.00),
(6, 6, 19670.00),
(6, 7, 19816.00),
(6, 8, 19963.00);

-- Salary Grade 7
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(7, 1, 20110.00),
(7, 2, 20258.00),
(7, 3, 20408.00),
(7, 4, 20560.00),
(7, 5, 20711.00),
(7, 6, 20865.00),
(7, 7, 21019.00),
(7, 8, 21175.00);

-- Salary Grade 8
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(8, 1, 21448.00),
(8, 2, 21642.00),
(8, 3, 21839.00),
(8, 4, 22035.00),
(8, 5, 22234.00),
(8, 6, 22435.00),
(8, 7, 22638.00),
(8, 8, 22843.00);

-- Salary Grade 9
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(9, 1, 23226.00),
(9, 2, 23411.00),
(9, 3, 23599.00),
(9, 4, 23788.00),
(9, 5, 23978.00),
(9, 6, 24170.00),
(9, 7, 24364.00),
(9, 8, 24558.00);

-- Salary Grade 10
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(10, 1, 25586.00),
(10, 2, 25790.00),
(10, 3, 25996.00),
(10, 4, 26203.00),
(10, 5, 26412.00),
(10, 6, 26623.00),
(10, 7, 26835.00),
(10, 8, 27050.00);

-- Salary Grade 11
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(11, 1, 30024.00),
(11, 2, 30308.00),
(11, 3, 30597.00),
(11, 4, 30889.00),
(11, 5, 31185.00),
(11, 6, 31486.00),
(11, 7, 31790.00),
(11, 8, 32099.00);

-- Salary Grade 12
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(12, 1, 32245.00),
(12, 2, 32529.00),
(12, 3, 32817.00),
(12, 4, 33108.00),
(12, 5, 33403.00),
(12, 6, 33702.00),
(12, 7, 34004.00),
(12, 8, 34310.00);

-- Salary Grade 13
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(13, 1, 34421.00),
(13, 2, 34733.00),
(13, 3, 35049.00),
(13, 4, 35369.00),
(13, 5, 35694.00),
(13, 6, 36022.00),
(13, 7, 36354.00),
(13, 8, 36691.00);

-- Salary Grade 14
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(14, 1, 37024.00),
(14, 2, 37384.00),
(14, 3, 37749.00),
(14, 4, 38118.00),
(14, 5, 38491.00),
(14, 6, 38869.00),
(14, 7, 39252.00),
(14, 8, 39640.00);

-- Salary Grade 15
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(15, 1, 40208.00),
(15, 2, 40604.00),
(15, 3, 41006.00),
(15, 4, 41413.00),
(15, 5, 41824.00),
(15, 6, 42241.00),
(15, 7, 42662.00),
(15, 8, 43090.00);

-- Salary Grade 16
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(16, 1, 43560.00),
(16, 2, 43996.00),
(16, 3, 44438.00),
(16, 4, 44885.00),
(16, 5, 45338.00),
(16, 6, 45796.00),
(16, 7, 46261.00),
(16, 8, 46730.00);

-- Salary Grade 17
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(17, 1, 47247.00),
(17, 2, 47727.00),
(17, 3, 48213.00),
(17, 4, 48705.00),
(17, 5, 49203.00),
(17, 6, 49708.00),
(17, 7, 50218.00),
(17, 8, 50735.00);

-- Salary Grade 18
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(18, 1, 51304.00),
(18, 2, 51832.00),
(18, 3, 52367.00),
(18, 4, 52907.00),
(18, 5, 53456.00),
(18, 6, 54010.00),
(18, 7, 54572.00),
(18, 8, 55140.00);

-- Salary Grade 19
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(19, 1, 56390.00),
(19, 2, 57165.00),
(19, 3, 57953.00),
(19, 4, 58753.00),
(19, 5, 59567.00),
(19, 6, 60394.00),
(19, 7, 61235.00),
(19, 8, 62089.00);

-- Salary Grade 20
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(20, 1, 62967.00),
(20, 2, 63842.00),
(20, 3, 64732.00),
(20, 4, 65637.00),
(20, 5, 66557.00),
(20, 6, 67479.00),
(20, 7, 68409.00),
(20, 8, 69342.00);

-- Salary Grade 21
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(21, 1, 70013.00),
(21, 2, 71000.00),
(21, 3, 72004.00),
(21, 4, 73024.00),
(21, 5, 74061.00),
(21, 6, 75115.00),
(21, 7, 76151.00),
(21, 8, 77239.00);

-- Salary Grade 22
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(22, 1, 78162.00),
(22, 2, 79277.00),
(22, 3, 80411.00),
(22, 4, 81564.00),
(22, 5, 82735.00),
(22, 6, 83887.00),
(22, 7, 85096.00),
(22, 8, 86324.00);

-- Salary Grade 23
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(23, 1, 87315.00),
(23, 2, 88574.00),
(23, 3, 89855.00),
(23, 4, 91163.00),
(23, 5, 92592.00),
(23, 6, 94043.00),
(23, 7, 95518.00),
(23, 8, 96955.00);

-- Salary Grade 24
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(24, 1, 98185.00),
(24, 2, 99721.00),
(24, 3, 101283.00),
(24, 4, 102871.00),
(24, 5, 104483.00),
(24, 6, 106123.00),
(24, 7, 107739.00),
(24, 8, 109431.00);

-- Salary Grade 25
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(25, 1, 111727.00),
(25, 2, 113476.00),
(25, 3, 115254.00),
(25, 4, 117062.00),
(25, 5, 118899.00),
(25, 6, 120766.00),
(25, 7, 122664.00),
(25, 8, 124591.00);

-- Salary Grade 26
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(26, 1, 126252.00),
(26, 2, 128228.00),
(26, 3, 130238.00),
(26, 4, 132280.00),
(26, 5, 134356.00),
(26, 6, 136465.00),
(26, 7, 138608.00),
(26, 8, 140788.00);

-- Salary Grade 27
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(27, 1, 142663.00),
(27, 2, 144897.00),
(27, 3, 147169.00),
(27, 4, 149407.00),
(27, 5, 151752.00),
(27, 6, 153850.00),
(27, 7, 156267.00),
(27, 8, 158723.00);

-- Salary Grade 28
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(28, 1, 160469.00),
(28, 2, 162988.00),
(28, 3, 165548.00),
(28, 4, 167994.00),
(28, 5, 170634.00),
(28, 6, 173320.00),
(28, 7, 175803.00),
(28, 8, 178572.00);

-- Salary Grade 29
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(29, 1, 180492.00),
(29, 2, 183332.00),
(29, 3, 186218.00),
(29, 4, 189151.00),
(29, 5, 192131.00),
(29, 6, 194797.00),
(29, 7, 197870.00),
(29, 8, 200993.00);

-- Salary Grade 30
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(30, 1, 203200.00),
(30, 2, 206401.00),
(30, 3, 209558.00),
(30, 4, 212766.00),
(30, 5, 216022.00),
(30, 6, 219434.00),
(30, 7, 222797.00),
(30, 8, 226319.00);

-- Salary Grade 31
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(31, 1, 293191.00),
(31, 2, 298773.00),
(31, 3, 304464.00),
(31, 4, 310119.00),
(31, 5, 315883.00),
(31, 6, 321846.00),
(31, 7, 327895.00),
(31, 8, 334059.00);

-- Salary Grade 32
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(32, 1, 347888.00),
(32, 2, 354743.00),
(32, 3, 361736.00),
(32, 4, 368694.00),
(32, 5, 375969.00),
(32, 6, 383391.00),
(32, 7, 390963.00),
(32, 8, 398686.00);

-- Salary Grade 33 (Only 2 steps)
INSERT INTO salary_grades (grade, step, monthly_salary) VALUES
(33, 1, 438844.00),
(33, 2, 451713.00);

-- ============================================
-- 3. POSITIONS TABLE
-- ============================================

CREATE TABLE IF NOT EXISTS positions (
    id SERIAL PRIMARY KEY,
    title VARCHAR(150) UNIQUE NOT NULL,
    salary_grade_id INTEGER NOT NULL REFERENCES salary_grades(id) ON DELETE RESTRICT,
    department VARCHAR(100),
    education_requirement TEXT,
    eligibility_requirement TEXT,
    reports_to_position_id INTEGER REFERENCES positions(id) ON DELETE SET NULL,
    position_level VARCHAR(20) CHECK (position_level IN ('Entry', 'Mid', 'Senior', 'Executive')),
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_positions_salary_grade ON positions(salary_grade_id);
CREATE INDEX IF NOT EXISTS idx_positions_department ON positions(department);
CREATE INDEX IF NOT EXISTS idx_positions_active ON positions(is_active);
CREATE INDEX IF NOT EXISTS idx_positions_reports_to ON positions(reports_to_position_id);

-- ============================================
-- 4. MIGRATION LOG TABLE
-- ============================================

CREATE TABLE IF NOT EXISTS migration_log (
    id SERIAL PRIMARY KEY,
    emp_id VARCHAR(20) REFERENCES employees(emp_id) ON DELETE CASCADE,
    original_salary NUMERIC(12, 2),
    assigned_grade INTEGER,
    assigned_step INTEGER,
    new_salary NUMERIC(12, 2),
    salary_difference NUMERIC(12, 2),
    position_title VARCHAR(150),
    migration_date TIMESTAMPTZ DEFAULT NOW(),
    migration_status VARCHAR(20) DEFAULT 'Success',
    notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_migration_log_emp ON migration_log(emp_id);
CREATE INDEX IF NOT EXISTS idx_migration_log_date ON migration_log(migration_date);

-- ============================================
-- 5. UPDATE EMPLOYEES TABLE WITH SALARY GRADE COLUMNS
-- ============================================

-- Add new columns to employees table for salary grade system
ALTER TABLE employees 
    ADD COLUMN IF NOT EXISTS position_id INTEGER REFERENCES positions(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS step INTEGER DEFAULT 1 CHECK (step >= 1 AND step <= 8),
    ADD COLUMN IF NOT EXISTS salary_grade_id INTEGER REFERENCES salary_grades(id) ON DELETE RESTRICT;

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_employees_position ON employees(position_id);
CREATE INDEX IF NOT EXISTS idx_employees_salary_grade ON employees(salary_grade_id);
CREATE INDEX IF NOT EXISTS idx_employees_step ON employees(step);

-- Note: The existing salary column is preserved for backward compatibility

-- ============================================
-- 6. UPDATE PROMOTION_REQUIREMENTS TABLE WITH POSITION REFERENCES
-- ============================================

-- Add new columns to promotion_requirements table for position-based promotion tracks
ALTER TABLE promotion_requirements
    ADD COLUMN IF NOT EXISTS from_position_id INTEGER REFERENCES positions(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS to_position_id INTEGER REFERENCES positions(id) ON DELETE CASCADE;

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_promotion_req_from_pos ON promotion_requirements(from_position_id);
CREATE INDEX IF NOT EXISTS idx_promotion_req_to_pos ON promotion_requirements(to_position_id);

-- Note: Legacy columns (from_position, target_position) are preserved for backward compatibility

-- ============================================
-- 7. DATA MIGRATION - CREATE POSITIONS FROM EXISTING EMPLOYEE DATA
-- ============================================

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
ON CONFLICT (title) DO NOTHING;

-- Log the positions created
DO $
DECLARE
    positions_created INTEGER;
BEGIN
    SELECT COUNT(*) INTO positions_created FROM positions;
    RAISE NOTICE 'SUCCESS: Created % positions from existing employee data', positions_created;
END $;

-- ============================================
-- 8. DATA MIGRATION - ASSIGN EMPLOYEES TO POSITIONS AND SALARY GRADES
-- ============================================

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
  AND e.salary IS NOT NULL;

-- Log the employee assignments
DO $
DECLARE
    employees_assigned INTEGER;
BEGIN
    SELECT COUNT(*) INTO employees_assigned 
    FROM employees 
    WHERE position_id IS NOT NULL;
    RAISE NOTICE 'SUCCESS: Assigned % employees to positions with salary grades and steps', employees_assigned;
END $;

-- ============================================
-- 9. MIGRATION LOGGING
-- ============================================

-- For each migrated employee, insert record into migration_log table
-- Log: emp_id, original_salary, assigned_grade, assigned_step, new_salary, salary_difference
-- Calculate migration_status: 'Success' if diff < 100, 'Warning' if diff < 1000, 'Error' if diff >= 1000
-- Add notes for salary differences >= 100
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
        ELSE NULL
    END as notes
FROM employees e
JOIN positions p ON e.position_id = p.id
JOIN salary_grades sg ON e.salary_grade_id = sg.id
WHERE e.position_id IS NOT NULL 
  AND e.salary_grade_id IS NOT NULL
  AND e.salary IS NOT NULL;

-- Log migration statistics
DO $
DECLARE
    total_logged INTEGER;
    success_count INTEGER;
    warning_count INTEGER;
    error_count INTEGER;
BEGIN
    SELECT COUNT(*) INTO total_logged FROM migration_log;
    SELECT COUNT(*) INTO success_count FROM migration_log WHERE migration_status = 'Success';
    SELECT COUNT(*) INTO warning_count FROM migration_log WHERE migration_status = 'Warning';
    SELECT COUNT(*) INTO error_count FROM migration_log WHERE migration_status = 'Error';
    
    RAISE NOTICE 'SUCCESS: Logged % employee migrations', total_logged;
    RAISE NOTICE '  - Success (diff < ₱100): %', success_count;
    RAISE NOTICE '  - Warning (diff < ₱1000): %', warning_count;
    RAISE NOTICE '  - Error (diff >= ₱1000): %', error_count;
END $;

-- ============================================
-- 10. PROMOTION REQUIREMENTS MIGRATION
-- ============================================

-- Update promotion_requirements table to populate from_position_id and to_position_id
-- Match from_position and target_position text fields to positions.title
UPDATE promotion_requirements pr
SET 
    from_position_id = (SELECT id FROM positions WHERE title = pr.from_position LIMIT 1),
    to_position_id = (SELECT id FROM positions WHERE title = pr.target_position LIMIT 1)
WHERE pr.from_position IS NOT NULL 
  AND pr.target_position IS NOT NULL;

-- Log promotion requirements migration statistics
DO $
DECLARE
    total_requirements INTEGER;
    migrated_requirements INTEGER;
    unmigrated_requirements INTEGER;
BEGIN
    SELECT COUNT(*) INTO total_requirements FROM promotion_requirements;
    SELECT COUNT(*) INTO migrated_requirements 
    FROM promotion_requirements 
    WHERE from_position_id IS NOT NULL AND to_position_id IS NOT NULL;
    SELECT COUNT(*) INTO unmigrated_requirements 
    FROM promotion_requirements 
    WHERE from_position_id IS NULL OR to_position_id IS NULL;
    
    RAISE NOTICE 'SUCCESS: Migrated % of % promotion requirements to position-based system', 
        migrated_requirements, total_requirements;
    
    IF unmigrated_requirements > 0 THEN
        RAISE WARNING 'WARNING: % promotion requirements could not be migrated (position titles not found)', 
            unmigrated_requirements;
    END IF;
END $;

-- Log any promotion requirements that couldn't be migrated (NULL position IDs)
DO $
DECLARE
    unmigrated_record RECORD;
    unmigrated_count INTEGER := 0;
BEGIN
    FOR unmigrated_record IN 
        SELECT req_id, from_position, target_position 
        FROM promotion_requirements 
        WHERE from_position_id IS NULL OR to_position_id IS NULL
    LOOP
        unmigrated_count := unmigrated_count + 1;
        RAISE WARNING 'Unmigrated promotion requirement: req_id=%, from_position=%, target_position=%', 
            unmigrated_record.req_id, 
            unmigrated_record.from_position, 
            unmigrated_record.target_position;
    END LOOP;
    
    IF unmigrated_count = 0 THEN
        RAISE NOTICE 'All promotion requirements successfully migrated to position-based system';
    END IF;
END $;

-- ============================================
-- 11. VERIFICATION
-- ============================================

-- Verify all 258 salary grade records were created
-- (32 grades × 8 steps + 1 grade × 2 steps = 256 + 2 = 258)
DO $$
DECLARE
    record_count INTEGER;
    sg33_count INTEGER;
BEGIN
    SELECT COUNT(*) INTO record_count FROM salary_grades;
    SELECT COUNT(*) INTO sg33_count FROM salary_grades WHERE grade = 33;
    
    IF record_count = 258 AND sg33_count = 2 THEN
        RAISE NOTICE 'SUCCESS: All 258 salary grade records created (32 grades × 8 steps + SG 33 × 2 steps)';
    ELSE
        RAISE EXCEPTION 'ERROR: Expected 258 records with 2 for SG 33, but found % total records and % for SG 33', record_count, sg33_count;
    END IF;
END $$;

-- Verify positions table was created
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'positions') THEN
        RAISE NOTICE 'SUCCESS: Positions table created successfully';
    ELSE
        RAISE EXCEPTION 'ERROR: Positions table was not created';
    END IF;
END $$;

-- Verify migration_log table was created
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'migration_log') THEN
        RAISE NOTICE 'SUCCESS: Migration log table created successfully';
    ELSE
        RAISE EXCEPTION 'ERROR: Migration log table was not created';
    END IF;
END $$;

-- Verify employees table columns were added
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
    
    IF position_id_exists AND step_exists AND salary_grade_id_exists THEN
        RAISE NOTICE 'SUCCESS: Employees table updated with salary grade columns (position_id, step, salary_grade_id)';
    ELSE
        RAISE EXCEPTION 'ERROR: Employees table columns not added correctly. position_id: %, step: %, salary_grade_id: %', 
            position_id_exists, step_exists, salary_grade_id_exists;
    END IF;
END $;

-- Verify promotion_requirements table columns were added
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
    
    IF from_position_id_exists AND to_position_id_exists THEN
        RAISE NOTICE 'SUCCESS: Promotion requirements table updated with position references (from_position_id, to_position_id)';
    ELSE
        RAISE EXCEPTION 'ERROR: Promotion requirements table columns not added correctly. from_position_id: %, to_position_id: %', 
            from_position_id_exists, to_position_id_exists;
    END IF;
END $;

-- ============================================
-- 12. COMPREHENSIVE MIGRATION VERIFICATION
-- ============================================

-- Display comprehensive migration summary
RAISE NOTICE '';
RAISE NOTICE '========================================';
RAISE NOTICE 'MIGRATION VERIFICATION SUMMARY';
RAISE NOTICE '========================================';
RAISE NOTICE '';

-- Count employees migrated (WHERE position_id IS NOT NULL)
DO $
DECLARE
    employees_migrated INTEGER;
    total_employees INTEGER;
    migration_percentage NUMERIC(5,2);
BEGIN
    SELECT COUNT(*) INTO total_employees FROM employees WHERE salary IS NOT NULL;
    SELECT COUNT(*) INTO employees_migrated FROM employees WHERE position_id IS NOT NULL;
    
    IF total_employees > 0 THEN
        migration_percentage := (employees_migrated::NUMERIC / total_employees::NUMERIC) * 100;
    ELSE
        migration_percentage := 0;
    END IF;
    
    RAISE NOTICE 'Employees Migrated: % of % (%.2f%%)', 
        employees_migrated, total_employees, migration_percentage;
    
    IF employees_migrated = 0 THEN
        RAISE WARNING 'WARNING: No employees were migrated to the salary grade system';
    ELSIF migration_percentage < 100 THEN
        RAISE WARNING 'WARNING: Not all employees were migrated (%.2f%% complete)', migration_percentage;
    END IF;
END $;

-- Count positions created
DO $
DECLARE
    positions_created INTEGER;
BEGIN
    SELECT COUNT(*) INTO positions_created FROM positions;
    RAISE NOTICE 'Positions Created: %', positions_created;
    
    IF positions_created = 0 THEN
        RAISE WARNING 'WARNING: No positions were created from employee data';
    END IF;
END $;

-- Count migration log entries
DO $
DECLARE
    log_entries INTEGER;
    success_entries INTEGER;
    warning_entries INTEGER;
    error_entries INTEGER;
BEGIN
    SELECT COUNT(*) INTO log_entries FROM migration_log;
    SELECT COUNT(*) INTO success_entries FROM migration_log WHERE migration_status = 'Success';
    SELECT COUNT(*) INTO warning_entries FROM migration_log WHERE migration_status = 'Warning';
    SELECT COUNT(*) INTO error_entries FROM migration_log WHERE migration_status = 'Error';
    
    RAISE NOTICE 'Migration Log Entries: %', log_entries;
    RAISE NOTICE '  - Success: % (salary difference < ₱100)', success_entries;
    RAISE NOTICE '  - Warning: % (salary difference < ₱1000)', warning_entries;
    RAISE NOTICE '  - Error: % (salary difference >= ₱1000)', error_entries;
    
    IF log_entries = 0 THEN
        RAISE WARNING 'WARNING: No migration log entries were created';
    END IF;
END $;

-- Display salary grade distribution
DO $
DECLARE
    grade_record RECORD;
    total_employees INTEGER;
BEGIN
    SELECT COUNT(*) INTO total_employees FROM employees WHERE position_id IS NOT NULL;
    
    IF total_employees > 0 THEN
        RAISE NOTICE '';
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
        RAISE NOTICE '';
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
    END IF;
END $;

-- Display top 10 positions by employee count
DO $
DECLARE
    position_record RECORD;
    position_count INTEGER := 0;
BEGIN
    SELECT COUNT(*) INTO position_count FROM positions;
    
    IF position_count > 0 THEN
        RAISE NOTICE '';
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
        ROUND(MAX(salary_difference), 2)
    INTO avg_diff, min_diff, max_diff
    FROM migration_log;
    
    SELECT 
        COALESCE(SUM(salary_difference), 0),
        COUNT(*)
    INTO total_increase, increase_count
    FROM migration_log
    WHERE salary_difference > 0;
    
    SELECT 
        COALESCE(ABS(SUM(salary_difference)), 0),
        COUNT(*)
    INTO total_decrease, decrease_count
    FROM migration_log
    WHERE salary_difference < 0;
    
    RAISE NOTICE '';
    RAISE NOTICE 'Salary Difference Statistics:';
    RAISE NOTICE '  Average Difference: ₱%', avg_diff;
    RAISE NOTICE '  Minimum Difference: ₱%', min_diff;
    RAISE NOTICE '  Maximum Difference: ₱%', max_diff;
    RAISE NOTICE '  Total Increases: ₱% (% employees)', total_increase, increase_count;
    RAISE NOTICE '  Total Decreases: ₱% (% employees)', total_decrease, decrease_count;
END $;

-- Display promotion requirements migration status
DO $
DECLARE
    total_requirements INTEGER;
    migrated_requirements INTEGER;
    unmigrated_requirements INTEGER;
BEGIN
    SELECT COUNT(*) INTO total_requirements FROM promotion_requirements;
    SELECT COUNT(*) INTO migrated_requirements 
    FROM promotion_requirements 
    WHERE from_position_id IS NOT NULL AND to_position_id IS NOT NULL;
    SELECT COUNT(*) INTO unmigrated_requirements 
    FROM promotion_requirements 
    WHERE from_position_id IS NULL OR to_position_id IS NULL;
    
    RAISE NOTICE '';
    RAISE NOTICE 'Promotion Requirements Migration:';
    RAISE NOTICE '  Total Requirements: %', total_requirements;
    RAISE NOTICE '  Successfully Migrated: %', migrated_requirements;
    RAISE NOTICE '  Failed to Migrate: %', unmigrated_requirements;
END $;

-- Final verification summary
DO $
DECLARE
    salary_grades_count INTEGER;
    positions_count INTEGER;
    employees_migrated INTEGER;
    migration_logs_count INTEGER;
    all_checks_passed BOOLEAN := TRUE;
BEGIN
    SELECT COUNT(*) INTO salary_grades_count FROM salary_grades;
    SELECT COUNT(*) INTO positions_count FROM positions;
    SELECT COUNT(*) INTO employees_migrated FROM employees WHERE position_id IS NOT NULL;
    SELECT COUNT(*) INTO migration_logs_count FROM migration_log;
    
    RAISE NOTICE '';
    RAISE NOTICE '========================================';
    RAISE NOTICE 'FINAL VERIFICATION RESULTS';
    RAISE NOTICE '========================================';
    
    -- Check salary grades
    IF salary_grades_count = 258 THEN
        RAISE NOTICE '✓ Salary Grades: % records (PASS)', salary_grades_count;
    ELSE
        RAISE WARNING '✗ Salary Grades: % records (EXPECTED 258)', salary_grades_count;
        all_checks_passed := FALSE;
    END IF;
    
    -- Check positions
    IF positions_count > 0 THEN
        RAISE NOTICE '✓ Positions: % records (PASS)', positions_count;
    ELSE
        RAISE WARNING '✗ Positions: % records (FAIL - Expected > 0)', positions_count;
        all_checks_passed := FALSE;
    END IF;
    
    -- Check employees migrated
    IF employees_migrated > 0 THEN
        RAISE NOTICE '✓ Employees Migrated: % records (PASS)', employees_migrated;
    ELSE
        RAISE WARNING '✗ Employees Migrated: % records (FAIL - Expected > 0)', employees_migrated;
        all_checks_passed := FALSE;
    END IF;
    
    -- Check migration logs
    IF migration_logs_count > 0 THEN
        RAISE NOTICE '✓ Migration Logs: % records (PASS)', migration_logs_count;
    ELSE
        RAISE WARNING '✗ Migration Logs: % records (FAIL - Expected > 0)', migration_logs_count;
        all_checks_passed := FALSE;
    END IF;
    
    RAISE NOTICE '';
    IF all_checks_passed THEN
        RAISE NOTICE '========================================';
        RAISE NOTICE '✓ MIGRATION COMPLETED SUCCESSFULLY';
        RAISE NOTICE '========================================';
    ELSE
        RAISE WARNING '========================================';
        RAISE WARNING '⚠ MIGRATION COMPLETED WITH WARNINGS';
        RAISE WARNING '========================================';
    END IF;
    RAISE NOTICE '';
END $;

COMMIT;
