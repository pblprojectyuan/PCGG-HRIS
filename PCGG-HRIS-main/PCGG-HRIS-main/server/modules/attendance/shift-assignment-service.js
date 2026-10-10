const HR_ROLES = ['Super Administrator', 'HR Administrator'];

function createShiftAssignmentService(pool) {
  async function list(user, filters = {}) {
    const { emp_id, date_from, date_to } = filters;
    const isHR = HR_ROLES.includes(user.role);
    const conditions = [];
    const params = [];

    // Row-level security: non-HR users can only see their own assignments
    if (!isHR) {
      params.push(user.emp_id);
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

    const whereClause = `WHERE es.archived_at IS NULL AND st.archived_at IS NULL${conditions.length ? ` AND ${conditions.join(' AND ')}` : ''}`;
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
    return result.rows;
  }

  async function create(input, performedBy) {
    const { emp_id, shift_id, effective_date, end_date } = input;
    if (!emp_id) throw createError('emp_id is required.');
    if (!shift_id) throw createError('shift_id is required.');
    if (!effective_date) throw createError('effective_date is required.');

    // Overlap check
    const overlapResult = await pool.query(
      `SELECT id FROM employee_shifts
       WHERE emp_id = $1 AND archived_at IS NULL
         AND (end_date IS NULL OR end_date >= $2::date)
         AND effective_date <= COALESCE($3::date, '9999-12-31'::date)`,
      [emp_id, effective_date, end_date || null]
    );

    if (overlapResult.rows.length > 0) {
      throw createError('Employee already has an active shift assignment for this date range.', 409);
    }

    const result = await pool.query(
      `INSERT INTO employee_shifts
         (emp_id, shift_id, effective_date, end_date, assigned_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [emp_id, shift_id, effective_date, end_date || null, performedBy]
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
          performedBy,
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    return assignment;
  }

  async function update(id, input, performedBy) {
    const { shift_id, effective_date, end_date } = input;
    const oldResult = await pool.query(
      'SELECT * FROM employee_shifts WHERE id = $1 AND archived_at IS NULL',
      [id]
    );
    if (oldResult.rows.length === 0) return null;

    const oldAssignment = oldResult.rows[0];
    const result = await pool.query(
      `UPDATE employee_shifts
       SET shift_id       = COALESCE($2, shift_id),
           effective_date = COALESCE($3, effective_date),
           end_date       = COALESCE($4, end_date)
       WHERE id = $1
       RETURNING *`,
      [id, shift_id, effective_date, end_date]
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
          performedBy,
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    return updatedAssignment;
  }

  // Records are archived, never hard-deleted (AGENTS.md §5).
  async function archive(id, performedBy) {
    const result = await pool.query(
      `UPDATE employee_shifts SET archived_at = NOW(), archived_by = $2
       WHERE id = $1 AND archived_at IS NULL RETURNING *`,
      [id, performedBy]
    );
    if (result.rows.length === 0) return null;

    const deletedAssignment = result.rows[0];

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          null,
          'SHIFT_ASSIGNMENT_ARCHIVED',
          'shift_assignment',
          deletedAssignment.id.toString(),
          JSON.stringify({
            emp_id: deletedAssignment.emp_id,
            shift_id: deletedAssignment.shift_id,
            effective_date: deletedAssignment.effective_date,
          }),
          performedBy,
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    return { message: 'Shift assignment archived successfully.' };
  }

  async function unassigned() {
    const result = await pool.query(
      `SELECT e.emp_id, e.first_name, e.last_name, e.department, e.position
       FROM employees e
       WHERE e.status = 'Active'
         AND NOT EXISTS (
           SELECT 1 FROM employee_shifts es
           WHERE es.emp_id = e.emp_id AND es.archived_at IS NULL
             AND es.effective_date <= CURRENT_DATE
             AND (es.end_date IS NULL OR es.end_date >= CURRENT_DATE)
         )
       ORDER BY e.department, e.last_name, e.first_name`
    );
    return result.rows;
  }

  async function batchCreate({ shift_id, emp_ids, effective_date, end_date }, performedBy) {
    if (!shift_id) throw createError('shift_id is required.');
    if (!emp_ids?.length) throw createError('emp_ids array is required and must not be empty.');
    if (!effective_date) throw createError('effective_date is required.');

    const assigned = [];
    const skipped = [];

    for (const emp_id of emp_ids) {
      try {
        // Overlap check per employee
        const overlapResult = await pool.query(
          `SELECT id FROM employee_shifts
           WHERE emp_id = $1 AND archived_at IS NULL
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
          [emp_id, shift_id, effective_date, end_date || null, performedBy]
        );

        assigned.push(result.rows[0]);

        // Audit per employee
        try {
          await pool.query(
            `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
            [null, 'SHIFT_ASSIGNED', 'shift_assignment', result.rows[0].id.toString(),
             JSON.stringify({ emp_id, shift_id, effective_date, end_date, batch: true }),
             performedBy]
          );
        } catch (auditError) {
          console.error('Audit error:', auditError);
        }
      } catch (err) {
        skipped.push({ emp_id, reason: err.message });
      }
    }

    return {
      assigned_count: assigned.length,
      skipped_count: skipped.length,
      assigned,
      skipped,
    };
  }

  async function calendar(query = {}) {
    const year = parseInt(query.year || new Date().getFullYear());
    const month = parseInt(query.month || new Date().getMonth() + 1);
    const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
    const monthEnd = new Date(year, month, 0).toISOString().split('T')[0];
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
         AND es.archived_at IS NULL AND st.archived_at IS NULL
         AND es.effective_date <= $2
         AND (es.end_date IS NULL OR es.end_date >= $1)
       ORDER BY e.department, e.last_name, e.first_name`,
      [monthStart, monthEnd]
    );
    return result.rows;
  }

  async function current(empId) {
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
         AND es.archived_at IS NULL AND st.archived_at IS NULL
         AND es.effective_date <= NOW()
         AND (es.end_date IS NULL OR es.end_date >= NOW())
       ORDER BY es.effective_date DESC
       LIMIT 1`,
      [empId]
    );
    return result.rows[0] || null;
  }

  return { list, create, update, archive, unassigned, batchCreate, calendar, current };
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createShiftAssignmentService };
