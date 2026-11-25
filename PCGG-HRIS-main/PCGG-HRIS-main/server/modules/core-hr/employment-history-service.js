const EMPLOYMENT_HISTORY_HR_ROLES = ['Super Administrator', 'HR Administrator'];

function createEmploymentHistoryService(pool) {
  async function listByEmployee(user, empId) {
    // Employees can only see their own history; HR sees all
    const isHR = EMPLOYMENT_HISTORY_HR_ROLES.includes(user.role);
    if (!isHR && user.emp_id !== empId) throw createError('Access denied.', 403);

    const result = await pool.query(
      `SELECT
         eh.*,
         e.first_name AS recorded_by_first,
         e.last_name  AS recorded_by_last
       FROM employment_history eh
       LEFT JOIN employees e ON e.emp_id = eh.recorded_by
       WHERE eh.emp_id = $1
       ORDER BY eh.effective_date DESC, eh.created_at DESC`,
      [empId]
    );
    return result.rows;
  }

  async function create(user, data = {}) {
    const { emp_id, change_type, old_value, new_value, effective_date, notes } = data;
    const result = await pool.query(
      `INSERT INTO employment_history
         (emp_id, change_type, old_value, new_value, effective_date, notes, recorded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        emp_id,
        change_type,
        old_value ? JSON.stringify(old_value) : null,
        JSON.stringify(new_value),
        effective_date || new Date().toISOString().split('T')[0],
        notes || null,
        user.emp_id,
      ]
    );
    return result.rows[0];
  }

  return { listByEmployee, create };
}

function createError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createEmploymentHistoryService, EMPLOYMENT_HISTORY_HR_ROLES };
