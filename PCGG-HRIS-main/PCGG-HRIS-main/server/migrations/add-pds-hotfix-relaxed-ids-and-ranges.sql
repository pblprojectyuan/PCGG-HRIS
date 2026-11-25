-- ============================================================
-- PDS HOTFIX — Relaxed UMID/PCN/telephone, Units Earned, Spouse/Mother
-- name extension, and fixed chronological range checks
-- ============================================================
-- Companion to add-pds-strict-validation.sql and
-- add-pds-hotfix-father-ext-and-hours.sql. The app layer
-- (server/utils/pdsValidation.js) is the primary enforcement point — these
-- DB-level checks remain as a last-resort guard for direct/bypassing API
-- calls.

-- ------------------------------------------------------------
-- 1. Relax UMID ID No. and telephone_no — no format is enforced for these
--    (UMID/PCN layouts vary, and PH landline area codes vary too much by
--    region to validate reliably). PhilSys (PCN) never had a constraint.
-- ------------------------------------------------------------
ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_pds_umid;
ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_pds_telephone;

-- ------------------------------------------------------------
-- 2. One-time data cleanup: reset any existing spouse/mother name
--    extension values that don't match the standard dropdown.
-- ------------------------------------------------------------
UPDATE employees
SET pds = jsonb_set(pds, '{spouse,name_extension}', '""')
WHERE pds #> '{spouse,name_extension}' IS NOT NULL
  AND pds->'spouse'->>'name_extension' NOT IN ('', 'Jr.', 'Sr.', 'I', 'II', 'III', 'IV', 'Other');

UPDATE employees
SET pds = jsonb_set(pds, '{mother,name_extension}', '""')
WHERE pds #> '{mother,name_extension}' IS NOT NULL
  AND pds->'mother'->>'name_extension' NOT IN ('', 'Jr.', 'Sr.', 'I', 'II', 'III', 'IV', 'Other');

-- ------------------------------------------------------------
-- 3. Name Extension dropdown — extend the fixed list to Spouse & Mother.
-- ------------------------------------------------------------
ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_pds_spouse_name_extension;
ALTER TABLE employees ADD CONSTRAINT chk_pds_spouse_name_extension CHECK (
  pds IS NULL OR pds #> '{spouse,name_extension}' IS NULL OR pds->'spouse'->>'name_extension' = '' OR
  pds->'spouse'->>'name_extension' IN ('Jr.', 'Sr.', 'I', 'II', 'III', 'IV', 'Other')
);

ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_pds_mother_name_extension;
ALTER TABLE employees ADD CONSTRAINT chk_pds_mother_name_extension CHECK (
  pds IS NULL OR pds #> '{mother,name_extension}' IS NULL OR pds->'mother'->>'name_extension' = '' OR
  pds->'mother'->>'name_extension' IN ('Jr.', 'Sr.', 'I', 'II', 'III', 'IV', 'Other')
);

-- ------------------------------------------------------------
-- 4. Extend the cross-field trigger:
--    - Educational Background: Units Earned must be numeric/decimal only.
--    - Work Experience: check BOTH from_date and to_date against DOB, and
--      to_date >= from_date (fixes the "1988 to 1898" reversed-range bug).
--    - Eligibility: license_validity >= DOB and >= exam_date.
--    CREATE OR REPLACE — the whole function body is restated since
--    Postgres has no "ALTER FUNCTION ... ADD" equivalent.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION validate_employee_pds() RETURNS TRIGGER AS $$
DECLARE
  v_dob   DATE;
  v_child JSONB;
  v_edu   JSONB;
  v_row   JSONB;
  v_date  DATE;
  v_from  DATE;
  v_to    DATE;
  v_hours NUMERIC;
  v_max_hours INTEGER;
BEGIN
  IF NEW.pds IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.pds ? 'date_of_birth' AND NEW.pds->>'date_of_birth' ~ '^\d{4}-\d{2}-\d{2}$' THEN
    v_dob := (NEW.pds->>'date_of_birth')::DATE;
  END IF;

  IF v_dob IS NOT NULL THEN
    -- Employment start date cannot precede date of birth.
    IF NEW.date_hired IS NOT NULL AND NEW.date_hired < v_dob THEN
      RAISE EXCEPTION 'date_hired (%) cannot precede the employee''s date_of_birth (%)', NEW.date_hired, v_dob;
    END IF;

    -- Item 23, Children: date_of_birth must be strictly after the parent's.
    IF NEW.pds ? 'children' THEN
      FOR v_child IN SELECT * FROM jsonb_array_elements(NEW.pds->'children')
      LOOP
        IF v_child ? 'date_of_birth' AND v_child->>'date_of_birth' ~ '^\d{4}-\d{2}-\d{2}$' THEN
          IF (v_child->>'date_of_birth')::DATE <= v_dob THEN
            RAISE EXCEPTION 'Child date_of_birth (%) must be after the employee''s date_of_birth (%)',
              v_child->>'date_of_birth', v_dob;
          END IF;
        END IF;
      END LOOP;
    END IF;

    -- Item 26, Educational Background: year range, grad year, and Units Earned.
    IF NEW.pds ? 'education' THEN
      FOR v_edu IN SELECT * FROM jsonb_array_elements(NEW.pds->'education')
      LOOP
        IF v_edu ? 'from_year' AND v_edu ? 'to_year'
           AND v_edu->>'from_year' ~ '^\d{4}$' AND v_edu->>'to_year' ~ '^\d{4}$'
           AND (v_edu->>'to_year')::int < (v_edu->>'from_year')::int THEN
          RAISE EXCEPTION 'Educational Background (%): "To" year (%) cannot precede "From" year (%)',
            v_edu->>'level', v_edu->>'to_year', v_edu->>'from_year';
        END IF;
        IF v_edu ? 'year_graduated' AND v_edu->>'year_graduated' ~ '^\d{4}$'
           AND (v_edu->>'year_graduated')::int < EXTRACT(YEAR FROM v_dob)::int THEN
          RAISE EXCEPTION 'Educational Background (%): year graduated (%) cannot precede employee''s birth year (%)',
            v_edu->>'level', v_edu->>'year_graduated', EXTRACT(YEAR FROM v_dob);
        END IF;
        IF v_edu ? 'units_earned' AND v_edu->>'units_earned' <> ''
           AND v_edu->>'units_earned' !~ '^\d+(\.\d+)?$' THEN
          RAISE EXCEPTION 'Educational Background (%): Units Earned (%) must be a non-negative number',
            v_edu->>'level', v_edu->>'units_earned';
        END IF;
      END LOOP;
    END IF;

    -- Item 27, Civil Service Eligibility: exam date + license validity.
    IF NEW.pds ? 'eligibility' THEN
      FOR v_row IN SELECT * FROM jsonb_array_elements(NEW.pds->'eligibility')
      LOOP
        IF v_row ? 'exam_date' AND v_row->>'exam_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'exam_date')::DATE < v_dob THEN
          RAISE EXCEPTION 'Eligibility exam date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'exam_date', v_dob;
        END IF;
        IF v_row ? 'license_validity' AND v_row->>'license_validity' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'license_validity')::DATE < v_dob THEN
          RAISE EXCEPTION 'Eligibility license validity date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'license_validity', v_dob;
        END IF;
        IF v_row ? 'exam_date' AND v_row ? 'license_validity'
           AND v_row->>'exam_date' ~ '^\d{4}-\d{2}-\d{2}$' AND v_row->>'license_validity' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'license_validity')::DATE < (v_row->>'exam_date')::DATE THEN
          RAISE EXCEPTION 'Eligibility license validity date (%) cannot precede the exam date (%)',
            v_row->>'license_validity', v_row->>'exam_date';
        END IF;
      END LOOP;
    END IF;

    -- Item 28, Work Experience: BOTH from_date and to_date vs. DOB, and
    -- to_date >= from_date (fixes reversed date-range bug).
    IF NEW.pds ? 'work_experience' THEN
      FOR v_row IN SELECT * FROM jsonb_array_elements(NEW.pds->'work_experience')
      LOOP
        IF v_row ? 'from_date' AND v_row->>'from_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'from_date')::DATE < v_dob THEN
          RAISE EXCEPTION 'Work Experience start date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'from_date', v_dob;
        END IF;
        IF v_row ? 'to_date' AND v_row->>'to_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'to_date')::DATE < v_dob THEN
          RAISE EXCEPTION 'Work Experience end date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'to_date', v_dob;
        END IF;
        IF v_row ? 'from_date' AND v_row ? 'to_date'
           AND v_row->>'from_date' ~ '^\d{4}-\d{2}-\d{2}$' AND v_row->>'to_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'to_date')::DATE < (v_row->>'from_date')::DATE THEN
          RAISE EXCEPTION 'Work Experience end date (%) cannot precede its start date (%)',
            v_row->>'to_date', v_row->>'from_date';
        END IF;
      END LOOP;
    END IF;

    -- Item 29, Learning & Development: dates + hours-vs-duration.
    IF NEW.pds ? 'learning_development' THEN
      FOR v_row IN SELECT * FROM jsonb_array_elements(NEW.pds->'learning_development')
      LOOP
        IF v_row ? 'from_date' AND v_row->>'from_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'from_date')::DATE < v_dob THEN
          RAISE EXCEPTION 'Learning & Development start date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'from_date', v_dob;
        END IF;
        IF v_row ? 'to_date' AND v_row->>'to_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'to_date')::DATE < v_dob THEN
          RAISE EXCEPTION 'Learning & Development end date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'to_date', v_dob;
        END IF;
        IF v_row ? 'from_date' AND v_row ? 'to_date' AND v_row ? 'num_hours'
           AND v_row->>'from_date' ~ '^\d{4}-\d{2}-\d{2}$' AND v_row->>'to_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND v_row->>'num_hours' ~ '^\d+(\.\d+)?$' THEN
          v_from := (v_row->>'from_date')::DATE;
          v_to := (v_row->>'to_date')::DATE;
          v_hours := (v_row->>'num_hours')::NUMERIC;
          IF v_to >= v_from THEN
            v_max_hours := ((v_to - v_from) + 1) * 24;
            IF v_hours <= 0 OR v_hours > v_max_hours THEN
              RAISE EXCEPTION 'invalid hours';
            END IF;
          END IF;
        END IF;
      END LOOP;
    END IF;

    -- Item 30, Voluntary Work: dates + hours-vs-duration.
    IF NEW.pds ? 'voluntary_work' THEN
      FOR v_row IN SELECT * FROM jsonb_array_elements(NEW.pds->'voluntary_work')
      LOOP
        IF v_row ? 'from_date' AND v_row->>'from_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'from_date')::DATE < v_dob THEN
          RAISE EXCEPTION 'Voluntary Work start date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'from_date', v_dob;
        END IF;
        IF v_row ? 'to_date' AND v_row->>'to_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'to_date')::DATE < v_dob THEN
          RAISE EXCEPTION 'Voluntary Work end date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'to_date', v_dob;
        END IF;
        IF v_row ? 'from_date' AND v_row ? 'to_date' AND v_row ? 'num_hours'
           AND v_row->>'from_date' ~ '^\d{4}-\d{2}-\d{2}$' AND v_row->>'to_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND v_row->>'num_hours' ~ '^\d+(\.\d+)?$' THEN
          v_from := (v_row->>'from_date')::DATE;
          v_to := (v_row->>'to_date')::DATE;
          v_hours := (v_row->>'num_hours')::NUMERIC;
          IF v_to >= v_from THEN
            v_max_hours := ((v_to - v_from) + 1) * 24;
            IF v_hours <= 0 OR v_hours > v_max_hours THEN
              RAISE EXCEPTION 'invalid hours';
            END IF;
          END IF;
        END IF;
      END LOOP;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_validate_employee_pds ON employees;
CREATE TRIGGER trg_validate_employee_pds
  BEFORE INSERT OR UPDATE OF pds, date_hired ON employees
  FOR EACH ROW EXECUTE FUNCTION validate_employee_pds();
