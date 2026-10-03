/**
 * Positions Routes
 * 
 * Manages organizational positions with salary grades, hierarchy, and employee assignments
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

// GET /api/positions - List all positions with filters
router.get('/', authenticate, requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer', 'Department Supervisor'), async (req, res) => {
  try {
    const { department, active, salary_grade } = req.query;
    
    let query = `
      SELECT p.*, 
             sg.grade, sg.step, sg.monthly_salary,
             COUNT(e.emp_id) as employee_count,
             rp.title as reports_to_title,
             et.name as employment_type
      FROM positions p
      JOIN salary_grades sg ON p.salary_grade_id = sg.id
      LEFT JOIN employees e ON e.position_id = p.id AND e.status = 'Active'
      LEFT JOIN positions rp ON p.reports_to_position_id = rp.id
      LEFT JOIN employment_types et ON p.employment_type_id = et.id
      WHERE 1=1
    `;
    
    const params = [];
    let paramIndex = 1;
    
    // Apply filters
    if (department) {
      query += ` AND p.department = $${paramIndex}`;
      params.push(department);
      paramIndex++;
    }
    
    if (active !== undefined) {
      query += ` AND p.is_active = $${paramIndex}`;
      params.push(active === 'true');
      paramIndex++;
    }
    
    if (salary_grade) {
      query += ` AND sg.grade = $${paramIndex}`;
      params.push(parseInt(salary_grade));
      paramIndex++;
    }
    
    query += `
      GROUP BY p.id, sg.grade, sg.step, sg.monthly_salary, rp.title, et.name
      ORDER BY p.title ASC
    `;
    
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /positions error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/positions/hierarchy - Get position hierarchy tree
router.get('/hierarchy', authenticate, async (req, res) => {
  try {
    // Fetch all positions with their relationships
    const result = await pool.query(`
      SELECT p.*, 
             sg.grade, sg.step, sg.monthly_salary,
             COUNT(e.emp_id) as employee_count
      FROM positions p
      JOIN salary_grades sg ON p.salary_grade_id = sg.id
      LEFT JOIN employees e ON e.position_id = p.id AND e.status = 'Active'
      GROUP BY p.id, sg.grade, sg.step, sg.monthly_salary
      ORDER BY p.title ASC
    `);
    
    // Build hierarchical tree structure
    const positions = result.rows;
    const positionMap = {};
    const rootPositions = [];
    
    // Create a map of all positions
    positions.forEach(pos => {
      positionMap[pos.id] = { ...pos, children: [] };
    });
    
    // Build the tree
    positions.forEach(pos => {
      if (pos.reports_to_position_id) {
        const parent = positionMap[pos.reports_to_position_id];
        if (parent) {
          parent.children.push(positionMap[pos.id]);
        } else {
          // Parent not found, treat as root
          rootPositions.push(positionMap[pos.id]);
        }
      } else {
        // No parent, this is a root position
        rootPositions.push(positionMap[pos.id]);
      }
    });
    
    res.json(rootPositions);
  } catch (err) {
    console.error('GET /positions/hierarchy error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/positions/:id - Get single position
router.get('/:id', authenticate, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT p.*, 
             sg.grade, sg.step, sg.monthly_salary,
             COUNT(e.emp_id) as employee_count,
             rp.title as reports_to_title,
             rp.id as reports_to_id,
             et.name as employment_type
      FROM positions p
      JOIN salary_grades sg ON p.salary_grade_id = sg.id
      LEFT JOIN employees e ON e.position_id = p.id AND e.status = 'Active'
      LEFT JOIN positions rp ON p.reports_to_position_id = rp.id
      LEFT JOIN employment_types et ON p.employment_type_id = et.id
      WHERE p.id = $1
      GROUP BY p.id, sg.grade, sg.step, sg.monthly_salary, rp.title, rp.id, et.name
    `, [req.params.id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Position not found.' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('GET /positions/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/positions/:id/employees - Get employees in position
router.get('/:id/employees', authenticate, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT e.emp_id, e.first_name, e.last_name, e.step,
             sg.grade, sg.monthly_salary
      FROM employees e
      JOIN salary_grades sg ON e.salary_grade_id = sg.id
      WHERE e.position_id = $1 AND e.status = 'Active'
      ORDER BY e.last_name ASC, e.first_name ASC
    `, [req.params.id]);

    res.json(result.rows);
  } catch (err) {
    console.error('GET /positions/:id/employees error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/positions - Create new position (HR Admin only)
router.post('/', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  const { 
    title, 
    salary_grade_id, 
    department, 
    education_requirement, 
    eligibility_requirement, 
    reports_to_position_id, 
    position_level,
    employment_type_id
  } = req.body;

  // Validate required fields and whitespace
  if (!title || !salary_grade_id) {
    return res.status(400).json({ error: 'Position title and salary grade are required fields. Please provide both to create a position.' });
  }

  // Validate title is not just whitespace
  if (typeof title === 'string' && title.trim() === '') {
    return res.status(400).json({ error: 'Position title cannot be empty or contain only whitespace. Please enter a valid position title.' });
  }

  try {
    // Validate position title is unique
    const titleCheck = await pool.query(
      'SELECT id FROM positions WHERE LOWER(title) = LOWER($1)',
      [title.trim()]
    );

    if (titleCheck.rows.length > 0) {
      return res.status(400).json({ error: `A position with the title "${title.trim()}" already exists. Please use a unique position title.` });
    }

    // Validate salary_grade_id exists
    const gradeCheck = await pool.query(
      'SELECT id FROM salary_grades WHERE id = $1',
      [salary_grade_id]
    );

    if (gradeCheck.rows.length === 0) {
      return res.status(400).json({ error: `The selected salary grade (ID: ${salary_grade_id}) does not exist in the system. Please select a valid salary grade from the list.` });
    }

    // Validate reports_to_position_id exists if provided
    if (reports_to_position_id) {
      const reportsToCheck = await pool.query(
        'SELECT id FROM positions WHERE id = $1',
        [reports_to_position_id]
      );

      if (reportsToCheck.rows.length === 0) {
        return res.status(400).json({ error: `The selected supervisor position (ID: ${reports_to_position_id}) does not exist. Please select a valid position from the list.` });
      }
    }

    // Validate employment_type_id exists if provided
    if (employment_type_id) {
      const typeCheck = await pool.query(
        'SELECT id FROM employment_types WHERE id = $1 AND is_active = TRUE',
        [employment_type_id]
      );

      if (typeCheck.rows.length === 0) {
        return res.status(400).json({ error: `The selected employment type (ID: ${employment_type_id}) does not exist or is inactive. Please select a valid employment type from the list.` });
      }
    }

    // Create position
    const result = await pool.query(`
      INSERT INTO positions (
        title, salary_grade_id, department, education_requirement, 
        eligibility_requirement, reports_to_position_id, position_level, employment_type_id
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *
    `, [
      title.trim(), 
      salary_grade_id, 
      department, 
      education_requirement, 
      eligibility_requirement, 
      reports_to_position_id, 
      position_level,
      employment_type_id || null
    ]);

    // Log to audit trail
    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          req.user.emp_id,
          'CREATE_POSITION',
          'position',
          result.rows[0].id,
          null,
          JSON.stringify({ title, salary_grade_id, department, position_level }),
          req.user.emp_id
        ]
      );
    } catch (auditErr) {
      console.error('Audit trail error:', auditErr);
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /positions error:', err);
    
    // Handle unique constraint violation
    if (err.code === '23505') {
      return res.status(400).json({ error: `A position with the title "${title.trim()}" already exists. Please use a unique position title.` });
    }
    
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/positions/:id - Update position (HR Admin only)
router.put('/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  const { 
    title, 
    salary_grade_id, 
    department, 
    education_requirement, 
    eligibility_requirement, 
    reports_to_position_id, 
    position_level,
    is_active,
    employment_type_id
  } = req.body;

  try {
    // Check if position exists
    const existingPosition = await pool.query(
      'SELECT * FROM positions WHERE id = $1',
      [req.params.id]
    );

    if (existingPosition.rows.length === 0) {
      return res.status(404).json({ error: 'The position you are trying to update does not exist. It may have been deleted.' });
    }

    // Validate title is unique if provided
    if (title) {
      if (!title.trim()) {
        return res.status(400).json({ error: 'Position title cannot be empty or contain only whitespace. Please enter a valid position title.' });
      }

      const titleCheck = await pool.query(
        'SELECT id FROM positions WHERE LOWER(title) = LOWER($1) AND id != $2',
        [title.trim(), req.params.id]
      );

      if (titleCheck.rows.length > 0) {
        return res.status(400).json({ error: `A position with the title "${title.trim()}" already exists. Please use a unique position title.` });
      }
    }

    // Validate salary_grade_id exists if provided
    if (salary_grade_id) {
      const gradeCheck = await pool.query(
        'SELECT id FROM salary_grades WHERE id = $1',
        [salary_grade_id]
      );

      if (gradeCheck.rows.length === 0) {
        return res.status(400).json({ error: `The selected salary grade (ID: ${salary_grade_id}) does not exist in the system. Please select a valid salary grade from the list.` });
      }
    }

    // Validate reports_to_position_id exists if provided
    if (reports_to_position_id !== undefined) {
      if (reports_to_position_id !== null) {
        const reportsToCheck = await pool.query(
          'SELECT id FROM positions WHERE id = $1',
          [reports_to_position_id]
        );

        if (reportsToCheck.rows.length === 0) {
          return res.status(400).json({ error: `The selected supervisor position (ID: ${reports_to_position_id}) does not exist. Please select a valid position from the list.` });
        }

        // Prevent circular reporting relationships
        // Check if the reports_to_position_id would create a cycle
        const circularCheck = await checkCircularReporting(req.params.id, reports_to_position_id);
        if (circularCheck) {
          return res.status(400).json({ 
            error: 'This change would create a circular reporting relationship (a position cannot report to itself or its subordinates). Please select a different supervisor position.' 
          });
        }
      }
    }

    // Validate employment_type_id exists if provided
    if (employment_type_id) {
      const typeCheck = await pool.query(
        'SELECT id FROM employment_types WHERE id = $1 AND is_active = TRUE',
        [employment_type_id]
      );

      if (typeCheck.rows.length === 0) {
        return res.status(400).json({ error: `The selected employment type (ID: ${employment_type_id}) does not exist or is inactive. Please select a valid employment type from the list.` });
      }
    }

    // Update position
    const result = await pool.query(`
      UPDATE positions 
      SET title = COALESCE($2, title),
          salary_grade_id = COALESCE($3, salary_grade_id),
          department = COALESCE($4, department),
          education_requirement = COALESCE($5, education_requirement),
          eligibility_requirement = COALESCE($6, eligibility_requirement),
          reports_to_position_id = $7,
          position_level = COALESCE($8, position_level),
          is_active = COALESCE($9, is_active),
          employment_type_id = COALESCE($10, employment_type_id),
          updated_at = NOW()
      WHERE id = $1
      RETURNING *
    `, [
      req.params.id,
      title ? title.trim() : null,
      salary_grade_id,
      department,
      education_requirement,
      eligibility_requirement,
      reports_to_position_id !== undefined ? reports_to_position_id : existingPosition.rows[0].reports_to_position_id,
      position_level,
      is_active,
      employment_type_id
    ]);

    // Employment type belongs to the plantilla position, so cascade the change
    // to every employee currently occupying it.
    if (employment_type_id && employment_type_id !== existingPosition.rows[0].employment_type_id) {
      await pool.query(
        `UPDATE employees e
         SET employee_type = et.name, updated_at = NOW()
         FROM employment_types et
         WHERE et.id = $2 AND e.position_id = $1`,
        [req.params.id, employment_type_id]
      );
    }

    // Log to audit trail with old/new values
    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          req.user.emp_id,
          'UPDATE_POSITION',
          'position',
          req.params.id,
          JSON.stringify({
            title: existingPosition.rows[0].title,
            salary_grade_id: existingPosition.rows[0].salary_grade_id,
            department: existingPosition.rows[0].department,
            position_level: existingPosition.rows[0].position_level,
            is_active: existingPosition.rows[0].is_active
          }),
          JSON.stringify({
            title: result.rows[0].title,
            salary_grade_id: result.rows[0].salary_grade_id,
            department: result.rows[0].department,
            position_level: result.rows[0].position_level,
            is_active: result.rows[0].is_active
          }),
          req.user.emp_id
        ]
      );
    } catch (auditErr) {
      console.error('Audit trail error:', auditErr);
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('PUT /positions/:id error:', err);
    
    // Handle unique constraint violation
    if (err.code === '23505') {
      return res.status(400).json({ error: `A position with the title "${title ? title.trim() : 'this name'}" already exists. Please use a unique position title.` });
    }
    
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// DELETE /api/positions/:id - Delete position (HR Admin only)
router.delete('/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    // Check if position has employees assigned
    const empCheck = await pool.query(
      'SELECT COUNT(*) as count FROM employees WHERE position_id = $1',
      [req.params.id]
    );

    if (parseInt(empCheck.rows[0].count) > 0) {
      return res.status(400).json({ 
        error: `Cannot delete this position because ${empCheck.rows[0].count} employee(s) are currently assigned to it. Please reassign these employees to a different position before deleting.` 
      });
    }

    // Check if position is referenced by promotion_requirements
    const promoCheck = await pool.query(
      'SELECT COUNT(*) as count FROM promotion_requirements WHERE from_position_id = $1 OR to_position_id = $1',
      [req.params.id]
    );

    if (parseInt(promoCheck.rows[0].count) > 0) {
      return res.status(400).json({ 
        error: `Cannot delete this position because it is referenced by ${promoCheck.rows[0].count} promotion track(s). Please remove these promotion tracks before deleting the position.` 
      });
    }

    // Get position details for audit log
    const positionResult = await pool.query(
      'SELECT title FROM positions WHERE id = $1',
      [req.params.id]
    );

    if (positionResult.rows.length === 0) {
      return res.status(404).json({ error: 'The position you are trying to delete does not exist. It may have already been deleted.' });
    }

    const positionTitle = positionResult.rows[0].title;

    // Delete position
    await pool.query(
      'DELETE FROM positions WHERE id = $1',
      [req.params.id]
    );

    // Log to audit trail
    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          req.user.emp_id,
          'DELETE_POSITION',
          'position',
          req.params.id,
          JSON.stringify({ title: positionTitle }),
          null,
          req.user.emp_id
        ]
      );
    } catch (auditErr) {
      console.error('Audit trail error:', auditErr);
    }

    res.json({ message: 'Position deleted successfully.' });
  } catch (err) {
    console.error('DELETE /positions/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

/**
 * Helper function to check for circular reporting relationships
 * Returns true if circular relationship detected, false otherwise
 */
async function checkCircularReporting(positionId, reportsToId) {
  try {
    // If position would report to itself, that's circular
    if (positionId === reportsToId) {
      return true;
    }

    // Traverse up the reporting chain to see if we encounter the original position
    let currentId = reportsToId;
    const visited = new Set();
    
    while (currentId) {
      // Prevent infinite loops
      if (visited.has(currentId)) {
        return true;
      }
      visited.add(currentId);

      // If we encounter the original position, it's circular
      if (currentId.toString() === positionId.toString()) {
        return true;
      }

      // Get the next level up
      const result = await pool.query(
        'SELECT reports_to_position_id FROM positions WHERE id = $1',
        [currentId]
      );

      if (result.rows.length === 0 || !result.rows[0].reports_to_position_id) {
        // Reached the top of the hierarchy, no circular relationship
        return false;
      }

      currentId = result.rows[0].reports_to_position_id;
    }

    return false;
  } catch (err) {
    console.error('Error checking circular reporting:', err);
    // In case of error, be conservative and assume circular
    return true;
  }
}

module.exports = router;
