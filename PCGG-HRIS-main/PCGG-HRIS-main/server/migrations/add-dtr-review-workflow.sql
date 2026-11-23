ALTER TABLE dtr_corrections
  ADD COLUMN IF NOT EXISTS filed_by VARCHAR(20) REFERENCES employees(emp_id),
  ADD COLUMN IF NOT EXISTS filed_by_role VARCHAR(40),
  ADD COLUMN IF NOT EXISTS approved_value VARCHAR(100),
  ADD COLUMN IF NOT EXISTS review_remarks TEXT;
