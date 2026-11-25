-- ============================================================
-- CROSSCHEX CLOUD (ANVIZ FACEDEEP 3) INTEGRATION
-- ============================================================
-- Attendance punches captured by the Anviz FaceDeep 3 terminal sync to
-- CrossChex Cloud, then reach HRIS two ways:
--   - Webhooks pushed to POST /api/integrations/crosschex/webhook (real-time)
--   - Scheduled polling of the CrossChex attendance.record/getrecord API
-- Raw punches are kept in biometric_punches (deduplicated), resolved to
-- employees via employees.biometric_id = CrossChex work number, and rolled
-- up into the existing attendance table (earliest punch = time_in,
-- latest punch = time_out, Asia/Manila calendar date).

-- One row per device punch. Idempotent: the unique index on
-- (device_sn, workno, check_time_utc) makes webhook retries and
-- webhook/poller overlap safe to re-ingest.
CREATE TABLE IF NOT EXISTS biometric_punches (
  id                SERIAL PRIMARY KEY,
  device_sn         VARCHAR(50) NOT NULL,
  device_name       VARCHAR(100),
  workno            VARCHAR(50) NOT NULL,
  emp_id            VARCHAR(20) REFERENCES employees(emp_id) ON DELETE SET NULL,
  check_time_utc    TIMESTAMPTZ NOT NULL,
  punch_date        DATE NOT NULL,
  check_type        VARCHAR(20),
  verify_mode       VARCHAR(20),
  source            VARCHAR(30) NOT NULL DEFAULT 'crosschex',
  raw_payload       JSONB,
  created_at        TIMESTAMPTZ DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_biometric_punches_dedupe
  ON biometric_punches (device_sn, workno, check_time_utc);
CREATE INDEX IF NOT EXISTS idx_biometric_punches_emp_date
  ON biometric_punches (emp_id, punch_date);
CREATE INDEX IF NOT EXISTS idx_biometric_punches_unmapped
  ON biometric_punches (workno) WHERE emp_id IS NULL;

-- Singleton sync bookkeeping; one row per integration ('crosschex').
CREATE TABLE IF NOT EXISTS integration_sync_state (
  integration        VARCHAR(30) PRIMARY KEY,
  last_poll_at       TIMESTAMPTZ,
  last_poll_status   VARCHAR(20),
  last_poll_count    INTEGER DEFAULT 0,
  last_webhook_at    TIMESTAMPTZ,
  poll_watermark     TIMESTAMPTZ,
  token_cached_until TIMESTAMPTZ,
  last_error         TEXT,
  consecutive_failures INTEGER DEFAULT 0,
  updated_at         TIMESTAMPTZ DEFAULT NOW()
);
INSERT INTO integration_sync_state (integration) VALUES ('crosschex')
  ON CONFLICT (integration) DO NOTHING;

-- Raw webhook body capture. The exact CrossChex payload shape is not yet
-- verified against a live account, so every delivery is logged for
-- forensics/payload-shape confirmation.
CREATE TABLE IF NOT EXISTS crosschex_webhook_log (
  id            SERIAL PRIMARY KEY,
  headers       JSONB,
  body          JSONB,
  accepted      BOOLEAN,
  reject_reason VARCHAR(200),
  created_at    TIMESTAMPTZ DEFAULT NOW()
);
