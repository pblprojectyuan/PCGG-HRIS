/**
 * Departments Routes
 * 
 * Manages organizational departments
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

// GET /api/departments - List all departments with org-structure counts
router.get('/', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT d.*,
              COUNT(e.emp_id) AS employee_count,
              (SELECT COUNT(*) FROM divisions dv WHERE dv.department_id = d.id AND dv.is_active)::int  AS division_count,
              (SELECT COUNT(*) FROM sub_units su WHERE su.department_id = d.id AND su.is_active)::int  AS sub_unit_count,
              (SELECT COUNT(*) FROM employees e2 WHERE e2.deployed_department_id = d.id
                  OR e2.deployed_division_id IN (SELECT id FROM divisions WHERE department_id = d.id)
                  OR e2.deployed_sub_unit_id IN (SELECT id FROM sub_units WHERE department_id = d.id))::int AS deployed_count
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

// GET /api/departments/:id/employees?type=official|deployed
// Department-level roster mirroring the division roster:
//   official — plantilla items officially belonging to this department
//   deployed — employees actually deployed anywhere under it
//   (division or sub unit, including cross-deployed personnel)
router.get('/:id/employees', authenticate, async (req, res) => {
  try {
    const deptId = parseInt(req.params.id, 10);
    if (isNaN(deptId)) return res.status(400).json({ error: 'Invalid department id.' });
    const type = req.query.type === 'deployed' ? 'deployed' : 'official';
    const where = type === 'official'
      ? `(e.official_department_id = $1
          OR EXISTS (SELECT 1 FROM plantilla_positions p
                     WHERE p.id = e.plantilla_id AND p.plantilla_department_id = $1))`
      : `(e.deployed_department_id = $1
          OR e.deployed_division_id IN (SELECT id FROM divisions WHERE department_id = $1)
          OR e.deployed_sub_unit_id IN (SELECT id FROM sub_units WHERE department_id = $1))`;
    const { rows } = await pool.query(`
      SELECT e.emp_id,
             e.first_name || ' ' || e.last_name     AS full_name,
             COALESCE(pp.position_title, e.position) AS position_title,
             pp.appointment_status,
             pp.salary_grade,
             dv.name  AS division_name,
             su.name  AS sub_unit_name,
             su.description AS sub_unit_desc,
             e.is_detached_deployment
      FROM employees e
      LEFT JOIN plantilla_positions pp ON pp.id = e.plantilla_id
      LEFT JOIN divisions  dv ON dv.id = COALESCE(e.deployed_division_id, e.official_division_id)
      LEFT JOIN sub_units  su ON su.id = e.deployed_sub_unit_id
      WHERE ${where}
      ORDER BY e.last_name, e.first_name
    `, [deptId]);
    res.json({ type, department_id: deptId, employees: rows });
  } catch (err) {
    console.error('GET /departments/:id/employees error:', err);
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
