/**
 * Employment Types Routes
 *
 * Manages the CSC appointment statuses (Permanent, Temporary, Casual,
 * Contractual, Co-terminus, Contract of Service, Special Legal Counsel, ...).
 *
 * Employment Type is a property of the plantilla position, so positions
 * reference these rows and each employee inherits the type of the position
 * they occupy.
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

const MANAGE_ROLES = ['Super Administrator', 'HR Administrator'];

function slugCode(name) {
  return name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

async function logAudit(req, action, id, oldValue, newValue) {
  try {
    await pool.query(
      `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      [
        req.user.emp_id,
        action,
        'employment_type',
        String(id),
        oldValue ? JSON.stringify(oldValue) : null,
        newValue ? JSON.stringify(newValue) : null,
        req.user.emp_id
      ]
    );
  } catch (auditErr) {
    console.error('Audit trail error (employment type):', auditErr.message);
  }
}

// GET /api/employment-types - List employment types with usage counts
router.get('/', authenticate, async (req, res) => {
  const { is_active } = req.query;

  try {
    const params = [];
    let where = '';
    if (is_active !== undefined) {
      params.push(is_active === 'true');
      where = ` WHERE et.is_active = $${params.length}`;
    }

    const result = await pool.query(`
      SELECT et.*,
             COUNT(DISTINCT p.id)     AS position_count,
             COUNT(DISTINCT e.emp_id) AS employee_count
      FROM employment_types et
      LEFT JOIN positions p ON p.employment_type_id = et.id
      LEFT JOIN employees e ON e.position_id = p.id AND e.status = 'Active'
      ${where}
      GROUP BY et.id
      ORDER BY et.sort_order, et.name
    `, params);

    res.json(result.rows);
  } catch (err) {
    console.error('GET /employment-types error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/employment-types/:id - Single employment type
router.get('/:id', authenticate, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM employment_types WHERE id = $1', [req.params.id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Employment type not found.' });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error('GET /employment-types/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/employment-types - Create
router.post('/', authenticate, requireRole(...MANAGE_ROLES), async (req, res) => {
  const { name, code, description, sort_order } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Employment type name is required.' });
  }

  const finalName = name.trim();
  const finalCode = (code && code.trim()) ? slugCode(code) : slugCode(finalName);

  try {
    const dup = await pool.query(
      'SELECT id FROM employment_types WHERE LOWER(name) = LOWER($1) OR code = $2',
      [finalName, finalCode]
    );
    if (dup.rows.length > 0) {
      return res.status(400).json({ error: `An employment type named "${finalName}" already exists.` });
    }

    const result = await pool.query(
      `INSERT INTO employment_types (code, name, description, sort_order)
       VALUES ($1, $2, $3, COALESCE($4, 0))
       RETURNING *`,
      [finalCode, finalName, description || null, sort_order]
    );

    await logAudit(req, 'CREATE_EMPLOYMENT_TYPE', result.rows[0].id, null, result.rows[0]);
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /employment-types error:', err);
    if (err.code === '23505') {
      return res.status(400).json({ error: `An employment type named "${finalName}" already exists.` });
    }
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/employment-types/:id - Update
router.put('/:id', authenticate, requireRole(...MANAGE_ROLES), async (req, res) => {
  const { name, description, sort_order, is_active } = req.body;

  try {
    const existing = await pool.query('SELECT * FROM employment_types WHERE id = $1', [req.params.id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Employment type not found.' });
    }
    const before = existing.rows[0];

    if (name !== undefined) {
      if (!name.trim()) {
        return res.status(400).json({ error: 'Employment type name cannot be empty.' });
      }
      const dup = await pool.query(
        'SELECT id FROM employment_types WHERE LOWER(name) = LOWER($1) AND id != $2',
        [name.trim(), req.params.id]
      );
      if (dup.rows.length > 0) {
        return res.status(400).json({ error: `An employment type named "${name.trim()}" already exists.` });
      }
    }

    // Deactivating a type that positions still use would silently break
    // the employee dropdowns, so block it.
    if (is_active === false && before.is_active) {
      const inUse = await pool.query(
        'SELECT COUNT(*) AS count FROM positions WHERE employment_type_id = $1 AND is_active = TRUE',
        [req.params.id]
      );
      if (parseInt(inUse.rows[0].count) > 0) {
        return res.status(400).json({
          error: `Cannot deactivate "${before.name}" because ${inUse.rows[0].count} active position(s) still use it. Reassign those positions first.`
        });
      }
    }

    const result = await pool.query(
      `UPDATE employment_types
       SET name        = COALESCE($2, name),
           description = COALESCE($3, description),
           sort_order  = COALESCE($4, sort_order),
           is_active   = COALESCE($5, is_active),
           updated_at  = NOW()
       WHERE id = $1
       RETURNING *`,
      [req.params.id, name ? name.trim() : null, description, sort_order, is_active]
    );

    const after = result.rows[0];

    // Keep the denormalised employees.employee_type in sync on rename.
    if (after.name !== before.name) {
      await pool.query(
        `UPDATE employees e
         SET employee_type = $2, updated_at = NOW()
         FROM positions p
         WHERE e.position_id = p.id AND p.employment_type_id = $1`,
        [req.params.id, after.name]
      );
    }

    await logAudit(req, 'UPDATE_EMPLOYMENT_TYPE', req.params.id, before, after);
    res.json(after);
  } catch (err) {
    console.error('PUT /employment-types/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// DELETE /api/employment-types/:id - Delete (blocked while referenced)
router.delete('/:id', authenticate, requireRole(...MANAGE_ROLES), async (req, res) => {
  try {
    const existing = await pool.query('SELECT * FROM employment_types WHERE id = $1', [req.params.id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Employment type not found.' });
    }

    const inUse = await pool.query(
      'SELECT COUNT(*) AS count FROM positions WHERE employment_type_id = $1',
      [req.params.id]
    );
    if (parseInt(inUse.rows[0].count) > 0) {
      return res.status(400).json({
        error: `Cannot delete "${existing.rows[0].name}" because ${inUse.rows[0].count} position(s) are assigned to it. Reassign those positions before deleting, or deactivate this type instead.`
      });
    }

    await pool.query('DELETE FROM employment_types WHERE id = $1', [req.params.id]);
    await logAudit(req, 'DELETE_EMPLOYMENT_TYPE', req.params.id, existing.rows[0], null);

    res.json({ message: 'Employment type deleted successfully.' });
  } catch (err) {
    console.error('DELETE /employment-types/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
