-- Item codes identify positions; printed casual item numbers can repeat.
LOCK TABLE departments, divisions, sub_units, plantilla_positions, employees
  IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE plantilla_positions DROP CONSTRAINT IF EXISTS plantilla_positions_item_number_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_plantilla_item_code
  ON plantilla_positions(item_code) WHERE item_code IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_plantilla_uncoded_item_number
  ON plantilla_positions(item_number) WHERE item_code IS NULL;

UPDATE divisions SET name = 'Special Projects Division'
WHERE code = 'SAG-SPD' AND name = 'Special Projects & Investigation Division';

DO $$
DECLARE
  old_division integer;
  new_division integer;
  new_department integer;
BEGIN
  SELECT v.id INTO old_division FROM divisions v JOIN departments d ON d.id = v.department_id
  WHERE v.code = 'FAD-PPD' AND d.name = 'Finance and Administration Department'
    AND v.archived_at IS NULL;
  IF old_division IS NULL THEN RETURN; END IF;
  SELECT v.id, d.id INTO STRICT new_division, new_department
  FROM divisions v JOIN departments d ON d.id = v.department_id
  WHERE v.code = 'RDD-PPD' AND d.name = 'Research and Development Department'
    AND v.archived_at IS NULL AND v.is_active;
  IF EXISTS (SELECT 1 FROM sub_units WHERE division_id = old_division) THEN
    RAISE EXCEPTION 'Review Policies and Plans sub-unit assignments before reparenting.';
  END IF;
  UPDATE plantilla_positions SET plantilla_department_id = new_department,
    plantilla_division_id = new_division
  WHERE plantilla_division_id = old_division;
  UPDATE employees SET official_department_id = new_department, official_division_id = new_division
  WHERE official_division_id = old_division;
  UPDATE employees SET deployed_department_id = new_department, deployed_division_id = new_division,
    department = 'Research and Development Department'
  WHERE deployed_division_id = old_division;
  UPDATE divisions SET is_active = FALSE, archived_at = NOW(), archived_by = 'PLANTILLA-REFERENCE'
  WHERE id = old_division;
END $$;
