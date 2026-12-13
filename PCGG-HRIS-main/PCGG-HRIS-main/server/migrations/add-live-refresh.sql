-- Transient cache invalidation only: no record content or durable notification.
-- PostgreSQL delivers NOTIFY only after the transaction commits.
CREATE TABLE IF NOT EXISTS hris_live_refresh_identity (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  instance_id uuid NOT NULL DEFAULT gen_random_uuid()
);
INSERT INTO hris_live_refresh_identity (singleton) VALUES (true) ON CONFLICT (singleton) DO NOTHING;

CREATE OR REPLACE FUNCTION hris_live_refresh_signal() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  row_data jsonb;
  employee_department text;
  published boolean;
  not_expired boolean;
BEGIN
  IF TG_ARGV[0] = 'password-resets' AND TG_OP = 'UPDATE' AND
     to_jsonb(NEW)->>'status' IS NOT DISTINCT FROM to_jsonb(OLD)->>'status' THEN
    RETURN NULL;
  END IF;
  FOR row_data IN
    SELECT value FROM jsonb_array_elements(
      CASE TG_OP
        WHEN 'INSERT' THEN jsonb_build_array(to_jsonb(NEW))
        WHEN 'DELETE' THEN jsonb_build_array(to_jsonb(OLD))
        ELSE CASE WHEN TG_ARGV[0] = 'internal-reports' THEN jsonb_build_array(to_jsonb(NEW))
             ELSE jsonb_build_array(to_jsonb(OLD), to_jsonb(NEW)) END
      END
    )
  LOOP
    IF TG_ARGV[0] = 'announcements' THEN
      published := COALESCE((row_data->>'is_published')::boolean, false);
      not_expired := row_data->>'expiry_date' IS NULL OR (row_data->>'expiry_date')::date >= CURRENT_DATE;
      PERFORM pg_notify('hris_live_refresh', jsonb_build_object(
        'version', 1, 'topic', 'announcements', 'published', published AND not_expired,
        'audience', row_data->>'target_audience', 'department', row_data->>'department'
      )::text);
    ELSIF TG_ARGV[0] = 'internal-reports' THEN
      PERFORM pg_notify('hris_live_refresh', jsonb_build_object(
        'version', 1, 'topic', 'internal-reports', 'employee', row_data->>'filed_by',
        'excluded', row_data->'subject_emp_ids'
      )::text);
    ELSIF TG_ARGV[0] = 'password-resets' THEN
      PERFORM pg_notify('hris_live_refresh', jsonb_build_object(
        'version', 1, 'topic', 'password-resets'
      )::text);
    ELSIF TG_ARGV[0] = 'announcement-reads' THEN
      PERFORM pg_notify('hris_live_refresh', jsonb_build_object(
        'version', 1, 'topic', 'announcement-reads', 'employee', row_data->>'emp_id'
      )::text);
    ELSE
      SELECT department INTO employee_department FROM employees WHERE emp_id = row_data->>'emp_id';
      PERFORM pg_notify('hris_live_refresh', jsonb_build_object(
        'version', 1, 'topic', TG_ARGV[0], 'employee', row_data->>'emp_id',
        'department', employee_department
      )::text);
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;

DO $$
DECLARE
  item record;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('dtr_corrections', 'dtr'),
    ('overtime_requests', 'overtime'),
    ('pass_slips', 'pass-slips'),
    ('leave_requests', 'leave'),
    ('saln_records', 'saln'),
    ('compliance_review_requests', 'compliance-review'),
    ('internal_reports', 'internal-reports'),
    ('password_reset_requests', 'password-resets'),
    ('announcements', 'announcements'),
    ('announcement_reads', 'announcement-reads')
  ) AS sources(table_name, topic)
  LOOP
    IF to_regclass(item.table_name) IS NULL THEN
      RAISE EXCEPTION 'Live refresh table % is missing', item.table_name;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger
      WHERE tgrelid = to_regclass(item.table_name) AND tgname = 'hris_live_refresh' AND NOT tgisinternal
    ) THEN
      EXECUTE format(
        'CREATE TRIGGER hris_live_refresh AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION hris_live_refresh_signal(%L)',
        item.table_name, item.topic
      );
    END IF;
  END LOOP;
END;
$$;
