/**
 * Administrative Cases Routes
 *
 * Manages employee administrative cases including disciplinary actions and investigations.
 * All endpoints require HR Administrator or Super Administrator role.
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

// ---------------------------------------------------------------------------
// GET /api/administrative-cases — List cases
// Query params: emp_id, status, severity, date_from, date_to
// ---------------------------------------------------------------------------
router.get(
  '/',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      const { emp_id, status, severity, date_from, date_to } = req.query;

      const conditions = [];
      const params = [];

      if (emp_id) {
        params.push(emp_id);
        conditions.push(`ac.emp_id = $${params.length}`);
      }

      if (status) {
        params.push(status);
        conditions.push(`ac.status = $${params.length}`);
      }

      if (severity) {
        params.push(severity);
        conditions.push(`ac.severity = $${params.length}`);
      }

      if (date_from) {
        params.push(date_from);
        conditions.push(`ac.filed_date >= $${params.length}`);
      }

      if (date_to) {
        params.push(date_to);
        conditions.push(`ac.filed_date <= $${params.length}`);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

      const result = await pool.query(
        `SELECT
           ac.*,
           e.first_name,
           e.last_name
         FROM administrative_cases ac
         JOIN employees e ON e.emp_id = ac.emp_id
         ${whereClause}
         ORDER BY ac.filed_date DESC, ac.id DESC`,
        params
      );

      res.json(result.rows);
    } catch (err) {
      console.error('GET /administrative-cases error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// GET /api/administrative-cases/:id — Get single case
// ---------------------------------------------------------------------------
router.get(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      const result = await pool.query(
        `SELECT
           ac.*,
           e.first_name,
           e.last_name
         FROM administrative_cases ac
         JOIN employees e ON e.emp_id = ac.emp_id
         WHERE ac.id = $1`,
        [req.params.id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Administrative case not found.' });
      }

      res.json(result.rows[0]);
    } catch (err) {
      console.error('GET /administrative-cases/:id error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// POST /api/administrative-cases — Create case
// Auto-generates case_number; sets is_confidential = true by default
// ---------------------------------------------------------------------------
router.post(
  '/',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    const {
      emp_id,
      case_type,
      severity,
      filed_date,
      filed_by,
      description,
      status,
      resolution,
      resolution_date,
      resolved_by,
      penalty,
      documents,
    } = req.body;

    try {
      // Generate case number
      const caseNumberResult = await pool.query(
        `SELECT 'CASE-' || EXTRACT(YEAR FROM NOW()) || '-' || LPAD(
           (SELECT COUNT(*) + 1 FROM administrative_cases
            WHERE EXTRACT(YEAR FROM filed_date) = EXTRACT(YEAR FROM NOW()))::text, 4, '0') AS case_number`
      );
      const case_number = caseNumberResult.rows[0].case_number;

      const result = await pool.query(
        `INSERT INTO administrative_cases
           (case_number, emp_id, case_type, severity, filed_date, filed_by,
            description, status, resolution, resolution_date, resolved_by,
            penalty, documents, is_confidential)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, TRUE)
         RETURNING *`,
        [
          case_number,
          emp_id,
          case_type,
          severity || 'Minor',
          filed_date,
          filed_by || null,
          description || null,
          status || 'Under Investigation',
          resolution || null,
          resolution_date || null,
          resolved_by || null,
          penalty || null,
          documents ? JSON.stringify(documents) : '[]',
        ]
      );

      const adminCase = result.rows[0];

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            null,
            'CASE_CREATED',
            'administrative_case',
            adminCase.id.toString(),
            JSON.stringify({
              case_number: adminCase.case_number,
              emp_id: adminCase.emp_id,
              case_type: adminCase.case_type,
              severity: adminCase.severity,
              status: adminCase.status,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.status(201).json(adminCase);
    } catch (err) {
      console.error('POST /administrative-cases error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/administrative-cases/:id — Update case
// When status = 'Resolved', requires resolution text and resolution_date
// ---------------------------------------------------------------------------
router.put(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    const {
      case_type,
      severity,
      filed_date,
      filed_by,
      description,
      status,
      resolution,
      resolution_date,
      resolved_by,
      penalty,
      documents,
      is_confidential,
    } = req.body;

    // Validate resolution fields when status is Resolved
    if (status === 'Resolved') {
      if (!resolution || !resolution_date) {
        return res.status(400).json({
          error: 'Resolution text and date are required when status is Resolved.',
        });
      }
    }

    try {
      // Get old values before update
      const oldResult = await pool.query(
        'SELECT * FROM administrative_cases WHERE id = $1',
        [req.params.id]
      );

      if (oldResult.rows.length === 0) {
        return res.status(404).json({ error: 'Administrative case not found.' });
      }

      const oldCase = oldResult.rows[0];

      const result = await pool.query(
        `UPDATE administrative_cases
         SET case_type       = COALESCE($2, case_type),
             severity        = COALESCE($3, severity),
             filed_date      = COALESCE($4, filed_date),
             filed_by        = COALESCE($5, filed_by),
             description     = COALESCE($6, description),
             status          = COALESCE($7, status),
             resolution      = COALESCE($8, resolution),
             resolution_date = COALESCE($9, resolution_date),
             resolved_by     = COALESCE($10, resolved_by),
             penalty         = COALESCE($11, penalty),
             documents       = COALESCE($12, documents),
             is_confidential = COALESCE($13, is_confidential),
             updated_at      = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          req.params.id,
          case_type,
          severity,
          filed_date,
          filed_by,
          description,
          status,
          resolution,
          resolution_date,
          resolved_by,
          penalty,
          documents ? JSON.stringify(documents) : undefined,
          is_confidential,
        ]
      );

      const updatedCase = result.rows[0];

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            null,
            'CASE_UPDATED',
            'administrative_case',
            updatedCase.id.toString(),
            JSON.stringify({
              case_number: updatedCase.case_number,
              emp_id: updatedCase.emp_id,
              old_status: oldCase.status,
              new_status: updatedCase.status,
              severity: updatedCase.severity,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.json(updatedCase);
    } catch (err) {
      console.error('PUT /administrative-cases/:id error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// DELETE /api/administrative-cases/:id — Delete case
// Returns 404 if not found, 200 with success message on success
// ---------------------------------------------------------------------------
router.delete(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      const result = await pool.query(
        'DELETE FROM administrative_cases WHERE id = $1 RETURNING *',
        [req.params.id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Administrative case not found.' });
      }

      const deletedCase = result.rows[0];

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            null,
            'CASE_DELETED',
            'administrative_case',
            deletedCase.id.toString(),
            JSON.stringify({
              case_number: deletedCase.case_number,
              emp_id: deletedCase.emp_id,
              case_type: deletedCase.case_type,
              status: deletedCase.status,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.json({ message: 'Administrative case deleted successfully.' });
    } catch (err) {
      console.error('DELETE /administrative-cases/:id error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

module.exports = router;
