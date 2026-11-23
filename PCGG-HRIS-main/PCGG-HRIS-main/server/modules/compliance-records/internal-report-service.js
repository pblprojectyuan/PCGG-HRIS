const { createAdministrativeCaseService } = require('./administrative-case-service');
const { manilaToday } = require('../../utils/manila-date');
const { boundedRows } = require('../../utils/resource-limits');

const REVIEWERS = new Set(['HR Administrator', 'Super Administrator']);

function failure(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function text(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw failure(`${label} is required and must be ${max} characters or fewer.`);
  }
  return value.trim();
}

function createInternalReportService(pool) {
  async function searchSubjects(search) {
    const query = text(search, 'Search', 100);
    if (query.length < 2) throw failure('Enter at least two characters.');
    const result = await pool.query(
      `SELECT emp_id, first_name, last_name FROM employees
       WHERE strpos(lower(first_name || ' ' || last_name || ' ' || emp_id), lower($1)) > 0
          OR strpos(lower(last_name || ', ' || first_name), lower($1)) > 0
       ORDER BY last_name, first_name, emp_id LIMIT 30`, [query]
    );
    return result.rows;
  }

  async function submit(user, data = {}) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw failure('Invalid request body.');
    const title = text(data.title, 'Title', 200);
    const description = text(data.description, 'Description', 10000);
    const subjects = data.subject_emp_ids === undefined ? [] : data.subject_emp_ids;
    if (!Array.isArray(subjects) || subjects.length > 20 ||
        subjects.some(id => typeof id !== 'string' || !id.trim() || id.length > 100) ||
        new Set(subjects).size !== subjects.length) {
      throw failure('Select up to 20 distinct employees.');
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (subjects.length) {
        const found = await client.query('SELECT emp_id FROM employees WHERE emp_id = ANY($1::text[])', [subjects]);
        if (found.rows.length !== subjects.length) throw failure('A selected employee was not found.');
      }
      const { rows } = await client.query(
        `INSERT INTO internal_reports (filed_by, subject_emp_ids, filed_subject_emp_ids, title, description)
         VALUES ($1, $2::text[], $2::text[], $3, $4) RETURNING id, title, description, status, created_at`,
        [user.emp_id, subjects, title, description]
      );
      await client.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, performed_by, created_at)
         VALUES ($1, 'INTERNAL_REPORT_SUBMITTED', 'internal_report', $2, $1, NOW())`,
        [user.emp_id, String(rows[0].id)]
      );
      await client.query('COMMIT');
      return rows[0];
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        console.error('Internal report rollback failed:', rollbackError.message);
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async function listOwn(user) {
    const { rows } = await pool.query(
      `SELECT r.id, r.title, r.description, r.status, r.created_at, r.updated_at,
              r.filed_subject_emp_ids,
              ARRAY(SELECT s.first_name || ' ' || s.last_name || ' (' || s.emp_id || ')'
                    FROM employees s WHERE s.emp_id = ANY(r.filed_subject_emp_ids)
                    ORDER BY s.last_name, s.first_name) AS filed_subject_names
       FROM internal_reports r WHERE r.filed_by = $1 ORDER BY r.created_at DESC LIMIT 1001`, [user.emp_id]
    );
    return boundedRows(rows, 1000, 'Your reports');
  }

  async function listReview(user) {
    if (!REVIEWERS.has(user.role)) throw failure('Access denied.', 403);
    const { rows } = await pool.query(
      `WITH selected AS (
         (SELECT * FROM internal_reports r WHERE r.status = 'Pending'
          AND NOT ($1 = ANY(r.subject_emp_ids)) AND r.filed_by <> $1
          ORDER BY r.created_at DESC LIMIT 1001)
         UNION ALL
         (SELECT * FROM internal_reports r WHERE r.status <> 'Pending'
          AND NOT ($1 = ANY(r.subject_emp_ids)) AND r.filed_by <> $1
          ORDER BY r.created_at DESC LIMIT 100)
       )
       SELECT r.id, r.title, r.description, r.subject_emp_ids, r.status, r.created_at,
              r.reviewed_by, r.reviewed_at, r.review_remarks, r.case_id, r.filed_by,
              e.first_name || ' ' || e.last_name AS reporter_name,
              ARRAY(SELECT s.first_name || ' ' || s.last_name || ' (' || s.emp_id || ')'
                    FROM employees s WHERE s.emp_id = ANY(r.subject_emp_ids)
                    ORDER BY s.last_name, s.first_name) AS subject_names
       FROM selected r JOIN employees e ON e.emp_id = r.filed_by
       ORDER BY CASE WHEN r.status = 'Pending' THEN 0 ELSE 1 END, r.created_at DESC`,
      [user.emp_id]
    );
    boundedRows(rows.filter(row => row.status === 'Pending'), 1000, 'Pending report review list');
    return rows;
  }

  async function review(user, id, data = {}) {
    if (!REVIEWERS.has(user.role)) throw failure('Access denied.', 403);
    if (!/^[1-9]\d{0,18}$/.test(String(id)) || BigInt(id) > 9223372036854775807n) throw failure('Invalid report ID.');
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw failure('Invalid request body.');
    if (!['Open Case', 'Close'].includes(data.action)) throw failure('Invalid review action.');
    const remarks = data.remarks == null || data.remarks === '' ? null : text(data.remarks, 'Remarks', 2000);
    if (data.action === 'Close' && !remarks) throw failure('Closing remarks are required.');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query('SELECT * FROM internal_reports WHERE id = $1 FOR UPDATE', [id]);
      const report = rows[0];
      if (!report) throw failure('Report not found.', 404);
      if (report.filed_by === user.emp_id || report.subject_emp_ids.includes(user.emp_id)) {
        throw failure('Access denied.', 403);
      }
      if (report.status !== 'Pending') throw failure('Report is no longer pending.', 409);
      let status = 'Closed';
      let caseId = null;
      let reviewRequestId = null;
      let subjects = report.subject_emp_ids;
      if (data.action === 'Open Case') {
        const target = text(data.emp_id, 'Case employee', 100);
        if (target === user.emp_id) throw failure('You cannot process a case concerning yourself.', 403);
        if (!subjects.includes(target)) {
          if (subjects.length >= 20) throw failure('A report can name at most 20 employees.');
          subjects = [...subjects, target];
        }
        const payload = {
          emp_id: target, case_type: text(data.case_type, 'Case type', 100),
          severity: data.severity, filed_date: manilaToday(), filed_by: report.filed_by,
          description: report.description, status: 'Under Investigation',
        };
        const record = await createAdministrativeCaseService(client, { strictAudit: true }).createCase(user, payload);
        caseId = record.id;
        status = 'Case Opened';
      }
      const result = await client.query(
        `UPDATE internal_reports SET status = $2, subject_emp_ids = $3::text[], review_remarks = $4,
         reviewed_by = $5, reviewed_at = now(), review_request_id = $6, case_id = $7, updated_at = now()
         WHERE id = $1 RETURNING id, status`, [id, status, subjects, remarks, user.emp_id, reviewRequestId, caseId]
      );
      await client.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, performed_by, created_at)
         VALUES (NULL, $1, 'internal_report', $2, $3, NOW())`,
        [data.action === 'Close' ? 'INTERNAL_REPORT_CLOSED' : 'INTERNAL_REPORT_ESCALATED', String(id), user.emp_id]
      );
      await client.query('COMMIT');
      return result.rows[0];
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        console.error('Internal report review rollback failed:', rollbackError.message);
      }
      throw err;
    } finally {
      client.release();
    }
  }
  return { searchSubjects, submit, listOwn, listReview, review };
}

module.exports = { createInternalReportService };
