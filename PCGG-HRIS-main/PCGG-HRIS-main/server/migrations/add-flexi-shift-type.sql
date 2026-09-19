-- ============================================================
-- FLEXI-TIME SUPPORT: Add shift_type to shift_templates
-- ============================================================
-- shift_type = 'FIXED'  → standard fixed schedule (e.g. 8:00 AM – 5:00 PM)
--              'FLEXI'  → flexible window (e.g. PCGG: clock-in 7:00–10:00 AM,
--                         must complete 8 hours; late only if time_in > 10:00 AM)
--
-- For FLEXI shifts:
--   time_in  = the LATEST allowed clock-in (e.g. 10:00 = 10:00 AM cutoff)
--   time_out = not used for undertime; undertime is based on total hours worked
--   flexi_window_start = earliest allowed clock-in (e.g. 07:00)
--   required_hours     = minimum hours that must be worked (default 8)
-- ============================================================

ALTER TABLE shift_templates
  ADD COLUMN IF NOT EXISTS shift_type          VARCHAR(10) NOT NULL DEFAULT 'FIXED'
    CHECK (shift_type IN ('FIXED', 'FLEXI')),
  ADD COLUMN IF NOT EXISTS flexi_window_start  TIME,
  ADD COLUMN IF NOT EXISTS required_hours      NUMERIC(4,2) NOT NULL DEFAULT 8.00;

-- Drop the old time_out > time_in constraint — it doesn't apply to FLEXI shifts
-- where time_in is the cutoff and time_out is informational only.
ALTER TABLE shift_templates
  DROP CONSTRAINT IF EXISTS chk_shift_time;

-- Re-add constraint only for FIXED shifts
ALTER TABLE shift_templates
  ADD CONSTRAINT chk_shift_time
    CHECK (shift_type = 'FLEXI' OR time_out > time_in);

COMMENT ON COLUMN shift_templates.shift_type IS
  'FIXED = standard fixed schedule; FLEXI = flexible window, late only after cutoff, undertime based on total hours';
COMMENT ON COLUMN shift_templates.flexi_window_start IS
  'For FLEXI shifts: earliest allowed clock-in time (e.g. 07:00). time_in column stores the LATEST allowed clock-in (cutoff).';
COMMENT ON COLUMN shift_templates.required_hours IS
  'For FLEXI shifts: minimum hours that must be worked per day to avoid undertime (default 8).';
