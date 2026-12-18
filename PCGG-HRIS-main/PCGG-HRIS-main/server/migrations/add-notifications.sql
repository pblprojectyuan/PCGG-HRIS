-- In-app notifications: one row per recipient (fan-out at send time).
-- Idempotent. Rows are never deleted: "dismiss" sets dismissed_at (retention rules).
CREATE TABLE IF NOT EXISTS notifications (
  id            BIGSERIAL PRIMARY KEY,
  emp_id        VARCHAR(50) NOT NULL REFERENCES employees(emp_id),
  actor_emp_id  VARCHAR(50) REFERENCES employees(emp_id),
  category      VARCHAR(30) NOT NULL
                CHECK (category IN ('leave','overtime','pass_slip','dtr_correction','announcement','security','system')),
  priority      VARCHAR(10) NOT NULL DEFAULT 'normal'
                CHECK (priority IN ('low','normal','high','urgent')),
  title         VARCHAR(160) NOT NULL,
  message       VARCHAR(600) NOT NULL,
  action_url    VARCHAR(300)
                CHECK (action_url IS NULL OR (action_url LIKE '/%' AND action_url NOT LIKE '//%')),
  metadata      JSONB NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key    VARCHAR(200),
  is_read       BOOLEAN NOT NULL DEFAULT FALSE,
  read_at       TIMESTAMPTZ,
  dismissed_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Same event delivered twice (outbox is at-least-once) creates one row per recipient.
CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_dedupe
  ON notifications (emp_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

-- Inbox listing and the unread badge.
CREATE INDEX IF NOT EXISTS idx_notifications_inbox
  ON notifications (emp_id, is_read, created_at DESC) WHERE dismissed_at IS NULL;

-- Live-update signal: reuses the generic branch of hris_live_refresh_signal (topic + recipient emp_id).
DO $$
BEGIN
  IF to_regprocedure('hris_live_refresh_signal()') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = to_regclass('notifications') AND tgname = 'hris_live_refresh' AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER hris_live_refresh AFTER INSERT OR UPDATE ON notifications
      FOR EACH ROW EXECUTE FUNCTION hris_live_refresh_signal('notifications');
  END IF;
END;
$$;
