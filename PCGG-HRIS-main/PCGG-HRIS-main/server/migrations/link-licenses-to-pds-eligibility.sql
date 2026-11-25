-- Link renewal metadata to the employee's authoritative PDS eligibility row.
-- Existing license records and their values remain intact; links are populated
-- only when HR explicitly matches a record to a PDS entry.

ALTER TABLE employee_licenses
  ADD COLUMN IF NOT EXISTS pds_eligibility_id VARCHAR(80);

-- Give existing eligibility rows stable IDs while preserving every other field.
UPDATE employees e
SET pds = jsonb_set(
  e.pds,
  '{eligibility}',
  COALESCE((
    SELECT jsonb_agg(
      CASE
        WHEN COALESCE(NULLIF(btrim(row_value->>'eligibility_id'), ''), '') <> ''
          THEN row_value
        ELSE row_value || jsonb_build_object('eligibility_id', gen_random_uuid()::text)
      END
      ORDER BY ordinality
    )
    FROM jsonb_array_elements(
      CASE
        WHEN jsonb_typeof(e.pds->'eligibility') = 'array' THEN e.pds->'eligibility'
        ELSE '[]'::jsonb
      END
    ) WITH ORDINALITY AS eligibility_rows(row_value, ordinality)
  ), '[]'::jsonb),
  TRUE
)
WHERE e.pds IS NOT NULL
  AND jsonb_typeof(e.pds->'eligibility') = 'array'
  AND EXISTS (
    SELECT 1
    FROM jsonb_array_elements(e.pds->'eligibility') AS existing_rows(row_value)
    WHERE COALESCE(NULLIF(btrim(row_value->>'eligibility_id'), ''), '') = ''
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_employee_licenses_pds_eligibility
  ON employee_licenses(emp_id, pds_eligibility_id)
  WHERE pds_eligibility_id IS NOT NULL;
