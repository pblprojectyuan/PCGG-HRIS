CREATE TABLE IF NOT EXISTS compliance_review_requests (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('case', 'license')),
  emp_id text NOT NULL,
  filed_by text NOT NULL,
  payload jsonb NOT NULL,
  eligibility_snapshot jsonb,
  status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  reviewed_by text,
  review_remarks text,
  reviewed_at timestamptz,
  result_id bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS compliance_review_requests_kind_status_idx
  ON compliance_review_requests (kind, status, created_at);
