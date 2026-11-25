DO $$
BEGIN
  IF current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION 'enforce-org-integrity.sql requires PostgreSQL 17 or newer';
  END IF;
END $$;

LOCK TABLE employees, plantilla_positions, divisions, sub_units IN SHARE ROW EXCLUSIVE MODE;

CREATE OR REPLACE FUNCTION org_validate_location(dept integer, div integer, sub integer)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF dept IS NOT NULL AND NOT EXISTS (SELECT 1 FROM departments WHERE id = dept) THEN
    RAISE EXCEPTION 'Department does not exist' USING ERRCODE = '23503';
  END IF;
  IF div IS NOT NULL AND NOT EXISTS (SELECT 1 FROM divisions WHERE id = div AND department_id = dept) THEN
    RAISE EXCEPTION 'Division does not belong to the selected department' USING ERRCODE = '23514';
  END IF;
  IF sub IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM sub_units WHERE id = sub AND department_id = dept AND division_id IS NOT DISTINCT FROM div
  ) THEN
    RAISE EXCEPTION 'Sub unit does not belong to the selected office' USING ERRCODE = '23514';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION org_sync_employee()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  seat plantilla_positions%ROWTYPE;
  grade_id integer;
  type_name text;
BEGIN
  IF upper(coalesce(NEW.status, '')) = 'INACTIVE' THEN
    NEW.plantilla_id := NULL;
  END IF;
  IF NEW.plantilla_id IS NOT NULL THEN
    SELECT * INTO seat FROM plantilla_positions WHERE id = NEW.plantilla_id FOR UPDATE;
    IF NOT FOUND OR NOT seat.is_active THEN
      RAISE EXCEPTION 'Plantilla item does not exist or is inactive' USING ERRCODE = '23514';
    END IF;
    NEW.step := coalesce(NEW.step, 1);
    IF NEW.step < 1 OR NEW.step > (CASE WHEN seat.salary_grade = 33 THEN 2 ELSE 8 END) THEN
      RAISE EXCEPTION 'Invalid salary step for plantilla item' USING ERRCODE = '23514';
    END IF;
    SELECT id INTO grade_id FROM salary_grades WHERE grade = seat.salary_grade AND step = NEW.step;
    IF grade_id IS NULL THEN
      RAISE EXCEPTION 'Salary grade and step are not configured' USING ERRCODE = '23514';
    END IF;
    SELECT name INTO type_name FROM employment_types
      WHERE upper(regexp_replace(name, '[ -]', '', 'g')) = upper(regexp_replace(seat.appointment_status, '[ -]', '', 'g'));
    IF type_name IS NULL THEN
      RAISE EXCEPTION 'Appointment status has no employment type mapping' USING ERRCODE = '23514';
    END IF;
    NEW.official_department_id := seat.plantilla_department_id;
    NEW.official_division_id := seat.plantilla_division_id;
    NEW.position := seat.position_title;
    NEW.position_id := NULL;
    NEW.salary_grade_id := grade_id;
    NEW.employee_type := type_name;
  ELSE
    NEW.official_department_id := NULL;
    NEW.official_division_id := NULL;
  END IF;
  PERFORM org_validate_location(NEW.deployed_department_id, NEW.deployed_division_id, NEW.deployed_sub_unit_id);
  IF NEW.deployed_department_id IS NOT NULL THEN
    SELECT name INTO NEW.department FROM departments WHERE id = NEW.deployed_department_id;
  ELSIF TG_OP = 'UPDATE' AND OLD.deployed_department_id IS NOT NULL THEN
    NEW.department := NULL;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION org_sync_occupancy()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  ids integer[] := ARRAY[]::integer[];
BEGIN
  IF TG_OP <> 'INSERT' THEN ids := array_append(ids, OLD.plantilla_id); END IF;
  IF TG_OP <> 'DELETE' THEN ids := array_append(ids, NEW.plantilla_id); END IF;
  PERFORM id FROM plantilla_positions WHERE id = ANY(ids) ORDER BY id FOR UPDATE;
  UPDATE plantilla_positions p SET occupancy_status = CASE
    WHEN EXISTS (SELECT 1 FROM employees e WHERE e.plantilla_id = p.id) THEN 'FILLED' ELSE 'VACANT' END,
    updated_at = NOW()
    WHERE p.id = ANY(ids);
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION org_validate_plantilla()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM org_validate_location(NEW.plantilla_department_id, NEW.plantilla_division_id, NEW.plantilla_sub_unit_id);
  IF NOT NEW.is_active AND EXISTS (SELECT 1 FROM employees WHERE plantilla_id = NEW.id) THEN
    RAISE EXCEPTION 'Vacate the plantilla item before deactivating it' USING ERRCODE = '23514';
  END IF;
  NEW.occupancy_status := CASE WHEN EXISTS (SELECT 1 FROM employees WHERE plantilla_id = NEW.id)
    THEN 'FILLED' ELSE 'VACANT' END;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION org_refresh_occupant()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE employees SET plantilla_id = NEW.id, updated_at = NOW() WHERE plantilla_id = NEW.id;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION org_guard_plantilla_delete()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM employees WHERE plantilla_id = OLD.id) THEN
    RAISE EXCEPTION 'Vacate the plantilla item before deleting it' USING ERRCODE = '23503';
  END IF;
  RETURN OLD;
END $$;
CREATE OR REPLACE TRIGGER org_plantilla_delete
BEFORE DELETE ON plantilla_positions FOR EACH ROW EXECUTE FUNCTION org_guard_plantilla_delete();

CREATE OR REPLACE FUNCTION org_guard_sub_unit_move()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM employees WHERE deployed_sub_unit_id = OLD.id AND
    (deployed_department_id IS DISTINCT FROM NEW.department_id OR deployed_division_id IS DISTINCT FROM NEW.division_id))
    OR EXISTS (SELECT 1 FROM plantilla_positions WHERE plantilla_sub_unit_id = OLD.id AND
    (plantilla_department_id IS DISTINCT FROM NEW.department_id OR plantilla_division_id IS DISTINCT FROM NEW.division_id)) THEN
    RAISE EXCEPTION 'Reassign linked employees and plantilla items before moving this sub unit' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER org_sub_unit_move
BEFORE UPDATE OF department_id, division_id ON sub_units FOR EACH ROW EXECUTE FUNCTION org_guard_sub_unit_move();

CREATE OR REPLACE TRIGGER org_employee_before
BEFORE INSERT OR UPDATE ON employees FOR EACH ROW EXECUTE FUNCTION org_sync_employee();
CREATE OR REPLACE TRIGGER org_employee_after
AFTER INSERT OR UPDATE OR DELETE ON employees FOR EACH ROW EXECUTE FUNCTION org_sync_occupancy();
CREATE OR REPLACE TRIGGER org_plantilla_before
BEFORE INSERT OR UPDATE ON plantilla_positions FOR EACH ROW EXECUTE FUNCTION org_validate_plantilla();
CREATE OR REPLACE TRIGGER org_plantilla_after
AFTER UPDATE OF position_title, salary_grade, appointment_status, plantilla_department_id, plantilla_division_id ON plantilla_positions
FOR EACH ROW WHEN (
  (OLD.position_title, OLD.salary_grade, OLD.appointment_status, OLD.plantilla_department_id, OLD.plantilla_division_id)
  IS DISTINCT FROM
  (NEW.position_title, NEW.salary_grade, NEW.appointment_status, NEW.plantilla_department_id, NEW.plantilla_division_id)
) EXECUTE FUNCTION org_refresh_occupant();

UPDATE employees SET plantilla_id = plantilla_id;
CREATE UNIQUE INDEX IF NOT EXISTS uq_employee_plantilla ON employees(plantilla_id) WHERE plantilla_id IS NOT NULL;
UPDATE plantilla_positions SET occupancy_status = occupancy_status;

CREATE UNIQUE INDEX IF NOT EXISTS uq_division_department ON divisions(id, department_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sub_unit_department ON sub_units(id, department_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sub_unit_division ON sub_units(id, division_id);
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('sub_units', 'fk_sub_unit_office', 'FOREIGN KEY (division_id, department_id) REFERENCES divisions(id, department_id)'),
    ('plantilla_positions', 'fk_plantilla_office', 'FOREIGN KEY (plantilla_division_id, plantilla_department_id) REFERENCES divisions(id, department_id)'),
    ('plantilla_positions', 'fk_plantilla_sub_department', 'FOREIGN KEY (plantilla_sub_unit_id, plantilla_department_id) REFERENCES sub_units(id, department_id)'),
    ('plantilla_positions', 'fk_plantilla_sub_division', 'FOREIGN KEY (plantilla_sub_unit_id, plantilla_division_id) REFERENCES sub_units(id, division_id)'),
    ('employees', 'fk_employee_deployment_office', 'FOREIGN KEY (deployed_division_id, deployed_department_id) REFERENCES divisions(id, department_id)'),
    ('employees', 'fk_employee_deployment_sub_department', 'FOREIGN KEY (deployed_sub_unit_id, deployed_department_id) REFERENCES sub_units(id, department_id)'),
    ('employees', 'fk_employee_deployment_sub_division', 'FOREIGN KEY (deployed_sub_unit_id, deployed_division_id) REFERENCES sub_units(id, division_id)'),
    ('sub_units', 'chk_sub_unit_label', 'CHECK (name ~ ''^Sub Unit [1-9][0-9]*$'' AND nullif(trim(description), '''') IS NOT NULL)')
  ) AS defs(tbl, name, definition) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = c.tbl::regclass AND conname = c.name) THEN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I %s', c.tbl, c.name, c.definition);
    END IF;
  END LOOP;
END $$;

ALTER TABLE sub_units ADD COLUMN IF NOT EXISTS display_name text
  GENERATED ALWAYS AS (name || ' - ' || description) STORED;
ALTER TABLE employees ALTER COLUMN is_detached_deployment SET EXPRESSION AS (
  plantilla_id IS NOT NULL
  AND official_department_id IS NOT NULL
  AND deployed_department_id IS NOT NULL
  AND (official_department_id <> deployed_department_id
       OR official_division_id IS DISTINCT FROM deployed_division_id)
);

CREATE OR REPLACE FUNCTION org_valid_pds_shape(value jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE k text;
BEGIN
  IF value IS NULL THEN RETURN true; END IF;
  IF jsonb_typeof(value) <> 'object' THEN RETURN false; END IF;
  FOREACH k IN ARRAY ARRAY['children','education','eligibility','work_experience','learning_development','voluntary_work','references'] LOOP
    IF value ? k AND value->k <> 'null'::jsonb THEN
      IF jsonb_typeof(value->k) <> 'array' THEN RETURN false; END IF;
      IF EXISTS (SELECT 1 FROM jsonb_array_elements(value->k) v WHERE jsonb_typeof(v) <> 'object') THEN RETURN false; END IF;
    END IF;
  END LOOP;
  FOREACH k IN ARRAY ARRAY['spouse','father','mother','government_id','residential_address','permanent_address','questions'] LOOP
    IF value ? k AND value->k <> 'null'::jsonb AND jsonb_typeof(value->k) <> 'object' THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END $$;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'employees'::regclass AND conname = 'chk_pds_structure') THEN
    ALTER TABLE employees ADD CONSTRAINT chk_pds_structure CHECK (org_valid_pds_shape(pds));
  END IF;
END $$;
