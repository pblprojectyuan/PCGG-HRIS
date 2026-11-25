-- Lookup of administrative case types so an existing type is reused (by id)
-- instead of being re-typed as free text. Additive and idempotent: the original
-- administrative_cases.case_type text column is kept untouched.

CREATE TABLE IF NOT EXISTS administrative_case_types (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(100) NOT NULL,
  created_by  VARCHAR(20) REFERENCES employees(emp_id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Case-insensitive, whitespace-insensitive uniqueness
CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_case_types_name
  ON administrative_case_types (lower(btrim(name)));

-- Seed from case types already used by existing cases
INSERT INTO administrative_case_types (name)
SELECT DISTINCT ON (lower(btrim(case_type))) btrim(case_type)
FROM administrative_cases
WHERE btrim(case_type) <> ''
ORDER BY lower(btrim(case_type)), id
ON CONFLICT DO NOTHING;

ALTER TABLE administrative_cases
  ADD COLUMN IF NOT EXISTS case_type_id INTEGER REFERENCES administrative_case_types(id);

-- Only fills missing links; never overwrites an existing case_type_id
UPDATE administrative_cases ac
SET case_type_id = t.id
FROM administrative_case_types t
WHERE ac.case_type_id IS NULL
  AND lower(btrim(t.name)) = lower(btrim(ac.case_type));

CREATE INDEX IF NOT EXISTS idx_cases_type_id ON administrative_cases(case_type_id);
