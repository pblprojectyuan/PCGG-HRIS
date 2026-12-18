-- Overtime filings carry a supporting memo (one attached file per request).
-- Stored as JSON metadata: { id, stored_name, original_name, size, mime, uploaded_by, uploaded_at }.
-- Nullable: requests filed before this change have no memo and stay valid.
ALTER TABLE overtime_requests ADD COLUMN IF NOT EXISTS memo_attachment JSONB;
