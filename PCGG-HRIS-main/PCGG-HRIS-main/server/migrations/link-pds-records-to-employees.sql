ALTER TABLE pds_records
  ADD COLUMN IF NOT EXISTS emp_id VARCHAR(20) REFERENCES employees(emp_id);

CREATE INDEX IF NOT EXISTS pds_records_employee_idx
  ON pds_records (emp_id, imported_at DESC)
  WHERE emp_id IS NOT NULL;
