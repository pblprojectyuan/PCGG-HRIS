-- ============================================================
-- Seat employees on generated plantilla items
--
-- The legacy `positions` table is being phased out in favour of
-- plantilla_positions, but 23 employees still reference it via
-- employees.position_id. This migration creates one plantilla item
-- per such employee (a plantilla item is a single seat, so each
-- employee gets their own item — matching how a real CSC plantilla
-- works), copies the legacy position's title / salary grade /
-- appointment status onto it, then seats the employee:
--
--   employees.plantilla_id          -> new item
--   employees.official_*            -> item's dept/division
--   employees.position              -> item's official title
--   employees.position_id           -> NULL (legacy link retired)
--
-- employees.salary_grade_id is left untouched — it points at
-- salary_grades (SG + step), not at positions, so pay data is
-- unaffected by the legacy table going away.
--
-- Idempotent: employees already seated (plantilla_id IS NOT NULL)
-- are skipped, so re-runs create no duplicates.
-- ============================================================

-- 1. Create one FILLED plantilla item per unseated employee who
--    still holds a legacy position_id. Item numbers are derived
--    from the employee id ('PL-PCGG-2024-002', ...) which keeps the
--    insert deterministic and collision-free on re-runs.
WITH seat AS (
  SELECT e.emp_id,
         p.title                                      AS position_title,
         sg.grade                                     AS salary_grade,
         d.id                                         AS dept_id,
         e.deployed_division_id                       AS div_id,
         CASE UPPER(TRIM(et.name))
           WHEN 'PERMANENT'    THEN 'PERMANENT'
           WHEN 'CO-TERMINUS'  THEN 'CO-TERMINUS'
           WHEN 'COTERMINUS'   THEN 'CO-TERMINUS'
           WHEN 'CO TERMINUS'  THEN 'CO-TERMINUS'
           WHEN 'CONTRACTUAL'  THEN 'CONTRACTUAL'
           WHEN 'CASUAL'       THEN 'CASUAL'
           ELSE 'PERMANENT'
         END                                          AS appt
  FROM employees e
  JOIN positions p            ON p.id  = e.position_id
  LEFT JOIN salary_grades sg  ON sg.id = p.salary_grade_id
  LEFT JOIN employment_types et ON et.id = p.employment_type_id
  LEFT JOIN departments d     ON d.name = e.department
  WHERE e.plantilla_id IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM plantilla_positions pp
      WHERE pp.item_number = 'PL-' || e.emp_id
    )
)
INSERT INTO plantilla_positions
  (item_number, item_code, position_title, salary_grade,
   appointment_status, plantilla_department_id, plantilla_division_id,
   occupancy_status)
SELECT 'PL-' || emp_id,
       UPPER(LEFT(regexp_replace(position_title, '[^A-Za-z]', '', 'g'), 4))
         || '-' || RIGHT(emp_id, 3),
       position_title,
       COALESCE(salary_grade, 1),
       appt,
       dept_id,
       div_id,
       'FILLED'
FROM seat;

-- 2. Seat each employee on their freshly created item.
UPDATE employees e
SET plantilla_id            = pp.id,
    official_department_id  = pp.plantilla_department_id,
    official_division_id    = pp.plantilla_division_id,
    position                = pp.position_title,
    position_id             = NULL,
    updated_at              = NOW()
FROM plantilla_positions pp
WHERE pp.item_number = 'PL-' || e.emp_id
  AND e.plantilla_id IS NULL;
