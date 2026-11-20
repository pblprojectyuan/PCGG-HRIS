-- Auto-generated Philippine holiday calendar support (idempotent).
-- calendar_key identifies a rule-based holiday (e.g. 'labor-day') so a generated
-- holiday that HR later edits or archives is never recreated for that year.

ALTER TABLE holidays
  ADD COLUMN IF NOT EXISTS calendar_key VARCHAR(60),
  ADD COLUMN IF NOT EXISTS is_auto_generated BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_holidays_calendar_key ON holidays(calendar_key);
