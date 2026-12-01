-- ============================================================
-- PDS (CS FORM NO. 212) STRICT VALIDATION
-- ============================================================
-- The Personal Data Sheet lives entirely inside the `employees.pds` JSONB
-- column (see server/init-tables.js — there is no separate `pds`/`children`/
-- `education` relational table in this schema). Because of that, "database
-- constraints" for PDS fields are implemented as:
--   1. CHECK constraints that read specific keys out of the JSONB blob
--      (simple format/range rules — Items 1, 7, 10-15, citizenship, phones).
--   2. A BEFORE INSERT/UPDATE trigger for rules that need to compare two
--      dates against each other (children vs. employee DOB, education
--      ranges, and "no PDS date may precede date_of_birth").
-- This migration is idempotent (safe to run on every boot, like the other
-- files in STARTUP_MIGRATIONS in server/db.js).

-- ------------------------------------------------------------
-- 0. One-time data migration: height_m (meters) -> height_cm (centimeters)
-- ------------------------------------------------------------
UPDATE employees
SET pds = (pds - 'height_m') || jsonb_build_object(
  'height_cm', to_jsonb(round((pds->>'height_m')::numeric * 100)::int)
)
WHERE pds ? 'height_m'
  AND NOT (pds ? 'height_cm')
  AND pds->>'height_m' ~ '^\d+(\.\d+)?$';

-- ------------------------------------------------------------
-- 0b. One-time data migration: reformat existing plain-digit government IDs
--     into their canonical dashed form so the new CHECK constraints below
--     don't reject data entered before this migration existed.
-- ------------------------------------------------------------
UPDATE employees
SET pds = jsonb_set(pds, '{tin_no}', to_jsonb(
  CASE
    WHEN length(pds->>'tin_no') = 12 THEN substring(pds->>'tin_no',1,3)||'-'||substring(pds->>'tin_no',4,3)||'-'||substring(pds->>'tin_no',7,3)||'-'||substring(pds->>'tin_no',10,4)
    ELSE substring(pds->>'tin_no',1,3)||'-'||substring(pds->>'tin_no',4,3)||'-'||substring(pds->>'tin_no',7,3)
  END
))
WHERE pds ? 'tin_no' AND pds->>'tin_no' ~ '^\d{9}$|^\d{12}$';

UPDATE employees
SET pds = jsonb_set(pds, '{sss_no}', to_jsonb(
  substring(pds->>'sss_no',1,2)||'-'||substring(pds->>'sss_no',3,7)||'-'||substring(pds->>'sss_no',10,1)
))
WHERE pds ? 'sss_no' AND pds->>'sss_no' ~ '^\d{10}$';

UPDATE employees
SET pds = jsonb_set(pds, '{pagibig_id}', to_jsonb(
  substring(pds->>'pagibig_id',1,4)||'-'||substring(pds->>'pagibig_id',5,4)||'-'||substring(pds->>'pagibig_id',9,4)
))
WHERE pds ? 'pagibig_id' AND pds->>'pagibig_id' ~ '^\d{12}$';

UPDATE employees
SET pds = jsonb_set(pds, '{philhealth_no}', to_jsonb(
  substring(pds->>'philhealth_no',1,2)||'-'||substring(pds->>'philhealth_no',3,9)||'-'||substring(pds->>'philhealth_no',12,1)
))
WHERE pds ? 'philhealth_no' AND pds->>'philhealth_no' ~ '^\d{12}$';

-- Any government ID that still doesn't match after reformatting (e.g. too
-- short/garbled test data) is cleared rather than left to block every future
-- save with a constraint violation. HR can re-enter a correct value.
UPDATE employees SET pds = jsonb_set(pds, '{tin_no}', '""')
  WHERE pds ? 'tin_no' AND pds->>'tin_no' !~ '^$|^\d{3}-\d{3}-\d{3}(-\d{4})?$';
UPDATE employees SET pds = jsonb_set(pds, '{sss_no}', '""')
  WHERE pds ? 'sss_no' AND pds->>'sss_no' !~ '^$|^\d{2}-\d{7}-\d{1}$';
UPDATE employees SET pds = jsonb_set(pds, '{gsis_no}', '""')
  WHERE pds ? 'gsis_no' AND pds->>'gsis_no' !~ '^$|^\d{10}$';
UPDATE employees SET pds = jsonb_set(pds, '{pagibig_id}', '""')
  WHERE pds ? 'pagibig_id' AND pds->>'pagibig_id' !~ '^$|^\d{4}-\d{4}-\d{4}$';
UPDATE employees SET pds = jsonb_set(pds, '{philhealth_no}', '""')
  WHERE pds ? 'philhealth_no' AND pds->>'philhealth_no' !~ '^$|^\d{2}-\d{9}-\d{1}$';
UPDATE employees SET pds = jsonb_set(pds, '{agency_employee_no}', '""')
  WHERE pds ? 'agency_employee_no' AND pds->>'agency_employee_no' !~ '^$|^[A-Za-z0-9-]{4,20}$';
UPDATE employees SET pds = jsonb_set(pds, '{umid_id}', '""')
  WHERE pds ? 'umid_id' AND pds->>'umid_id' !~ '^$|^[A-Za-z0-9-]{4,20}$';
UPDATE employees SET pds = jsonb_set(pds, '{mobile_no}', '""')
  WHERE pds ? 'mobile_no' AND pds->>'mobile_no' !~ '^$|^\+[1-9]\d{6,14}$';
UPDATE employees SET pds = jsonb_set(pds, '{telephone_no}', '""')
  WHERE pds ? 'telephone_no' AND pds->>'telephone_no' !~ '^$|^\+[1-9]\d{6,14}$|^(\+63|0)(2|3[2-8]|4[2-9]|5[2-9]|6[2-8]|7[2-8]|8[2-8])\d{7,8}$';
UPDATE employees SET pds = jsonb_set(pds, '{name_extension}', '""')
  WHERE pds ? 'name_extension' AND pds->>'name_extension' NOT IN ('', 'Jr.', 'Sr.', 'I', 'II', 'III', 'IV', 'Other');
UPDATE employees SET pds = jsonb_set(pds, '{citizenship}', '"Filipino"')
  WHERE pds ? 'citizenship' AND pds->>'citizenship' NOT IN ('', 'Filipino', 'Dual Citizenship', 'Other');
UPDATE employees SET pds = (pds - 'height_cm')
  WHERE pds ? 'height_cm' AND NOT (pds->>'height_cm' ~ '^\d+(\.\d+)?$' AND (pds->>'height_cm')::numeric BETWEEN 50 AND 250);

-- ------------------------------------------------------------
-- 1. Item 2.1 — Name Extension: fixed list + free-text "Other"
-- ------------------------------------------------------------
ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_pds_name_extension;
ALTER TABLE employees ADD CONSTRAINT chk_pds_name_extension CHECK (
  pds IS NULL OR NOT (pds ? 'name_extension') OR pds->>'name_extension' = '' OR
  pds->>'name_extension' IN ('Jr.', 'Sr.', 'I', 'II', 'III', 'IV', 'Other')
);

-- ------------------------------------------------------------
-- 2. Item 2.2 — Height stored in centimeters, 50-250 cm range
-- ------------------------------------------------------------
ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_pds_height_cm;
ALTER TABLE employees ADD CONSTRAINT chk_pds_height_cm CHECK (
  pds IS NULL OR NOT (pds ? 'height_cm') OR pds->>'height_cm' = '' OR
  (
    pds->>'height_cm' ~ '^\d+(\.\d+)?$'
    AND (pds->>'height_cm')::numeric BETWEEN 50 AND 250
  )
);

-- ------------------------------------------------------------
-- 3. Item 2.3 — Philippine Government ID formats
-- ------------------------------------------------------------
ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_pds_tin;
ALTER TABLE employees ADD CONSTRAINT chk_pds_tin CHECK (
  pds IS NULL OR NOT (pds ? 'tin_no') OR pds->>'tin_no' = '' OR
  pds->>'tin_no' ~ '^\d{3}-\d{3}-\d{3}(-\d{4})?$'
);

ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_pds_sss;
ALTER TABLE employees ADD CONSTRAINT chk_pds_sss CHECK (
  pds IS NULL OR NOT (pds ? 'sss_no') OR pds->>'sss_no' = '' OR
  pds->>'sss_no' ~ '^\d{2}-\d{7}-\d{1}$'
);

ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_pds_gsis;
ALTER TABLE employees ADD CONSTRAINT chk_pds_gsis CHECK (
  pds IS NULL OR NOT (pds ? 'gsis_no') OR pds->>'gsis_no' = '' OR
  pds->>'gsis_no' ~ '^\d{10}$'
);

ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_pds_pagibig;
ALTER TABLE employees ADD CONSTRAINT chk_pds_pagibig CHECK (
  pds IS NULL OR NOT (pds ? 'pagibig_id') OR pds->>'pagibig_id' = '' OR
  pds->>'pagibig_id' ~ '^\d{4}-\d{4}-\d{4}$'
);

ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_pds_philhealth;
ALTER TABLE employees ADD CONSTRAINT chk_pds_philhealth CHECK (
  pds IS NULL OR NOT (pds ? 'philhealth_no') OR pds->>'philhealth_no' = '' OR
  pds->>'philhealth_no' ~ '^\d{2}-\d{9}-\d{1}$'
);

-- Agency Employee No. / UMID — standard alphanumeric length guard (4-20 chars).
ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_pds_agency_employee_no;
ALTER TABLE employees ADD CONSTRAINT chk_pds_agency_employee_no CHECK (
  pds IS NULL OR NOT (pds ? 'agency_employee_no') OR pds->>'agency_employee_no' = '' OR
  pds->>'agency_employee_no' ~ '^[A-Za-z0-9-]{4,20}$'
);

ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_pds_umid;
ALTER TABLE employees ADD CONSTRAINT chk_pds_umid CHECK (
  pds IS NULL OR NOT (pds ? 'umid_id') OR pds->>'umid_id' = '' OR
  pds->>'umid_id' ~ '^[A-Za-z0-9-]{4,20}$'
);

-- ------------------------------------------------------------
-- 4. Item 2.4 — Citizenship: Filipino / Dual Citizenship / Other
-- ------------------------------------------------------------
ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_pds_citizenship;
ALTER TABLE employees ADD CONSTRAINT chk_pds_citizenship CHECK (
  pds IS NULL OR NOT (pds ? 'citizenship') OR pds->>'citizenship' = '' OR
  pds->>'citizenship' IN ('Filipino', 'Dual Citizenship', 'Other')
);

-- ------------------------------------------------------------
-- 5. Item 2.5 — Mobile & telephone stored normalized to international E.164
-- ------------------------------------------------------------
ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_pds_mobile;
ALTER TABLE employees ADD CONSTRAINT chk_pds_mobile CHECK (
  pds IS NULL OR NOT (pds ? 'mobile_no') OR pds->>'mobile_no' = '' OR
  pds->>'mobile_no' ~ '^\+[1-9]\d{6,14}$'
);

ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_pds_telephone;
ALTER TABLE employees ADD CONSTRAINT chk_pds_telephone CHECK (
  pds IS NULL OR NOT (pds ? 'telephone_no') OR pds->>'telephone_no' = '' OR
  pds->>'telephone_no' ~ '^\+[1-9]\d{6,14}$' OR
  pds->>'telephone_no' ~ '^(\+63|0)(2|3[2-8]|4[2-9]|5[2-9]|6[2-8]|7[2-8]|8[2-8])\d{7,8}$'
);

-- ------------------------------------------------------------
-- 6. Items 2.6 / 2.7 / 2.8 — Cross-field chronological integrity
--    (children DOB, education ranges, "no date precedes date_of_birth")
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION validate_employee_pds() RETURNS TRIGGER AS $$
DECLARE
  v_dob   DATE;
  v_child JSONB;
  v_edu   JSONB;
  v_row   JSONB;
  v_date  DATE;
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

    -- 2.6 — Item 23, Children: date_of_birth must be strictly after the parent's.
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

    -- 2.7 / 2.8 — Item 26, Educational Background.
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
      END LOOP;
    END IF;

    -- 2.8 — Item 27, Civil Service Eligibility: exam date.
    IF NEW.pds ? 'eligibility' THEN
      FOR v_row IN SELECT * FROM jsonb_array_elements(NEW.pds->'eligibility')
      LOOP
        IF v_row ? 'exam_date' AND v_row->>'exam_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'exam_date')::DATE < v_dob THEN
          RAISE EXCEPTION 'Eligibility exam date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'exam_date', v_dob;
        END IF;
      END LOOP;
    END IF;

    -- 2.8 — Item 28, Work Experience: start date.
    IF NEW.pds ? 'work_experience' THEN
      FOR v_row IN SELECT * FROM jsonb_array_elements(NEW.pds->'work_experience')
      LOOP
        IF v_row ? 'from_date' AND v_row->>'from_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'from_date')::DATE < v_dob THEN
          RAISE EXCEPTION 'Work Experience start date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'from_date', v_dob;
        END IF;
      END LOOP;
    END IF;

    -- 2.8 — Item 29, Learning & Development: start date.
    IF NEW.pds ? 'learning_development' THEN
      FOR v_row IN SELECT * FROM jsonb_array_elements(NEW.pds->'learning_development')
      LOOP
        IF v_row ? 'from_date' AND v_row->>'from_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'from_date')::DATE < v_dob THEN
          RAISE EXCEPTION 'Learning & Development start date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'from_date', v_dob;
        END IF;
      END LOOP;
    END IF;

    -- 2.8 — Item 30, Voluntary Work: start date.
    IF NEW.pds ? 'voluntary_work' THEN
      FOR v_row IN SELECT * FROM jsonb_array_elements(NEW.pds->'voluntary_work')
      LOOP
        IF v_row ? 'from_date' AND v_row->>'from_date' ~ '^\d{4}-\d{2}-\d{2}$'
           AND (v_row->>'from_date')::DATE < v_dob THEN
          RAISE EXCEPTION 'Voluntary Work start date (%) cannot precede the employee''s date_of_birth (%)',
            v_row->>'from_date', v_dob;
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
