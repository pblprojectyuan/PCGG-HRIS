/**
 * Holidays & Work Suspensions Routes
 *
 * Manages public holidays and work suspension announcements.
 * Integrates with attendance (paid non-working days) and payroll (holiday pay).
 *
 * IMPORTANT: Static sub-paths (/suspensions, /check/:date) are registered
 * BEFORE the dynamic /:id route to prevent Express from matching them as IDs.
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

// ---------------------------------------------------------------------------
// GET /api/holidays — List holidays
// Query params: year, type, date_from, date_to
// ---------------------------------------------------------------------------
router.get('/', authenticate, async (req, res) => {
  try {
    const { year, type, date_from, date_to } = req.query;

    const conditions = [];
    const params = [];

    if (year) {
      params.push(parseInt(year, 10));
      conditions.push(`EXTRACT(YEAR FROM holiday_date) = $${params.length}`);
    }

    if (type) {
      params.push(type);
      conditions.push(`holiday_type = $${params.length}`);
    }

    if (date_from) {
      params.push(date_from);
      conditions.push(`holiday_date >= $${params.length}`);
    }

    if (date_to) {
      params.push(date_to);
      conditions.push(`holiday_date <= $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await pool.query(
      `SELECT * FROM holidays
       ${whereClause}
       ORDER BY holiday_date ASC`,
      params
    );

    res.json(result.rows);
  } catch (err) {
    console.error('GET /holidays error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/holidays/suspensions — List work suspensions
// Query params: year
// NOTE: Must be registered BEFORE /:id to avoid Express matching "suspensions" as an id
// ---------------------------------------------------------------------------
router.get('/suspensions', authenticate, async (req, res) => {
  try {
    const { year } = req.query;

    const conditions = [];
    const params = [];

    if (year) {
      params.push(parseInt(year, 10));
      conditions.push(`EXTRACT(YEAR FROM suspension_date) = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await pool.query(
      `SELECT * FROM work_suspensions
       ${whereClause}
       ORDER BY suspension_date ASC`,
      params
    );

    res.json(result.rows);
  } catch (err) {
    console.error('GET /holidays/suspensions error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/holidays/check/:date — Check if a date is a holiday or suspension
// Returns: { is_holiday: bool, is_suspension: bool, holiday_type: string | null }
// Used by the attendance system to mark paid non-working days.
// NOTE: Must be registered BEFORE /:id to avoid Express matching "check" as an id
// ---------------------------------------------------------------------------
router.get('/check/:date', authenticate, async (req, res) => {
  try {
    const { date } = req.params;

    const [holidayResult, suspensionResult] = await Promise.all([
      pool.query(
        'SELECT holiday_type FROM holidays WHERE holiday_date = $1',
        [date]
      ),
      pool.query(
        'SELECT id FROM work_suspensions WHERE suspension_date = $1',
        [date]
      ),
    ]);

    const isHoliday = holidayResult.rows.length > 0;
    const isSuspension = suspensionResult.rows.length > 0;
    const holidayType = isHoliday ? holidayResult.rows[0].holiday_type : null;

    res.json({
      is_holiday: isHoliday,
      is_suspension: isSuspension,
      holiday_type: holidayType,
    });
  } catch (err) {
    console.error('GET /holidays/check/:date error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/holidays — Create a holiday
// ---------------------------------------------------------------------------
router.post(
  '/',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    const { holiday_date, holiday_name, holiday_type, is_nationwide, description } = req.body;

    if (!holiday_date) {
      return res.status(400).json({ error: 'holiday_date is required.' });
    }
    if (!holiday_name) {
      return res.status(400).json({ error: 'holiday_name is required.' });
    }

    try {
      const result = await pool.query(
        `INSERT INTO holidays
           (holiday_date, holiday_name, holiday_type, is_nationwide, description, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [
          holiday_date,
          holiday_name,
          holiday_type || 'Regular Holiday',
          is_nationwide !== false,  // default true
          description || null,
          req.user.emp_id,
        ]
      );

      const holiday = result.rows[0];

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            null,
            'HOLIDAY_CREATED',
            'holiday',
            holiday.id.toString(),
            JSON.stringify({
              holiday_date: holiday.holiday_date,
              holiday_name: holiday.holiday_name,
              holiday_type: holiday.holiday_type,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.status(201).json(holiday);
    } catch (err) {
      // Unique constraint violation on holiday_date
      if (err.code === '23505') {
        return res.status(409).json({ error: 'A holiday already exists on this date.' });
      }
      console.error('POST /holidays error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// POST /api/holidays/suspensions — Create a work suspension
// NOTE: Must be registered BEFORE /:id to avoid Express matching "suspensions" as an id
// ---------------------------------------------------------------------------
router.post(
  '/suspensions',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    const { suspension_date, suspension_type, reason, affected_areas } = req.body;

    if (!suspension_date) {
      return res.status(400).json({ error: 'suspension_date is required.' });
    }
    if (!suspension_type) {
      return res.status(400).json({ error: 'suspension_type is required.' });
    }

    try {
      const result = await pool.query(
        `INSERT INTO work_suspensions
           (suspension_date, suspension_type, reason, affected_areas, announced_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [
          suspension_date,
          suspension_type,
          reason || null,
          affected_areas || null,
          req.user.emp_id,
        ]
      );

      const suspension = result.rows[0];

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            null,
            'SUSPENSION_CREATED',
            'suspension',
            suspension.id.toString(),
            JSON.stringify({
              suspension_date: suspension.suspension_date,
              suspension_type: suspension.suspension_type,
              reason: suspension.reason,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.status(201).json(suspension);
    } catch (err) {
      console.error('POST /holidays/suspensions error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// DELETE /api/holidays/suspensions/:id — Delete a work suspension
// NOTE: Must be registered BEFORE /:id to avoid Express matching "suspensions" as an id
// ---------------------------------------------------------------------------
router.delete(
  '/suspensions/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      const result = await pool.query(
        'DELETE FROM work_suspensions WHERE id = $1 RETURNING *',
        [req.params.id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Work suspension not found.' });
      }

      const deletedSuspension = result.rows[0];

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            null,
            'SUSPENSION_DELETED',
            'suspension',
            deletedSuspension.id.toString(),
            JSON.stringify({
              suspension_date: deletedSuspension.suspension_date,
              suspension_type: deletedSuspension.suspension_type,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.json({ message: 'Work suspension deleted successfully.' });
    } catch (err) {
      console.error('DELETE /holidays/suspensions/:id error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/holidays/:id — Update a holiday
// ---------------------------------------------------------------------------
router.put(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    const { holiday_date, holiday_name, holiday_type, is_nationwide, description } = req.body;

    try {
      // Get old values before update
      const oldResult = await pool.query(
        'SELECT * FROM holidays WHERE id = $1',
        [req.params.id]
      );

      if (oldResult.rows.length === 0) {
        return res.status(404).json({ error: 'Holiday not found.' });
      }

      const oldHoliday = oldResult.rows[0];

      const result = await pool.query(
        `UPDATE holidays
         SET holiday_date  = COALESCE($2, holiday_date),
             holiday_name  = COALESCE($3, holiday_name),
             holiday_type  = COALESCE($4, holiday_type),
             is_nationwide = COALESCE($5, is_nationwide),
             description   = COALESCE($6, description)
         WHERE id = $1
         RETURNING *`,
        [
          req.params.id,
          holiday_date,
          holiday_name,
          holiday_type,
          is_nationwide,
          description,
        ]
      );

      const updatedHoliday = result.rows[0];

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
          [
            null,
            'HOLIDAY_UPDATED',
            'holiday',
            updatedHoliday.id.toString(),
            JSON.stringify({
              holiday_date: oldHoliday.holiday_date,
              holiday_name: oldHoliday.holiday_name,
              holiday_type: oldHoliday.holiday_type,
              is_nationwide: oldHoliday.is_nationwide,
            }),
            JSON.stringify({
              holiday_date: updatedHoliday.holiday_date,
              holiday_name: updatedHoliday.holiday_name,
              holiday_type: updatedHoliday.holiday_type,
              is_nationwide: updatedHoliday.is_nationwide,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.json(updatedHoliday);
    } catch (err) {
      // Unique constraint violation on holiday_date
      if (err.code === '23505') {
        return res.status(409).json({ error: 'A holiday already exists on this date.' });
      }
      console.error('PUT /holidays/:id error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// DELETE /api/holidays/:id — Delete a holiday
// ---------------------------------------------------------------------------
router.delete(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      const result = await pool.query(
        'DELETE FROM holidays WHERE id = $1 RETURNING *',
        [req.params.id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Holiday not found.' });
      }

      const deletedHoliday = result.rows[0];

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            null,
            'HOLIDAY_DELETED',
            'holiday',
            deletedHoliday.id.toString(),
            JSON.stringify({
              holiday_date: deletedHoliday.holiday_date,
              holiday_name: deletedHoliday.holiday_name,
              holiday_type: deletedHoliday.holiday_type,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.json({ message: 'Holiday deleted successfully.' });
    } catch (err) {
      console.error('DELETE /holidays/:id error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

module.exports = router;
