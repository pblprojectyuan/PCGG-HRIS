const { createAdministrativeCaseService } = require('./administrative-case-service');
const { createLicenseService } = require('./license-service');

const FIELDS = {
  case: ['emp_id', 'case_type', 'severity', 'filed_date', 'filed_by', 'description',
    'status', 'resolution', 'resolution_date', 'resolved_by', 'penalty', 'documents'],
  license: ['emp_id', 'pds_eligibility_id', 'issuing_authority', 'issue_date',
    'status', 'notes', 'document_path'],
};

function error(message, status) {
  return Object.assign(new Error(message), { status });
}

function createComplianceReviewService(pool) {
  function checkKind(kind) {
    if (!Object.hasOwn(FIELDS, kind)) throw error('Invalid request type.', 400);
  }

  async function submit(kind, user, data) {
    checkKind(kind);
    if (user.role !== 'Super Administrator') throw error('Access denied.', 403);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw error('Invalid request body.', 400);
    const payload = Object.fromEntries(FIELDS[kind].filter(key => data[key] !== undefined).map(key => [key, data[key]]));
    if (Buffer.byteLength(JSON.stringify(payload), 'utf8') > 65536) throw error('Request is too large.', 400);
    let snapshot = null;
    if (kind === 'case') {
      await createAdministrativeCaseService(pool).validateNewCase(payload);
    } else {
      snapshot = (await createLicenseService(pool).validateNewLicense(payload)).eligibility;
    }
    const result = await pool.query(
      `INSERT INTO compliance_review_requests (kind, emp_id, filed_by, payload, eligibility_snapshot)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb) RETURNING id, kind, emp_id, filed_by, status, created_at`,
      [kind, payload.emp_id, user.emp_id, JSON.stringify(payload), snapshot ? JSON.stringify(snapshot) : null]
    );
    return result.rows[0];
  }

  async function list(kind, user) {
    checkKind(kind);
    if (!['HR Administrator', 'Super Administrator'].includes(user.role)) throw error('Access denied.', 403);
    const result = await pool.query(
      `WITH selected AS (
         (SELECT * FROM compliance_review_requests cr WHERE kind = $1 AND status = 'Pending'
          AND NOT EXISTS (SELECT 1 FROM internal_reports ir WHERE ir.id = cr.internal_report_id
            AND (ir.filed_by = $2 OR $2 = ANY(ir.subject_emp_ids)))
          ORDER BY created_at DESC, id DESC LIMIT 1001)
         UNION ALL
         (SELECT * FROM compliance_review_requests cr WHERE kind = $1 AND status <> 'Pending'
          AND NOT EXISTS (SELECT 1 FROM internal_reports ir WHERE ir.id = cr.internal_report_id
            AND (ir.filed_by = $2 OR $2 = ANY(ir.subject_emp_ids)))
          ORDER BY created_at DESC, id DESC LIMIT 100)
       )
       SELECT r.*, e.first_name || ' ' || e.last_name AS employee_name
       FROM selected r JOIN employees e ON e.emp_id = r.emp_id
       ORDER BY r.created_at DESC, r.id DESC`, [kind, user.emp_id]
    );
    if (result.rows.filter(row => row.status === 'Pending').length > 1000) {
      throw error('Too many pending review requests; contact an administrator.', 400);
    }
    return result.rows.map(row => ({ ...row,
      can_review: row.status === 'Pending' && user.role === 'HR Administrator' &&
        row.emp_id !== user.emp_id && row.filed_by !== user.emp_id }));
  }

  async function review(kind, id, user, data = {}) {
    checkKind(kind);
    if (user.role !== 'HR Administrator') throw error('Only an HR Administrator can review this request.', 403);
    if (!['Approved', 'Rejected'].includes(data.status)) throw error('Invalid review status.', 400);
    if (data.remarks != null && typeof data.remarks !== 'string') throw error('Remarks must be text.', 400);
    const remarks = (data.remarks || '').trim();
    if (remarks.length > 2000) throw error('Remarks must be 2000 characters or fewer.', 400);
    if (data.status === 'Rejected' && !remarks) throw error('Rejection remarks are required.', 400);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        'SELECT * FROM compliance_review_requests WHERE id = $1 AND kind = $2 FOR UPDATE', [id, kind]
      );
      const request = rows[0];
      if (!request) throw error('Review request not found.', 404);
      if (request.status !== 'Pending') throw error('Request has already been reviewed.', 409);
      if (request.emp_id === user.emp_id || request.filed_by === user.emp_id) throw error('Access denied.', 403);
      if (request.internal_report_id) {
        const report = await client.query('SELECT * FROM internal_reports WHERE id = $1 FOR UPDATE', [request.internal_report_id]);
        const linked = report.rows[0];
        if (!linked || linked.filed_by === user.emp_id || linked.subject_emp_ids.includes(user.emp_id)) {
          throw error('Access denied.', 403);
        }
        if (String(linked.review_request_id) !== String(request.id) || linked.status !== 'Awaiting HR Approval') {
          throw error('The linked report is no longer awaiting this review.', 409);
        }
      }
      let resultId = null;
      if (data.status === 'Approved') {
        const record = kind === 'case'
          ? await createAdministrativeCaseService(client, { strictAudit: true }).createCase(user, request.payload, { approvedRequest: true })
          : await createLicenseService(client, { strictAudit: true }).createLicense(user, request.payload, { expectedEligibility: request.eligibility_snapshot });
        resultId = record.id;
      }
      const result = await client.query(
        `UPDATE compliance_review_requests SET status = $2, reviewed_by = $3, review_remarks = $4,
         reviewed_at = now(), result_id = $5 WHERE id = $1 RETURNING *`,
        [id, data.status, user.emp_id, remarks || null, resultId]
      );
      if (request.internal_report_id) {
        await client.query(
          `UPDATE internal_reports SET status = $2, case_id = $3, updated_at = now()
           WHERE id = $1`,
          [request.internal_report_id, data.status === 'Approved' ? 'Case Opened' : 'Pending', resultId]
        );
      }
      await client.query('COMMIT');
      return result.rows[0];
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        console.error('Compliance review rollback failed:', rollbackError.message);
      }
      throw err;
    } finally {
      client.release();
    }
  }

  return { submit, list, review };
}

module.exports = { createComplianceReviewService };
