INSERT INTO document_subfolders (slot, name) VALUES
    (1, 'Civil Service Eligibility'),
    (2, 'Work Experience'),
    (3, 'Learning and Development (L&D) Interventions / Training Programs'),
    (4, 'Voluntary Work or Involvement in Civic / Non-Government Organizations')
ON CONFLICT (slot) DO UPDATE SET name = EXCLUDED.name
WHERE document_subfolders.name IS DISTINCT FROM EXCLUDED.name;

ALTER TABLE employee_documents
    ADD COLUMN IF NOT EXISTS pds_entry_key VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_employee_documents_pds_proof
    ON employee_documents (emp_id, subfolder_slot, pds_entry_key)
    WHERE archived_at IS NULL AND pds_entry_key IS NOT NULL;
