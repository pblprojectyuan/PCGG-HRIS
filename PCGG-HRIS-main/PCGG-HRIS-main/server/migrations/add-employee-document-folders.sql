-- Employee document folders (201 file subfolders).
--
-- Every employee gets the same set of subfolders. Their display names live in
-- document_subfolders so they can be renamed with one UPDATE (no code change):
--   UPDATE document_subfolders SET name = 'Appointment Papers', updated_at = NOW() WHERE slot = 1;
-- Files are stored on private disk under
--   server/uploads/documents/employees/<emp_id>/subfolder-<slot>/
-- The path uses the slot number, never the name, so a rename never moves files.
--
-- Records retention (AGENTS.md §5): documents are archived (archived_at /
-- archived_by / archive_reason), never hard-deleted. Existing documents are
-- placed in Subfolder 1. Idempotent: safe to run on every boot.

-- add-new-features.sql is not a startup migration, so make sure the base
-- document tables exist before altering them (definitions identical to it).
CREATE TABLE IF NOT EXISTS employee_documents (
    id SERIAL PRIMARY KEY,
    emp_id VARCHAR(20) REFERENCES employees(emp_id) ON DELETE CASCADE,
    document_type VARCHAR(50) NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    filename VARCHAR(255) NOT NULL,
    file_path VARCHAR(500) NOT NULL,
    file_size INTEGER,
    mime_type VARCHAR(100),
    uploaded_by VARCHAR(20) REFERENCES employees(emp_id),
    upload_date TIMESTAMPTZ DEFAULT NOW(),
    is_confidential BOOLEAN DEFAULT TRUE,
    version INTEGER DEFAULT 1,
    replaced_by INTEGER REFERENCES employee_documents(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS document_access_log (
    id SERIAL PRIMARY KEY,
    document_id INTEGER REFERENCES employee_documents(id) ON DELETE CASCADE,
    accessed_by VARCHAR(20) REFERENCES employees(emp_id),
    action VARCHAR(20) NOT NULL,
    ip_address VARCHAR(45),
    timestamp TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS document_subfolders (
    slot       SMALLINT PRIMARY KEY CHECK (slot >= 1),
    name       VARCHAR(100) NOT NULL CHECK (btrim(name) <> ''),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO document_subfolders (slot, name) VALUES
    (1, 'Subfolder 1'),
    (2, 'Subfolder 2'),
    (3, 'Subfolder 3'),
    (4, 'Subfolder 4')
ON CONFLICT (slot) DO NOTHING;

CREATE TABLE IF NOT EXISTS employee_document_folders (
    emp_id     VARCHAR(20) NOT NULL REFERENCES employees(emp_id) ON DELETE CASCADE,
    slot       SMALLINT    NOT NULL REFERENCES document_subfolders(slot),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (emp_id, slot)
);

-- Backfill: every existing employee gets every subfolder.
INSERT INTO employee_document_folders (emp_id, slot)
SELECT e.emp_id, s.slot
FROM employees e
CROSS JOIN document_subfolders s
ON CONFLICT (emp_id, slot) DO NOTHING;

ALTER TABLE employee_documents
    ADD COLUMN IF NOT EXISTS subfolder_slot SMALLINT,
    ADD COLUMN IF NOT EXISTS updated_at     TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS archived_at    TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS archived_by    VARCHAR(20),
    ADD COLUMN IF NOT EXISTS archive_reason VARCHAR(255);

-- Existing documents (e.g. "Med Cert", "Frame 2.png") go into Subfolder 1.
UPDATE employee_documents
SET subfolder_slot = 1
WHERE subfolder_slot IS NULL
  AND emp_id IS NOT NULL;

-- Legacy rows keep their real upload time as "last updated".
UPDATE employee_documents
SET updated_at = COALESCE(upload_date, created_at, NOW())
WHERE updated_at IS NULL;

ALTER TABLE employee_documents ALTER COLUMN updated_at SET DEFAULT NOW();

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_employee_documents_folder'
    ) THEN
        ALTER TABLE employee_documents
            ADD CONSTRAINT fk_employee_documents_folder
            FOREIGN KEY (emp_id, subfolder_slot)
            REFERENCES employee_document_folders (emp_id, slot);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_emp_docs_folder_active
    ON employee_documents (emp_id, subfolder_slot, upload_date DESC)
    WHERE archived_at IS NULL;
