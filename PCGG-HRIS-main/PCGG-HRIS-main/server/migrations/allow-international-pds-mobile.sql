-- International mobile numbers: PDS mobile_no is stored in E.164 for any
-- country (e.g. +639171234567, +14155552671), replacing the Philippine-only
-- +639 rule. Application code validates country-specific length/prefix
-- rules with libphonenumber-js. Idempotent; runs on every boot.
ALTER TABLE employees DROP CONSTRAINT IF EXISTS chk_pds_mobile;
ALTER TABLE employees ADD CONSTRAINT chk_pds_mobile CHECK (
  pds IS NULL OR NOT (pds ? 'mobile_no') OR pds->>'mobile_no' = '' OR
  pds->>'mobile_no' ~ '^\+[1-9]\d{6,14}$'
);
