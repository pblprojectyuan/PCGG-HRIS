CREATE OR REPLACE FUNCTION pds_compliance_due_at(started TIMESTAMPTZ)
RETURNS TIMESTAMPTZ LANGUAGE SQL STABLE STRICT AS $$
  SELECT ((started AT TIME ZONE 'Asia/Manila') + days * INTERVAL '1 day')
         AT TIME ZONE 'Asia/Manila'
  FROM generate_series(1, 7) AS days
  WHERE EXTRACT(ISODOW FROM (started AT TIME ZONE 'Asia/Manila') + days * INTERVAL '1 day') < 6
  ORDER BY days OFFSET 2 LIMIT 1
$$;

CREATE TABLE IF NOT EXISTS employee_compliance_deadlines (
  emp_id VARCHAR(20) PRIMARY KEY REFERENCES employees(emp_id),
  source VARCHAR(20) NOT NULL CHECK (source IN ('manual', 'csv_import', 'legacy')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  due_at TIMESTAMPTZ NOT NULL CHECK (due_at > started_at)
);

CREATE INDEX IF NOT EXISTS employee_compliance_due ON employee_compliance_deadlines (due_at, emp_id);

INSERT INTO employee_compliance_deadlines (emp_id, source, started_at, due_at)
SELECT e.emp_id, 'legacy', NOW(), pds_compliance_due_at(NOW())
FROM employees e JOIN users u ON u.emp_id = e.emp_id
ON CONFLICT (emp_id) DO NOTHING;
