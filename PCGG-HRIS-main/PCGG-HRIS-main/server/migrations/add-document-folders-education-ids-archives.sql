-- Five more subfolders in every employee's 201 file (slots 1-4 already exist):
--   5  Educational Background        proof for the PDS education entries
--   6  Government IDs                proof for the government IDs recorded in the PDS
--   7  Leave Supporting Documents    filled from the employee's leave applications (read-only)
--   8  Overtime Memos                filled from the employee's overtime requests (read-only)
--   9  Other Supporting Documents (Archive)   manual uploads
-- Names live here so they can be renamed with one UPDATE (the folder path uses the slot number).
INSERT INTO document_subfolders (slot, name) VALUES
    (5, 'Educational Background'),
    (6, 'Government IDs'),
    (7, 'Leave Supporting Documents'),
    (8, 'Overtime Memos'),
    (9, 'Other Supporting Documents (Archive)')
ON CONFLICT (slot) DO NOTHING;

INSERT INTO employee_document_folders (emp_id, slot)
SELECT e.emp_id, s.slot
FROM employees e
CROSS JOIN document_subfolders s
ON CONFLICT (emp_id, slot) DO NOTHING;
