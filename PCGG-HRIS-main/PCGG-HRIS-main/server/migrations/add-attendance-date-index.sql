-- ============================================================
-- Attendance date index (performance)
--
-- Organisation-wide and department reads filter attendance by a date window
-- without an emp_id: GET /api/attendance?month=YYYY-MM (HR / supervisor
-- views), ?from=&to= (payroll generation), GET /api/attendance/months and
-- bulk archive. The existing (emp_id, date) indexes cannot seek on date
-- alone, so those reads scanned every row (39 ms at ~209k rows, growing
-- linearly with history). Partial on archived_at IS NULL because every
-- reader excludes archived rows (AGENTS.md §5) — archived history does not
-- bloat the index.
--
-- Idempotent: safe on every boot (STARTUP_MIGRATIONS). The first creation
-- takes a brief SHARE lock on attendance (writes wait; ~0.2 s per 200k rows).
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_attendance_active_date
  ON attendance (date)
  WHERE archived_at IS NULL;
