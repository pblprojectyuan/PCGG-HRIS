-- ============================================================
-- ANNOUNCEMENTS & COMMUNICATIONS MIGRATION
-- ============================================================

CREATE TABLE IF NOT EXISTS announcements (
  id               SERIAL PRIMARY KEY,
  announcement_id  VARCHAR(20) UNIQUE NOT NULL,
  title            VARCHAR(200) NOT NULL,
  content          TEXT NOT NULL,
  announcement_type VARCHAR(50) NOT NULL CHECK (announcement_type IN ('Announcement', 'Memorandum', 'Circular', 'Order')),
  priority         VARCHAR(20) NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Low', 'Normal', 'High', 'Urgent')),
  effective_date   DATE,
  expiry_date      DATE,
  target_audience  VARCHAR(50) NOT NULL DEFAULT 'All Employees',
  department       VARCHAR(100),
  attachments      JSONB,
  is_published     BOOLEAN NOT NULL DEFAULT FALSE,
  published_date   TIMESTAMPTZ,
  created_by       VARCHAR(20) REFERENCES employees(emp_id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS announcement_reads (
  id               SERIAL PRIMARY KEY,
  announcement_id  INTEGER NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  emp_id           VARCHAR(20) NOT NULL REFERENCES employees(emp_id) ON DELETE CASCADE,
  read_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(announcement_id, emp_id)
);

CREATE INDEX IF NOT EXISTS idx_announcements_type      ON announcements(announcement_type);
CREATE INDEX IF NOT EXISTS idx_announcements_published ON announcements(is_published);
CREATE INDEX IF NOT EXISTS idx_announcements_created   ON announcements(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_announcement_reads_emp  ON announcement_reads(emp_id);
CREATE INDEX IF NOT EXISTS idx_announcement_reads_ann  ON announcement_reads(announcement_id);
