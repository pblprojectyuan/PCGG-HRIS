/**
 * Leave Request Routes
 * 
 * GET  /api/leaves             — Get leave requests (filters: emp_id, status)
 * POST /api/leaves             — Create new leave request
 * PUT  /api/leaves/:id         — Update leave request
 * PUT  /api/leaves/:id/approve — Approve/reject leave
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HR_ROLES, LEAVE_APPROVER_ROLES, isHR, isSelf } = require('../middleware/access');
const { validateLeaveRequest } = require('../middleware/validate');
const path = require('path');
const fs = require('fs');

// GET /api/leaves?emp_id=PCGG-2024-001&status=Pending
router.get('/', authenticate, async (req, res) => {
  try {
    let query = 'SELECT lr.* FROM leave_requests lr';
    const params = [];
    let paramCount = 0;
    
    // SECURITY: Department Supervisors can only see their department's leave requests
    if (req.user.role === 'Department Supervisor') {
      query += ' JOIN employees e ON lr.emp_id = e.emp_id WHERE e.department = $1';
      paramCount++;
      params.push(req.user.department);
    } else if (!isHR(req.user) && req.user.role !== 'Payroll Officer') {
      query += ' WHERE 1=1';
      paramCount++;
      query += ` AND lr.emp_id = $${paramCount}`;
      params.push(req.user.emp_id);
    } else {
      query += ' WHERE 1=1';
    }

    if (req.query.emp_id) {
      if (!isHR(req.user) && req.user.role !== 'Payroll Officer' && req.query.emp_id !== req.user.emp_id) {
        return res.status(403).json({ error: 'Access denied.' });
      }
      paramCount++;
      query += ` AND lr.emp_id = $${paramCount}`;
      params.push(req.query.emp_id);
    }

    if (req.query.status) {
      paramCount++;
      query += ` AND lr.status = $${paramCount}`;
      params.push(req.query.status);
    }

    query += ' ORDER BY lr.date_filed DESC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /leaves error:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/leaves
router.post('/', authenticate, validateLeaveRequest, async (req, res) => {
  let { emp_id, office_department, position_at_filing, salary_at_filing, leave_type, leave_details, start_date, end_date, days, reason, commutation, status, date_filed } = req.body;

  if (!isHR(req.user) && emp_id !== req.user.emp_id) {
    return res.status(403).json({ error: 'You can only file leave requests for yourself.' });
  }
  if (!isHR(req.user)) {
    emp_id = req.user.emp_id;
  }

  try {
    // Generate shorter leave_id that fits in VARCHAR(20)
    const timestamp = Date.now().toString().slice(-8); // Last 8 digits
    const empNum = emp_id.split('-').pop(); // Get "001" from "PCGG-2024-001"
    const leave_id = `LV${empNum}${timestamp}`; // e.g., "LV00112345678" (12 chars)

    const result = await pool.query(
      `INSERT INTO leave_requests (leave_id, emp_id, office_department, position_at_filing, salary_at_filing,
       leave_type, leave_details, start_date, end_date, days, reason, commutation, status, date_filed)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING *`,
      [leave_id, emp_id, office_department, position_at_filing, salary_at_filing,
       leave_type, leave_details ? JSON.stringify(leave_details) : null,
       start_date, end_date, days, reason, commutation, status || 'Pending', date_filed]
    );

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          emp_id,
          'LEAVE_SUBMITTED',
          'leave_request',
          leave_id,
          JSON.stringify({ leave_type, start_date, end_date, days }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /leaves error:', err);
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/leaves/:id
router.put('/:id', authenticate, async (req, res) => {
  const data = req.body;

  try {
    const existing = await pool.query(
      'SELECT emp_id, status FROM leave_requests WHERE leave_id = $1',
      [req.params.id]
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Leave request not found.' });
    }
    const leaveRow = existing.rows[0];
    if (!isHR(req.user) && !isSelf(req.user, leaveRow.emp_id)) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    if (!isHR(req.user) && leaveRow.status !== 'Pending') {
      return res.status(403).json({ error: 'Only pending leave requests can be updated.' });
    }

    const result = await pool.query(
      `UPDATE leave_requests SET
        status = COALESCE($2, status),
        approved_by = COALESCE($3, approved_by),
        approved_date = COALESCE($4, approved_date),
        hr_action = COALESCE($5, hr_action)
       WHERE leave_id = $1
       RETURNING *`,
      [req.params.id, data.status, data.approved_by, data.approved_date,
       data.hr_action ? JSON.stringify(data.hr_action) : null]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Leave request not found.' });
    }

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          result.rows[0].emp_id,
          'LEAVE_UPDATED',
          'leave_request',
          req.params.id,
          JSON.stringify({ status: data.status, approved_by: data.approved_by }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('PUT /leaves/:id error:', err);
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/leaves/:id/approve — Approve or reject and update leave balances
router.put('/:id/approve', authenticate, requireRole(...LEAVE_APPROVER_ROLES), async (req, res) => {
  const { approved, approverId, hr_action } = req.body;
  const resolvedApprover = req.user.emp_id;

  try {
    await pool.query('BEGIN');

    // Get the leave request
    const leaveResult = await pool.query(
      'SELECT * FROM leave_requests WHERE leave_id = $1',
      [req.params.id]
    );

    if (leaveResult.rows.length === 0) {
      await pool.query('ROLLBACK');
      return res.status(404).json({ error: 'Leave request not found.' });
    }

    const leave = leaveResult.rows[0];

    // Update leave request status
    await pool.query(
      `UPDATE leave_requests SET
        status = $2,
        approved_by = $3,
        approved_date = $4,
        hr_action = $5
       WHERE leave_id = $1`,
      [
        req.params.id,
        approved ? 'Approved' : 'Rejected',
        resolvedApprover,
        new Date().toISOString().split('T')[0],
        hr_action ? JSON.stringify(hr_action) : null
      ]
    );

    // If approved, deduct from leave balance
    if (approved) {
      const balanceColumn = leave.leave_type === 'Vacation Leave' ? 'vacation_leave' : 'sick_leave';
      await pool.query(
        `UPDATE leave_balances SET 
          ${balanceColumn} = GREATEST(0, ${balanceColumn} - $2),
          updated_at = NOW()
         WHERE emp_id = $1`,
        [leave.emp_id, leave.days]
      );
    }

    // ── Auto-save medical certificate to Document Repository ─────────────────
    if (approved) {
      try {
        // PostgreSQL JSONB comes back as a parsed object; handle both cases
        let leaveDetails = leave.leave_details
        if (typeof leaveDetails === 'string') {
          try { leaveDetails = JSON.parse(leaveDetails) } catch { leaveDetails = {} }
        }
        leaveDetails = leaveDetails || {}

        const medCert = leaveDetails.med_cert
        const isMedCertLeave = ['Sick Leave', 'Special Leave Benefits for Women'].includes(leave.leave_type)

        console.log(`[MedCert] leave_type=${leave.leave_type}, isMedCertLeave=${isMedCertLeave}, hasMedCert=${!!medCert}, hasDataUrl=${!!(medCert && medCert.dataUrl)}`)

        if (medCert && medCert.dataUrl && isMedCertLeave) {
          const matches = medCert.dataUrl.match(/^data:([^;]+);base64,(.+)$/)
          console.log(`[MedCert] dataUrl regex match=${!!matches}, mimeType=${matches ? matches[1] : 'none'}`)

          if (matches) {
            const mimeType = matches[1]
            const base64Data = matches[2]
            const fileBuffer = Buffer.from(base64Data, 'base64')

            const extMap = {
              'image/jpeg': '.jpg',
              'image/jpg': '.jpg',
              'image/png': '.png',
              'application/pdf': '.pdf'
            }
            const ext = extMap[mimeType] || path.extname(medCert.name || '.pdf')
            const uniqueFilename = `medcert-${leave.leave_id}-${Date.now()}${ext}`

            const uploadsDir = path.join(__dirname, '..', 'uploads', 'documents')
            if (!fs.existsSync(uploadsDir)) {
              fs.mkdirSync(uploadsDir, { recursive: true })
            }

            const filePath = path.join(uploadsDir, uniqueFilename)
            fs.writeFileSync(filePath, fileBuffer)
            console.log(`[MedCert] File written: ${filePath} (${fileBuffer.length} bytes)`)

            const leaveStart = leave.start_date ? leave.start_date.toString().split('T')[0] : ''
            const leaveEnd   = leave.end_date   ? leave.end_date.toString().split('T')[0]   : ''
            const docTitle   = `Med Cert — ${leave.leave_type} (${leaveStart} to ${leaveEnd})`

            const docResult = await pool.query(
              `INSERT INTO employee_documents
                 (emp_id, document_type, title, description, filename, file_path,
                  file_size, mime_type, uploaded_by, is_confidential)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
               RETURNING id`,
              [
                leave.emp_id,
                'Medical Certificate',
                docTitle,
                `Auto-saved from leave request ${leave.leave_id}. Approved by ${approverId}.`,
                medCert.name || uniqueFilename,
                uniqueFilename,
                fileBuffer.length,
                mimeType,
                req.user.emp_id,
                false
              ]
            )
            console.log(`[MedCert] Saved to employee_documents id=${docResult.rows[0].id}`)

            await pool.query(
              `INSERT INTO document_access_log (document_id, accessed_by, action, ip_address)
               VALUES ($1, $2, $3, $4)`,
              [docResult.rows[0].id, req.user.emp_id, 'UPLOAD', req.ip]
            )

            // Replace the base64 dataUrl in leave_details with a reference to the saved document
            // This keeps the leave record lean while preserving the link
            const updatedDetails = {
              ...leaveDetails,
              med_cert: {
                name: medCert.name || uniqueFilename,
                size: fileBuffer.length,
                document_id: docResult.rows[0].id,
                saved_to_repository: true
                // dataUrl intentionally removed — file is now in document repository
              }
            }
            await pool.query(
              'UPDATE leave_requests SET leave_details = $2 WHERE leave_id = $1',
              [leave.leave_id, JSON.stringify(updatedDetails)]
            )
            console.log(`[MedCert] leave_details updated to remove base64, document_id=${docResult.rows[0].id}`)
          }
        }
      } catch (medCertError) {
        console.error('[MedCert] Error auto-saving med cert to document repository:', medCertError)
      }
    }
    // ── End med cert auto-save ────────────────────────────────────────────────

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          leave.emp_id,
          approved ? 'LEAVE_APPROVED' : 'LEAVE_REJECTED',
          'leave_request',
          req.params.id,
          JSON.stringify({ 
            approved_by: approverId, 
            hr_action: hr_action,
            leave_type: leave.leave_type,
            days: leave.days
          }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    await pool.query('COMMIT');

    res.json({ message: `Leave ${approved ? 'approved' : 'rejected'} successfully.` });
  } catch (err) {
    await pool.query('ROLLBACK');
    console.error('PUT /leaves/:id/approve error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
