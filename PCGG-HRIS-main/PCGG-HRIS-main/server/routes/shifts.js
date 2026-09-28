/**
 * Flexible Shifts Management Routes
 *
 * Manages shift templates and employee shift assignments.
 * Static sub-paths (/templates, /assignments, /current/:emp_id) are registered
 * BEFORE any /:id routes to avoid Express path conflicts.
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

// ---------------------------------------------------------------------------
// GET /api/shifts/templates — List shift templates
// Query params: active_only (boolean)
// ---------------------------------------------------------------------------
router.get('/templates', authenticate, async (req, res) => {
  try {
    const { active_only } = req.query;

    let query = `
      SELECT *
      FROM shift_templates
    `;
    const params = [];

    if (active_only === 'true' || active_only === '1') {
      query += ` WHERE is_active = true`;
    }

    query += ` ORDER BY shift_name ASC`;

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /shifts/templates error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/shifts/templates — Create shift template
// ---------------------------------------------------------------------------
router.post(
  '/templates',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    const {
      shift_name,
      shift_code,
      time_in,
      time_out,
      break_duration,
      is_active,
      shift_type,
      flexi_window_start,
      required_hours,
    } = req.body;

    if (!shift_name) {
      return res.status(400).json({ error: 'shift_name is required.' });
    }
    if (!shift_code) {
      return res.status(400).json({ error: 'shift_code is required.' });
    }
    if (!time_in) {
      return res.status(400).json({ error: 'time_in is required.' });
    }
    if (!time_out) {
      return res.status(400).json({ error: 'time_out is required.' });
    }

    const resolvedType = shift_type === 'FLEXI' ? 'FLEXI' : 'FIXED';

    // For FIXED shifts, validate time_out > time_in
    if (resolvedType === 'FIXED' && time_out <= time_in) {
      return res.status(400).json({ error: 'time_out must be after time_in.' });
    }

    try {
      const result = await pool.query(
        `INSERT INTO shift_templates
           (shift_name, shift_code, time_in, time_out, break_duration, is_active,
            shift_type, flexi_window_start, required_hours)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [
          shift_name,
          shift_code,
          time_in,
          time_out,
          break_duration !== undefined ? break_duration : 60,
          is_active !== undefined ? is_active : true,
          resolvedType,
          flexi_window_start || null,
          required_hours !== undefined ? required_hours : 8,
        ]
      );

      const template = result.rows[0];

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            null,
            'SHIFT_TEMPLATE_CREATED',
            'shift_template',
            template.id.toString(),
            JSON.stringify({
              shift_name: template.shift_name,
              shift_code: template.shift_code,
              time_in: template.time_in,
              time_out: template.time_out,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.status(201).json(template);
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ error: 'A shift template with this shift_code already exists.' });
      }
      console.error('POST /shifts/templates error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/shifts/templates/:id — Update shift template
// ---------------------------------------------------------------------------
router.put(
  '/templates/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    const {
      shift_name,
      shift_code,
      time_in,
      time_out,
      break_duration,
      is_active,
      shift_type,
      flexi_window_start,
      required_hours,
    } = req.body;

    // For FIXED shifts, validate time_out > time_in if both are provided
    const resolvedType = shift_type !== undefined
      ? (shift_type === 'FLEXI' ? 'FLEXI' : 'FIXED')
      : undefined;

    if (resolvedType === 'FIXED' && time_in !== undefined && time_out !== undefined) {
      if (time_out <= time_in) {
        return res.status(400).json({ error: 'time_out must be after time_in.' });
      }
    }

    try {
      const oldResult = await pool.query(
        'SELECT * FROM shift_templates WHERE id = $1',
        [req.params.id]
      );

      if (oldResult.rows.length === 0) {
        return res.status(404).json({ error: 'Shift template not found.' });
      }

      const oldTemplate = oldResult.rows[0];

      // If only one of time_in/time_out is provided, validate against the existing value
      // Only applies to FIXED shifts
      const effectiveType = resolvedType || oldTemplate.shift_type || 'FIXED';
      const effectiveTimeIn = time_in !== undefined ? time_in : oldTemplate.time_in;
      const effectiveTimeOut = time_out !== undefined ? time_out : oldTemplate.time_out;

      if (effectiveType === 'FIXED' && effectiveTimeOut <= effectiveTimeIn) {
        return res.status(400).json({ error: 'time_out must be after time_in.' });
      }

      const result = await pool.query(
        `UPDATE shift_templates
         SET shift_name          = COALESCE($2, shift_name),
             shift_code          = COALESCE($3, shift_code),
             time_in             = COALESCE($4, time_in),
             time_out            = COALESCE($5, time_out),
             break_duration      = COALESCE($6, break_duration),
             is_active           = COALESCE($7, is_active),
             shift_type          = COALESCE($8, shift_type),
             flexi_window_start  = COALESCE($9, flexi_window_start),
             required_hours      = COALESCE($10, required_hours),
             updated_at          = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          req.params.id,
          shift_name,
          shift_code,
          time_in,
          time_out,
          break_duration,
          is_active,
          resolvedType,
          flexi_window_start !== undefined ? flexi_window_start : undefined,
          required_hours,
        ]
      );

      const updatedTemplate = result.rows[0];

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
          [
            null,
            'SHIFT_TEMPLATE_UPDATED',
            'shift_template',
            updatedTemplate.id.toString(),
            JSON.stringify({
              shift_name: oldTemplate.shift_name,
              shift_code: oldTemplate.shift_code,
              time_in: oldTemplate.time_in,
              time_out: oldTemplate.time_out,
              is_active: oldTemplate.is_active,
            }),
            JSON.stringify({
              shift_name: updatedTemplate.shift_name,
              shift_code: updatedTemplate.shift_code,
              time_in: updatedTemplate.time_in,
              time_out: updatedTemplate.time_out,
              is_active: updatedTemplate.is_active,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.json(updatedTemplate);
    } catch (err) {
      console.error('PUT /shifts/templates/:id error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// DELETE /api/shifts/templates/:id — Delete shift template
// Blocked if any employee assignments reference this template.
// ---------------------------------------------------------------------------
router.delete(
  '/templates/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      // Check for existing employee assignments
      const assignmentCheck = await pool.query(
        'SELECT COUNT(*) AS count FROM employee_shifts WHERE shift_id = $1',
        [req.params.id]
      );

      if (parseInt(assignmentCheck.rows[0].count) > 0) {
        return res.status(400).json({
          error: 'Cannot delete shift template with existing employee assignments.',
        });
      }

      // Check for shift change requests referencing this template
      const changeReqCheck = await pool.query(
        'SELECT COUNT(*) AS count FROM shift_change_requests WHERE requested_shift_id = $1',
        [req.params.id]
      );

      if (parseInt(changeReqCheck.rows[0].count) > 0) {
        // Delete the shift change requests that reference this template
        // (they are stale — the requested shift no longer exists)
        await pool.query(
          'DELETE FROM shift_change_requests WHERE requested_shift_id = $1',
          [req.params.id]
        );
      }

      const result = await pool.query(
        'DELETE FROM shift_templates WHERE id = $1 RETURNING *',
        [req.params.id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Shift template not found.' });
      }

      const deletedTemplate = result.rows[0];

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            null,
            'SHIFT_TEMPLATE_DELETED',
            'shift_template',
            deletedTemplate.id.toString(),
            JSON.stringify({
              shift_name: deletedTemplate.shift_name,
              shift_code: deletedTemplate.shift_code,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.json({ message: 'Shift template deleted successfully.' });
    } catch (err) {
      console.error('DELETE /shifts/templates/:id error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);
// ---------------------------------------------------------------------------
// GET /api/shifts/assignments — List shift assignments
// HR sees all; employees see own only.
// Query params: emp_id, date_from, date_to
// ---------------------------------------------------------------------------
router.get('/assignments', authenticate, async (req, res) => {
  try {
    const { emp_id, date_from, date_to } = req.query;
    const isHR =
      req.user.role === 'Super Administrator' || req.user.role === 'HR Administrator';

    const conditions = [];
    const params = [];

    // Row-level security: non-HR users can only see their own assignments
    if (!isHR) {
      params.push(req.user.emp_id);
      conditions.push('es.emp_id = $' + params.length);
    } else if (emp_id) {
      // Support search by emp_id OR by name (first/last/full name)
      params.push('%' + emp_id.toLowerCase() + '%');
      const p = params.length;
      conditions.push(
        '(LOWER(es.emp_id) LIKE $' + p +
        ' OR LOWER(e.first_name) LIKE $' + p +
        ' OR LOWER(e.last_name) LIKE $' + p +
        " OR LOWER(CONCAT(e.first_name, ' ', e.last_name)) LIKE $" + p + ')'
      );
    }

    if (date_from) {
      params.push(date_from);
      conditions.push('es.effective_date >= $' + params.length);
    }

    if (date_to) {
      params.push(date_to);
      conditions.push('es.effective_date <= $' + params.length);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await pool.query(
      `SELECT
         es.*,
         e.first_name,
         e.last_name,
         st.shift_name,
         st.shift_code,
         st.shift_type,
         st.time_in,
         st.time_out,
         st.break_duration,
         st.flexi_window_start,
         st.required_hours
       FROM employee_shifts es
       JOIN employees e ON e.emp_id = es.emp_id
       JOIN shift_templates st ON st.id = es.shift_id
       ${whereClause}
       ORDER BY es.effective_date DESC, es.id DESC`,
      params
    );

    res.json(result.rows);
  } catch (err) {
    console.error('GET /shifts/assignments error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/shifts/assignments — Assign shift to employee
// Runs overlap check before insert.
// ---------------------------------------------------------------------------
router.post(
  '/assignments',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    const { emp_id, shift_id, effective_date, end_date } = req.body;

    if (!emp_id) {
      return res.status(400).json({ error: 'emp_id is required.' });
    }
    if (!shift_id) {
      return res.status(400).json({ error: 'shift_id is required.' });
    }
    if (!effective_date) {
      return res.status(400).json({ error: 'effective_date is required.' });
    }

    try {
      // Overlap check
      const overlapResult = await pool.query(
        `SELECT id FROM employee_shifts
         WHERE emp_id = $1
           AND (end_date IS NULL OR end_date >= $2::date)
           AND effective_date <= COALESCE($3::date, '9999-12-31'::date)`,
        [emp_id, effective_date, end_date || null]
      );

      if (overlapResult.rows.length > 0) {
        return res.status(409).json({
          error: 'Employee already has an active shift assignment for this date range.',
        });
      }

      const result = await pool.query(
        `INSERT INTO employee_shifts
           (emp_id, shift_id, effective_date, end_date, assigned_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [
          emp_id,
          shift_id,
          effective_date,
          end_date || null,
          req.user.emp_id,
        ]
      );

      const assignment = result.rows[0];

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            null,
            'SHIFT_ASSIGNED',
            'shift_assignment',
            assignment.id.toString(),
            JSON.stringify({
              emp_id: assignment.emp_id,
              shift_id: assignment.shift_id,
              effective_date: assignment.effective_date,
              end_date: assignment.end_date,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.status(201).json(assignment);
    } catch (err) {
      console.error('POST /shifts/assignments error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/shifts/assignments/:id — Update shift assignment
// ---------------------------------------------------------------------------
router.put(
  '/assignments/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    const { shift_id, effective_date, end_date } = req.body;

    try {
      const oldResult = await pool.query(
        'SELECT * FROM employee_shifts WHERE id = $1',
        [req.params.id]
      );

      if (oldResult.rows.length === 0) {
        return res.status(404).json({ error: 'Shift assignment not found.' });
      }

      const oldAssignment = oldResult.rows[0];

      const result = await pool.query(
        `UPDATE employee_shifts
         SET shift_id       = COALESCE($2, shift_id),
             effective_date = COALESCE($3, effective_date),
             end_date       = COALESCE($4, end_date)
         WHERE id = $1
         RETURNING *`,
        [req.params.id, shift_id, effective_date, end_date]
      );

      const updatedAssignment = result.rows[0];

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
          [
            null,
            'SHIFT_ASSIGNMENT_UPDATED',
            'shift_assignment',
            updatedAssignment.id.toString(),
            JSON.stringify({
              shift_id: oldAssignment.shift_id,
              effective_date: oldAssignment.effective_date,
              end_date: oldAssignment.end_date,
            }),
            JSON.stringify({
              shift_id: updatedAssignment.shift_id,
              effective_date: updatedAssignment.effective_date,
              end_date: updatedAssignment.end_date,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.json(updatedAssignment);
    } catch (err) {
      console.error('PUT /shifts/assignments/:id error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// DELETE /api/shifts/assignments/:id — Delete shift assignment
// ---------------------------------------------------------------------------
router.delete(
  '/assignments/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      const result = await pool.query(
        'DELETE FROM employee_shifts WHERE id = $1 RETURNING *',
        [req.params.id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Shift assignment not found.' });
      }

      const deletedAssignment = result.rows[0];

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            null,
            'SHIFT_ASSIGNMENT_DELETED',
            'shift_assignment',
            deletedAssignment.id.toString(),
            JSON.stringify({
              emp_id: deletedAssignment.emp_id,
              shift_id: deletedAssignment.shift_id,
              effective_date: deletedAssignment.effective_date,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.json({ message: 'Shift assignment deleted successfully.' });
    } catch (err) {
      console.error('DELETE /shifts/assignments/:id error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// GET /api/shifts/unassigned — Employees with no active shift assignment
// Returns active employees who have no current shift assignment.
// ---------------------------------------------------------------------------
router.get('/unassigned', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT e.emp_id, e.first_name, e.last_name, e.department, e.position
       FROM employees e
       WHERE e.status = 'Active'
         AND NOT EXISTS (
           SELECT 1 FROM employee_shifts es
           WHERE es.emp_id = e.emp_id
             AND es.effective_date <= CURRENT_DATE
             AND (es.end_date IS NULL OR es.end_date >= CURRENT_DATE)
         )
       ORDER BY e.department, e.last_name, e.first_name`
    );
    res.json(result.rows);
  } catch (err) {
    console.error('GET /shifts/unassigned error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/shifts/assignments/batch — Batch assign a shift to multiple employees
// Body: { shift_id, emp_ids: [], effective_date, end_date? }
// Skips employees who already have an overlapping assignment (returns skip list).
// ---------------------------------------------------------------------------
router.post(
  '/assignments/batch',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    const { shift_id, emp_ids, effective_date, end_date } = req.body;

    if (!shift_id)        return res.status(400).json({ error: 'shift_id is required.' });
    if (!emp_ids?.length) return res.status(400).json({ error: 'emp_ids array is required and must not be empty.' });
    if (!effective_date)  return res.status(400).json({ error: 'effective_date is required.' });

    const assigned = [];
    const skipped  = [];

    for (const emp_id of emp_ids) {
      try {
        // Overlap check per employee
        const overlapResult = await pool.query(
          `SELECT id FROM employee_shifts
           WHERE emp_id = $1
             AND (end_date IS NULL OR end_date >= $2::date)
             AND effective_date <= COALESCE($3::date, '9999-12-31'::date)`,
          [emp_id, effective_date, end_date || null]
        );

        if (overlapResult.rows.length > 0) {
          skipped.push({ emp_id, reason: 'Already has an active shift assignment for this date range.' });
          continue;
        }

        const result = await pool.query(
          `INSERT INTO employee_shifts (emp_id, shift_id, effective_date, end_date, assigned_by)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING *`,
          [emp_id, shift_id, effective_date, end_date || null, req.user.emp_id]
        );

        assigned.push(result.rows[0]);

        // Audit per employee
        try {
          await pool.query(
            `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
            [null, 'SHIFT_ASSIGNED', 'shift_assignment', result.rows[0].id.toString(),
             JSON.stringify({ emp_id, shift_id, effective_date, end_date, batch: true }),
             req.user.emp_id]
          );
        } catch (auditError) {
          console.error('Audit error:', auditError);
        }
      } catch (err) {
        skipped.push({ emp_id, reason: err.message });
      }
    }

    res.status(201).json({
      assigned_count: assigned.length,
      skipped_count:  skipped.length,
      assigned,
      skipped,
    });
  }
);

// ---------------------------------------------------------------------------
// GET /api/shifts/calendar — Shift assignments for a given month
// Query params: year (YYYY), month (MM)
// Returns assignments active during that month with employee + shift info.
// ---------------------------------------------------------------------------
router.get('/calendar', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const year  = parseInt(req.query.year  || new Date().getFullYear());
    const month = parseInt(req.query.month || new Date().getMonth() + 1);

    const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
    const monthEnd   = new Date(year, month, 0).toISOString().split('T')[0]; // last day

    const result = await pool.query(
      `SELECT
         es.id,
         es.emp_id,
         es.effective_date,
         es.end_date,
         e.first_name,
         e.last_name,
         e.department,
         st.id        AS shift_id,
         st.shift_name,
         st.shift_code,
         st.time_in,
         st.time_out,
         st.break_duration,
         st.shift_type,
         st.flexi_window_start,
         st.required_hours
       FROM employee_shifts es
       JOIN employees e  ON e.emp_id  = es.emp_id
       JOIN shift_templates st ON st.id = es.shift_id
       WHERE e.status = 'Active'
         AND es.effective_date <= $2
         AND (es.end_date IS NULL OR es.end_date >= $1)
       ORDER BY e.department, e.last_name, e.first_name`,
      [monthStart, monthEnd]
    );

    res.json(result.rows);
  } catch (err) {
    console.error('GET /shifts/calendar error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/shifts/current/:emp_id — Get current active shift for an employee
// Returns the assignment where effective_date <= NOW() AND
// (end_date IS NULL OR end_date >= NOW()), joined with shift_template details.
// Returns null/empty object if no active assignment found.
// ---------------------------------------------------------------------------
router.get('/current/:emp_id', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT
         es.*,
         st.shift_name,
         st.shift_code,
         st.time_in,
         st.time_out,
         st.break_duration,
         st.shift_type,
         st.flexi_window_start,
         st.required_hours,
         st.is_active AS shift_is_active
       FROM employee_shifts es
       JOIN shift_templates st ON st.id = es.shift_id
       WHERE es.emp_id = $1
         AND es.effective_date <= NOW()
         AND (es.end_date IS NULL OR es.end_date >= NOW())
       ORDER BY es.effective_date DESC
       LIMIT 1`,
      [req.params.emp_id]
    );

    if (result.rows.length === 0) {
      return res.json(null);
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('GET /shifts/current/:emp_id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
