ALTER TABLE employee_compliance_deadlines
  DROP CONSTRAINT IF EXISTS employee_compliance_deadlines_source_check;

ALTER TABLE employee_compliance_deadlines
  ADD CONSTRAINT employee_compliance_deadlines_source_check
  CHECK (source IN ('manual', 'csv_import', 'pds_xlsx_import', 'legacy'));