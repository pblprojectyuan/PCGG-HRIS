const fs = require('fs');
const path = require('path');

// Folders of the 201 file that are filled from other modules instead of by upload:
//   slot 7  Leave Supporting Documents  — files attached to the employee's leave applications
//   slot 8  Overtime Memos              — the memo attached to each overtime request
// The files stay where the Leave and Overtime modules keep them. This module only reads their
// records (display join) and resolves downloads inside their directories, so nothing is copied or
// duplicated and those modules remain the only writers of their own tables.
const ARCHIVE_SLOTS = { leave: 7, overtime: 8 };
const SLOT_SOURCE = { 7: 'leave', 8: 'overtime' };
const ARCHIVE_ONLY_SLOTS = [7, 8];
const MAX_LISTED = 500;

const humanize = kind => String(kind || 'document').replace(/_/g, ' ').replace(/^./, letter => letter.toUpperCase());

function createArchivedSourceDocuments({ pool, directories }) {
  function contained(directory, storedName) {
    if (!directory || typeof storedName !== 'string' || !storedName) return null;
    const root = path.resolve(directory);
    const resolved = path.resolve(root, storedName);
    return resolved.startsWith(root + path.sep) ? resolved : null;
  }

  // { 7: { count, last_updated }, 8: { count, last_updated } }
  async function counts(empId) {
    const leave = await pool.query(
      `SELECT COALESCE(SUM(jsonb_array_length(attachments)), 0) AS total, MAX(created_at) AS last_updated
         FROM leave_requests
        WHERE emp_id = $1 AND archived_at IS NULL AND jsonb_typeof(attachments) = 'array'`,
      [empId]
    );
    const overtime = await pool.query(
      `SELECT COUNT(*) AS total, MAX(created_at) AS last_updated
         FROM overtime_requests WHERE emp_id = $1 AND memo_attachment IS NOT NULL`,
      [empId]
    );
    return {
      [ARCHIVE_SLOTS.leave]: { count: Number(leave.rows[0]?.total) || 0, last_updated: leave.rows[0]?.last_updated || null },
      [ARCHIVE_SLOTS.overtime]: { count: Number(overtime.rows[0]?.total) || 0, last_updated: overtime.rows[0]?.last_updated || null },
    };
  }

  async function listLeave(empId) {
    const { rows } = await pool.query(
      `SELECT id, leave_id, leave_type, status, start_date::text AS start_date, end_date::text AS end_date,
              attachments, required_documents
         FROM leave_requests
        WHERE emp_id = $1 AND archived_at IS NULL AND jsonb_typeof(attachments) = 'array'
          AND jsonb_array_length(attachments) > 0
        ORDER BY created_at DESC, id DESC
        LIMIT ${MAX_LISTED}`,
      [empId]
    );
    return rows.flatMap(row => {
      const labels = new Map((Array.isArray(row.required_documents) ? row.required_documents : []).map(item => [item.kind, item.label]));
      const dates = row.start_date ? (row.end_date && row.end_date !== row.start_date ? `${row.start_date} to ${row.end_date}` : row.start_date) : 'no dates';
      return row.attachments.map(attachment => ({
        id: `leave-${row.id}-${attachment.id}`,
        source: 'leave',
        source_reference: row.leave_id,
        source_label: `${row.leave_id} · ${row.leave_type} · ${dates} · ${row.status}`,
        subfolder_slot: ARCHIVE_SLOTS.leave,
        document_type: 'Leave Supporting Document',
        title: labels.get(attachment.kind) || humanize(attachment.kind),
        filename: attachment.original_name,
        file_size: attachment.size,
        mime_type: attachment.mime,
        uploaded_by: attachment.uploaded_by,
        upload_date: attachment.uploaded_at,
        is_confidential: true,
        read_only: true,
        download_path: `/documents/archive/leave/${row.id}/${attachment.id}/download`,
      }));
    });
  }

  async function listOvertime(empId) {
    const { rows } = await pool.query(
      `SELECT id, overtime_id, overtime_date::text AS overtime_date, status, memo_attachment
         FROM overtime_requests
        WHERE emp_id = $1 AND memo_attachment IS NOT NULL
        ORDER BY created_at DESC, id DESC
        LIMIT ${MAX_LISTED}`,
      [empId]
    );
    return rows.map(row => ({
      id: `overtime-${row.id}-memo`,
      source: 'overtime',
      source_reference: row.overtime_id,
      source_label: `${row.overtime_id} · overtime on ${row.overtime_date} · ${row.status}`,
      subfolder_slot: ARCHIVE_SLOTS.overtime,
      document_type: 'Overtime Memo',
      title: `Memo for ${row.overtime_id}`,
      filename: row.memo_attachment.original_name,
      file_size: row.memo_attachment.size,
      mime_type: row.memo_attachment.mime,
      uploaded_by: row.memo_attachment.uploaded_by,
      upload_date: row.memo_attachment.uploaded_at,
      is_confidential: true,
      read_only: true,
      download_path: `/documents/archive/overtime/${row.id}/memo/download`,
    }));
  }

  // Newest first. Returns [] for a slot that is not an archive folder.
  async function list(empId, slot) {
    const source = SLOT_SOURCE[Number(slot)];
    if (!source) return [];
    const items = source === 'leave' ? await listLeave(empId) : await listOvertime(empId);
    return items.sort((a, b) => String(b.upload_date).localeCompare(String(a.upload_date)));
  }

  // Finds the stored file for a download. Returns null when the record, the file entry or the path is not valid.
  async function resolve(source, requestId, fileId) {
    if (!/^\d{1,9}$/.test(String(requestId))) return null;
    if (source === 'leave') {
      if (!/^[A-Za-z0-9-]{1,64}$/.test(String(fileId))) return null;
      const { rows } = await pool.query(
        'SELECT emp_id, attachments FROM leave_requests WHERE id = $1 AND archived_at IS NULL',
        [Number(requestId)]
      );
      const attachment = (Array.isArray(rows[0]?.attachments) ? rows[0].attachments : []).find(item => item.id === fileId);
      const filePath = attachment && contained(directories.leave, attachment.stored_name);
      return filePath ? { emp_id: rows[0].emp_id, filename: attachment.original_name, filePath, reference: `leave:${requestId}:${fileId}` } : null;
    }
    if (source === 'overtime') {
      if (fileId !== 'memo') return null;
      const { rows } = await pool.query(
        'SELECT emp_id, memo_attachment FROM overtime_requests WHERE id = $1',
        [Number(requestId)]
      );
      const memo = rows[0]?.memo_attachment;
      const filePath = memo && contained(directories.overtime, memo.stored_name);
      return filePath ? { emp_id: rows[0].emp_id, filename: memo.original_name, filePath, reference: `overtime:${requestId}:memo` } : null;
    }
    return null;
  }

  async function exists(filePath) {
    try {
      return (await fs.promises.stat(filePath)).isFile();
    } catch {
      return false;
    }
  }

  return { counts, list, resolve, exists };
}

module.exports = { createArchivedSourceDocuments, ARCHIVE_SLOTS, ARCHIVE_ONLY_SLOTS, SLOT_SOURCE };
