/**
 * License Renewals Routes
 *
 * Manages employee professional licenses and certifications.
 * Expiry classification logic is exported as a named function for independent testing.
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

/**
 * Classify a license expiration date relative to today.
 *
 * @param {Date|string} expirationDate - The license expiration date
 * @param {Date} today - The reference date (defaults to now; pass explicitly for testing)
 * @returns {{ status: string, days_until_expiry: number }}
 *   status: "Expired" | "Expiring Soon" | "Due Soon" | "Active"
 *   days_until_expiry: integer (negative when already expired)
 */
function classifyExpiry(expirationDate, today) {
  const expDate = new Date(expirationDate);
  const refDate = today instanceof Date ? today : new Date(today);

  // Normalise both to midnight UTC so we compare calendar days only
  const expMidnight = new Date(Date.UTC(expDate.getUTCFullYear(), expDate.getUTCMonth(), expDate.getUTCDate()));
  const todayMidnight = new Date(Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), refDate.getUTCDate()));

  const msPerDay = 24 * 60 * 60 * 1000;
  const days = Math.round((expMidnight - todayMidnight) / msPerDay);

  let status;
  if (days < 0) {
    status = 'Expired';
  } else if (days <= 30) {
    status = 'Expiring Soon';
  } else if (days <= 90) {
    status = 'Due Soon';
  } else {
    status = 'Active';
  }

  return { status, days_until_expiry: days };
}

// ---------------------------------------------------------------------------
// GET /api/licenses — List licenses
// Query params: emp_id, status, expiring_soon (days)
// ---------------------------------------------------------------------------
router.get('/', authenticate, async (req, res) => {
  try {
    const { emp_id, status, expiring_soon } = req.query;

    const conditions = [];
    const params = [];

    if (emp_id) {
      params.push(emp_id);
      conditions.push(`el.emp_id = $${params.length}`);
    }

    if (status) {
      params.push(status);
      conditions.push(`el.status = $${params.length}`);
    }

    if (expiring_soon) {
      const days = parseInt(expiring_soon, 10);
      if (!isNaN(days)) {
        params.push(days);
        conditions.push(`el.expiration_date IS NOT NULL AND el.expiration_date <= (CURRENT_DATE + ($${params.length} || ' days')::INTERVAL)`);
        conditions.push(`el.expiration_date >= CURRENT_DATE`);
      }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await pool.query(
      `SELECT
         el.*,
         e.first_name,
         e.last_name,
         e.department
       FROM employee_licenses el
       JOIN employees e ON e.emp_id = el.emp_id
       ${whereClause}
       ORDER BY el.expiration_date ASC NULLS LAST, el.id ASC`,
      params
    );

    const today = new Date();
    const rows = result.rows.map((row) => {
      if (row.expiration_date) {
        const { status: expiry_status, days_until_expiry } = classifyExpiry(row.expiration_date, today);
        return { ...row, expiry_status, days_until_expiry };
      }
      return { ...row, expiry_status: null, days_until_expiry: null };
    });

    res.json(rows);
  } catch (err) {
    console.error('GET /licenses error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/licenses/:id — Get single license
// ---------------------------------------------------------------------------
router.get('/:id', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT
         el.*,
         e.first_name,
         e.last_name,
         e.department
       FROM employee_licenses el
       JOIN employees e ON e.emp_id = el.emp_id
       WHERE el.id = $1`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'License not found.' });
    }

    const row = result.rows[0];
    if (row.expiration_date) {
      const { status: expiry_status, days_until_expiry } = classifyExpiry(row.expiration_date, new Date());
      return res.json({ ...row, expiry_status, days_until_expiry });
    }

    res.json({ ...row, expiry_status: null, days_until_expiry: null });
  } catch (err) {
    console.error('GET /licenses/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/licenses — Create license record
// ---------------------------------------------------------------------------
router.post(
  '/',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    const {
      emp_id,
      license_type,
      license_number,
      issuing_authority,
      issue_date,
      expiration_date,
      status,
      document_path,
      notes,
    } = req.body;

    if (!emp_id) {
      return res.status(400).json({ error: 'emp_id is required.' });
    }
    if (!license_type) {
      return res.status(400).json({ error: 'license_type is required.' });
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
        `INSERT INTO employee_licenses
           (emp_id, license_type, license_number, issuing_authority,
            issue_date, expiration_date, status, document_path, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [
          emp_id,
          license_type,
          license_number || null,
          issuing_authority || null,
          issue_date || null,
          expiration_date || null,
          status || 'Active',
          document_path || null,
          notes || null,
        ]
      );

      const license = result.rows[0];

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            null,
            'LICENSE_CREATED',
            'license',
            license.id.toString(),
            JSON.stringify({
              emp_id: license.emp_id,
              license_type: license.license_type,
              license_number: license.license_number,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.status(201).json(license);
    } catch (err) {
      console.error('POST /licenses error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/licenses/:id — Update license record
// ---------------------------------------------------------------------------
router.put(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    const {
      license_type,
      license_number,
      issuing_authority,
      issue_date,
      expiration_date,
      status,
      document_path,
      notes,
    } = req.body;

    try {
      // Get old values before update
      const oldResult = await pool.query(
        'SELECT * FROM employee_licenses WHERE id = $1',
        [req.params.id]
      );

      if (oldResult.rows.length === 0) {
        return res.status(404).json({ error: 'License not found.' });
      }

      const oldLicense = oldResult.rows[0];

      const result = await pool.query(
        `UPDATE employee_licenses
         SET license_type      = COALESCE($2, license_type),
             license_number    = COALESCE($3, license_number),
             issuing_authority = COALESCE($4, issuing_authority),
             issue_date        = COALESCE($5, issue_date),
             expiration_date   = COALESCE($6, expiration_date),
             status            = COALESCE($7, status),
             document_path     = COALESCE($8, document_path),
             notes             = COALESCE($9, notes),
             updated_at        = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          req.params.id,
          license_type,
          license_number,
          issuing_authority,
          issue_date,
          expiration_date,
          status,
          document_path,
          notes,
        ]
      );

      const updatedLicense = result.rows[0];

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
          [
            null,
            'LICENSE_UPDATED',
            'license',
            updatedLicense.id.toString(),
            JSON.stringify({
              license_type: oldLicense.license_type,
              license_number: oldLicense.license_number,
              status: oldLicense.status,
              expiration_date: oldLicense.expiration_date,
            }),
            JSON.stringify({
              license_type: updatedLicense.license_type,
              license_number: updatedLicense.license_number,
              status: updatedLicense.status,
              expiration_date: updatedLicense.expiration_date,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.json(updatedLicense);
    } catch (err) {
      console.error('PUT /licenses/:id error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// DELETE /api/licenses/:id — Delete license record
// ---------------------------------------------------------------------------
router.delete(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      const result = await pool.query(
        'DELETE FROM employee_licenses WHERE id = $1 RETURNING *',
        [req.params.id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'License not found.' });
      }

      const deletedLicense = result.rows[0];

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            null,
            'LICENSE_DELETED',
            'license',
            deletedLicense.id.toString(),
            JSON.stringify({
              emp_id: deletedLicense.emp_id,
              license_type: deletedLicense.license_type,
              license_number: deletedLicense.license_number,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.json({ message: 'License deleted successfully.' });
    } catch (err) {
      console.error('DELETE /licenses/:id error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

module.exports = router;
module.exports.classifyExpiry = classifyExpiry;
