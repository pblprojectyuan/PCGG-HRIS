-- Attendance statuses get a stable code and a display order, like employment types.
ALTER TABLE attendance_statuses ADD COLUMN IF NOT EXISTS code VARCHAR(40);
ALTER TABLE attendance_statuses ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

-- Code: upper-case name with runs of other characters turned into underscores (fixed once set).
UPDATE attendance_statuses
   SET code = TRIM(BOTH '_' FROM REGEXP_REPLACE(UPPER(name), '[^A-Z0-9]+', '_', 'g'))
 WHERE code IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_statuses_code ON attendance_statuses (code);

-- The five standard statuses keep their familiar order; anything HR added follows by creation.
UPDATE attendance_statuses SET sort_order = CASE name
    WHEN 'Present' THEN 1
    WHEN 'Absent' THEN 2
    WHEN 'Work From Home' THEN 3
    WHEN 'Leave' THEN 4
    WHEN 'Official Business' THEN 5
    ELSE sort_order END
 WHERE is_system = TRUE AND sort_order = 0;
UPDATE attendance_statuses SET sort_order = 100 + id WHERE is_system = FALSE AND sort_order = 0;
