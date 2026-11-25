ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_pds_tin;

ALTER TABLE employees ADD CONSTRAINT chk_pds_tin CHECK (
  pds IS NULL OR NOT (pds ? 'tin_no') OR pds->>'tin_no' = '' OR
  pds->>'tin_no' ~ '^(\d{9,12}|\d{3}-\d{3}-\d{3}(-\d{4})?)$'
);
