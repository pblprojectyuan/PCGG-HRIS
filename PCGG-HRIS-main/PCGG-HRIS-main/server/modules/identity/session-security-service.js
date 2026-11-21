function createSessionSecurityService(pool) {
  async function getSessionState(empId) {
    const result = await pool.query(
      `SELECT u.is_active, u.role, u.session_version, u.must_change_password, u.email_verified, e.status, e.department
       FROM users u JOIN employees e ON e.emp_id = u.emp_id WHERE u.emp_id = $1`,
      [empId]
    );
    return result.rows[0] || null;
  }
  return { getSessionState };
}

module.exports = { createSessionSecurityService };
