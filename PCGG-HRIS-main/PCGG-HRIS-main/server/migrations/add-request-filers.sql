ALTER TABLE pass_slips ADD COLUMN IF NOT EXISTS filed_by text;
ALTER TABLE pass_slips ADD COLUMN IF NOT EXISTS filed_by_role text;
ALTER TABLE overtime_requests ADD COLUMN IF NOT EXISTS filed_by text;
ALTER TABLE overtime_requests ADD COLUMN IF NOT EXISTS filed_by_role text;
