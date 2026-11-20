CREATE TABLE IF NOT EXISTS profile_photos (
  id UUID PRIMARY KEY,
  emp_id VARCHAR(20) NOT NULL REFERENCES users(emp_id),
  filepath TEXT NOT NULL,
  mimetype VARCHAR(40) NOT NULL CHECK (mimetype = 'image/jpeg'),
  file_size INTEGER NOT NULL CHECK (file_size BETWEEN 1 AND 1048576),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  archived_at TIMESTAMPTZ,
  archived_by VARCHAR(20) REFERENCES users(emp_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS profile_photos_current_account
  ON profile_photos (emp_id) WHERE archived_at IS NULL;
