/**
 * Departments Routes
 * 
 * Manages organizational departments
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

// GET /api/departments - List all departments
router.get('/', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT d.*, 
              COUNT(e.emp_id) as employee_count
       FROM departments d
       LEFT JOIN employees e ON e.department = d.name AND e.status = 'Active'
       GROUP BY d.id
       ORDER BY d.name`
    );
    res.json(result.rows);
  } catch (err) {
    console.error('GET /departments error:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/departments/:id - Get single department
router.get('/:id', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM departments WHERE id = $1',
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Department not found.' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('GET /departments/:id error:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/departments - Create new department
router.post('/', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  const { code, name, description, is_active } = req.body;

  try {
    const result = await pool.query(
      `INSERT INTO departments (code, name, description, is_active)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [code, name, description, is_active !== false]
    );

    const department = result.rows[0];

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          null,
          'DEPARTMENT_CREATED',
          'department',
          department.id.toString(),
          JSON.stringify({ code: department.code, name: department.name }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.status(201).json(department);
  } catch (err) {
    console.error('POST /departments error:', err);
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/departments/:id - Update department
router.put('/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  const { name, description, is_active } = req.body;

  try {
    // Get old values before update
    const oldResult = await pool.query(
      'SELECT * FROM departments WHERE id = $1',
      [req.params.id]
    );

    if (oldResult.rows.length === 0) {
      return res.status(404).json({ error: 'Department not found.' });
    }

    const oldDepartment = oldResult.rows[0];

    const result = await pool.query(
      `UPDATE departments 
       SET name = COALESCE($2, name),
           description = COALESCE($3, description),
           is_active = COALESCE($4, is_active),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [req.params.id, name, description, is_active]
    );

    const updatedDepartment = result.rows[0];

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          null,
          'DEPARTMENT_UPDATED',
          'department',
          updatedDepartment.id.toString(),
          JSON.stringify({ 
            name: oldDepartment.name, 
            description: oldDepartment.description,
            is_active: oldDepartment.is_active 
          }),
          JSON.stringify({ 
            name: updatedDepartment.name, 
            description: updatedDepartment.description,
            is_active: updatedDepartment.is_active 
          }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.json(updatedDepartment);
  } catch (err) {
    console.error('PUT /departments/:id error:', err);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/departments/:id - Delete department
router.delete('/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    // Check if department has employees
    const empCheck = await pool.query(
      'SELECT COUNT(*) as count FROM employees WHERE department = (SELECT name FROM departments WHERE id = $1)',
      [req.params.id]
    );

    if (parseInt(empCheck.rows[0].count) > 0) {
      return res.status(400).json({ 
        error: 'Cannot delete department with active employees. Please reassign employees first.' 
      });
    }

    const result = await pool.query(
      'DELETE FROM departments WHERE id = $1 RETURNING *',
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Department not found.' });
    }

    const deletedDepartment = result.rows[0];

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          null,
          'DEPARTMENT_DELETED',
          'department',
          deletedDepartment.id.toString(),
          JSON.stringify({ code: deletedDepartment.code, name: deletedDepartment.name }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.json({ message: 'Department deleted successfully.' });
  } catch (err) {
    console.error('DELETE /departments/:id error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
