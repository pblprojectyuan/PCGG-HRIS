CREATE TABLE IF NOT EXISTS internal_reports (
  id bigserial PRIMARY KEY,
  filed_by text NOT NULL,
  subject_emp_ids text[] NOT NULL DEFAULT '{}',
  title text NOT NULL,
  description text NOT NULL,
  status text NOT NULL DEFAULT 'Pending'
    CHECK (status IN ('Pending', 'Awaiting HR Approval', 'Case Opened', 'Closed')),
  review_remarks text,
  reviewed_by text,
  reviewed_at timestamptz,
  review_request_id bigint,
  case_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS internal_reports_filer_idx ON internal_reports (filed_by, created_at DESC);
CREATE INDEX IF NOT EXISTS internal_reports_status_idx ON internal_reports (status, created_at);
CREATE INDEX IF NOT EXISTS internal_reports_case_idx ON internal_reports (case_id);
CREATE INDEX IF NOT EXISTS internal_reports_review_idx ON internal_reports (review_request_id);
ALTER TABLE compliance_review_requests ADD COLUMN IF NOT EXISTS internal_report_id bigint REFERENCES internal_reports(id);
CREATE INDEX IF NOT EXISTS compliance_review_internal_report_idx ON compliance_review_requests (internal_report_id);
