/**
 * SALN (Statement of Assets, Liabilities, and Net Worth) Routes
 *
 * Manages employee SALN submissions with row-level security:
 * - HR Administrators and Super Administrators can view/manage all records
 * - Regular employees can only view and manage their own records
 *
 * IMPORTANT: GET /compliance/:year is registered BEFORE GET /:id to prevent
 * Express from matching "compliance" as an id parameter.
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

// ---------------------------------------------------------------------------
// GET /api/saln — List SALN records
// Query params: emp_id, year, status
// Row-level security: non-HR users only see their own records
// ---------------------------------------------------------------------------
router.get('/', authenticate, async (req, res) => {
  try {
    const { emp_id, year, status } = req.query;

    const conditions = [];
    const params = [];

    if (emp_id) {
      params.push(emp_id);
      conditions.push(`sr.emp_id = $${params.length}`);
    }

    if (year) {
      params.push(parseInt(year, 10));
      conditions.push(`sr.year = $${params.length}`);
    }

    if (status) {
      params.push(status);
      conditions.push(`sr.status = $${params.length}`);
    }

    // Row-level security: non-HR users can only see their own records
    const isHR =
      req.user.role === 'Super Administrator' ||
      req.user.role === 'HR Administrator';

    if (!isHR) {
      params.push(req.user.emp_id);
      conditions.push(`sr.emp_id = $${params.length}`);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await pool.query(
      `SELECT
         sr.*,
         e.first_name,
         e.last_name,
         rv.first_name AS reviewer_first_name,
         rv.last_name  AS reviewer_last_name
       FROM saln_records sr
       JOIN employees e  ON e.emp_id  = sr.emp_id
       LEFT JOIN employees rv ON rv.emp_id = sr.reviewed_by
       ${whereClause}
       ORDER BY sr.year DESC, e.last_name ASC, e.first_name ASC`,
      params
    );

    res.json(result.rows);
  } catch (err) {
    console.error('GET /saln error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/saln/compliance/:year — Compliance report for a given year
// Returns all employees with their SALN submission status for the year
// Requires HR role
// MUST be registered BEFORE /:id to avoid "compliance" being matched as an id
// ---------------------------------------------------------------------------
router.get(
  '/compliance/:year',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      const year = parseInt(req.params.year, 10);

      if (isNaN(year)) {
        return res.status(400).json({ error: 'Invalid year parameter.' });
      }

      const result = await pool.query(
        `SELECT
           e.emp_id,
           e.first_name,
           e.last_name,
           e.department,
           e.status AS employee_status,
           sr.id AS saln_id,
           sr.year,
           sr.submission_date,
           sr.status AS saln_status,
           sr.reviewed_by,
           sr.reviewed_date,
           sr.net_worth,
           rv.first_name AS reviewer_first_name,
           rv.last_name  AS reviewer_last_name
         FROM employees e
         LEFT JOIN saln_records sr
           ON sr.emp_id = e.emp_id AND sr.year = $1
         LEFT JOIN employees rv ON rv.emp_id = sr.reviewed_by
         WHERE e.status = 'Active'
         ORDER BY e.last_name ASC, e.first_name ASC`,
        [year]
      );

      res.json(result.rows);
    } catch (err) {
      console.error('GET /saln/compliance/:year error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// GET /api/saln/:id — Get single SALN record
// Row-level security: non-HR users can only view their own records
// ---------------------------------------------------------------------------
router.get('/:id', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT
         sr.*,
         e.first_name,
         e.last_name
       FROM saln_records sr
       JOIN employees e ON e.emp_id = sr.emp_id
       WHERE sr.id = $1`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'SALN record not found.' });
    }

    const record = result.rows[0];

    // Row-level security: non-HR users can only view their own records
    const isHR =
      req.user.role === 'Super Administrator' ||
      req.user.role === 'HR Administrator';

    if (!isHR && record.emp_id !== req.user.emp_id) {
      return res.status(403).json({ error: 'Insufficient permissions.' });
    }

    res.json(record);
  } catch (err) {
    console.error('GET /saln/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/saln — Create SALN record
// Employees can create their own records; HR can create for any employee
// Status defaults to 'Pending'
// ---------------------------------------------------------------------------
router.post('/', authenticate, async (req, res) => {
  const {
    emp_id,
    year,
    submission_date,
    assets,
    liabilities,
    net_worth,
    business_interests,
    financial_connections,
    relatives_in_government,
    document_path,
    notes,
  } = req.body;

  if (!emp_id) {
    return res.status(400).json({ error: 'emp_id is required.' });
  }
  if (!year) {
    return res.status(400).json({ error: 'year is required.' });
  }

  // Non-HR users can only create records for themselves
  const isHR =
    req.user.role === 'Super Administrator' ||
    req.user.role === 'HR Administrator';

  if (!isHR && emp_id !== req.user.emp_id) {
    return res.status(403).json({ error: 'Insufficient permissions.' });
  }

  try {
    // Validate employee exists
    const empCheck = await pool.query(
      'SELECT emp_id FROM employees WHERE emp_id = $1',
      [emp_id]
    );
    if (empCheck.rows.length === 0) {
      return res.status(400).json({ error: 'Employee not found.' });
    }

    const result = await pool.query(
      `INSERT INTO saln_records
         (emp_id, year, submission_date, assets, liabilities, net_worth,
          business_interests, financial_connections, relatives_in_government,
          document_path, status, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'Pending', $11)
       RETURNING *`,
      [
        emp_id,
        year,
        submission_date || null,
        assets ? JSON.stringify(assets) : '{}',
        liabilities ? JSON.stringify(liabilities) : '{}',
        net_worth || null,
        business_interests ? JSON.stringify(business_interests) : '[]',
        financial_connections ? JSON.stringify(financial_connections) : '[]',
        relatives_in_government
          ? JSON.stringify(relatives_in_government)
          : '[]',
        document_path || null,
        notes || null,
      ]
    );

    const saln = result.rows[0];

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          null,
          'SALN_CREATED',
          'saln',
          saln.id.toString(),
          JSON.stringify({ emp_id: saln.emp_id, year: saln.year }),
          req.user.emp_id,
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.status(201).json(saln);
  } catch (err) {
    console.error('POST /saln error:', err);
    if (err.code === '23505') {
      return res
        .status(409)
        .json({ error: 'A SALN record for this employee and year already exists.' });
    }
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// PUT /api/saln/:id — Update SALN record
// Employees can update their own records; HR can update any
// When status is 'Approved' or 'Rejected', record reviewed_by and reviewed_date
// ---------------------------------------------------------------------------
router.put('/:id', authenticate, async (req, res) => {
  const {
    submission_date,
    assets,
    liabilities,
    net_worth,
    business_interests,
    financial_connections,
    relatives_in_government,
    document_path,
    status,
    notes,
  } = req.body;

  try {
    // Get existing record
    const oldResult = await pool.query(
      'SELECT * FROM saln_records WHERE id = $1',
      [req.params.id]
    );

    if (oldResult.rows.length === 0) {
      return res.status(404).json({ error: 'SALN record not found.' });
    }

    const oldRecord = oldResult.rows[0];

    // Row-level security: non-HR users can only update their own records
    const isHR =
      req.user.role === 'Super Administrator' ||
      req.user.role === 'HR Administrator';

    if (!isHR && oldRecord.emp_id !== req.user.emp_id) {
      return res.status(403).json({ error: 'Insufficient permissions.' });
    }

    // Non-HR employees cannot edit records that are Submitted, Under Review, or Approved
    const lockedStatuses = ['Submitted', 'Under Review', 'Approved', 'Rejected']
    if (!isHR && lockedStatuses.includes(oldRecord.status)) {
      return res.status(403).json({
        error: `This SALN record is ${oldRecord.status} and cannot be edited. Only HR can make changes at this stage.`
      });
    }

    // Non-HR employees cannot set status to HR-only values
    const hrOnlyStatuses = ['Under Review', 'Approved', 'Rejected', 'Returned for Revision']
    if (!isHR && status && hrOnlyStatuses.includes(status)) {
      return res.status(403).json({
        error: 'Insufficient permissions to set this status.'
      });
    }
    const isReviewed = status === 'Approved' || status === 'Rejected';

    // Build the UPDATE query explicitly to avoid COALESCE issues with the review fields
    const result = await pool.query(
      `UPDATE saln_records
       SET submission_date          = COALESCE($2, submission_date),
           assets                   = COALESCE($3, assets),
           liabilities              = COALESCE($4, liabilities),
           net_worth                = COALESCE($5, net_worth),
           business_interests       = COALESCE($6, business_interests),
           financial_connections    = COALESCE($7, financial_connections),
           relatives_in_government  = COALESCE($8, relatives_in_government),
           document_path            = COALESCE($9, document_path),
           status                   = COALESCE($10, status),
           notes                    = COALESCE($11, notes),
           reviewed_by              = CASE WHEN $10 IN ('Approved', 'Rejected') THEN $12 ELSE reviewed_by END,
           reviewed_date            = CASE WHEN $10 IN ('Approved', 'Rejected') THEN CURRENT_DATE ELSE reviewed_date END,
           updated_at               = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        req.params.id,
        submission_date !== undefined ? submission_date : null,
        assets !== undefined ? JSON.stringify(assets) : null,
        liabilities !== undefined ? JSON.stringify(liabilities) : null,
        net_worth !== undefined ? net_worth : null,
        business_interests !== undefined ? JSON.stringify(business_interests) : null,
        financial_connections !== undefined ? JSON.stringify(financial_connections) : null,
        relatives_in_government !== undefined ? JSON.stringify(relatives_in_government) : null,
        document_path !== undefined ? document_path : null,
        status !== undefined ? status : null,
        notes !== undefined ? notes : null,
        req.user.emp_id,
      ]
    );

    const updatedRecord = result.rows[0];

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          null,
          'SALN_UPDATED',
          'saln',
          updatedRecord.id.toString(),
          JSON.stringify({
            emp_id: updatedRecord.emp_id,
            year: updatedRecord.year,
            old_status: oldRecord.status,
            new_status: updatedRecord.status,
          }),
          req.user.emp_id,
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.json(updatedRecord);
  } catch (err) {
    console.error('PUT /saln/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// DELETE /api/saln/:id — Delete SALN record
// Requires HR role
// ---------------------------------------------------------------------------
router.delete(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      const result = await pool.query(
        'DELETE FROM saln_records WHERE id = $1 RETURNING *',
        [req.params.id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'SALN record not found.' });
      }

      const deletedRecord = result.rows[0];

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            null,
            'SALN_DELETED',
            'saln',
            deletedRecord.id.toString(),
            JSON.stringify({
              emp_id: deletedRecord.emp_id,
              year: deletedRecord.year,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.json({ message: 'SALN record deleted successfully.' });
    } catch (err) {
      console.error('DELETE /saln/:id error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

module.exports = router;
