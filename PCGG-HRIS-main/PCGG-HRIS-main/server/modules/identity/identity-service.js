function createIdentityService({ hashPassword }) {
  async function createEmployeeUser(client, { emp_id, password, role }) {
    // Create user credentials
    // TODO(security): 'pcgg1234' is a shared default credential acceptable only
    // during development. Before production deployment, replace with a
    // generated random temporary password or forced first-login reset.
    const passwordHash = await hashPassword(password || 'pcgg1234', 12);
    await client.query(
      'INSERT INTO users (emp_id, password_hash, role, email_verified) VALUES ($1, $2, $3, FALSE)',
      [emp_id, passwordHash, role || 'Regular Employee']
    );
  }

  async function updateEmployeeRole(client, empId, role) {
    await client.query('UPDATE users SET role = $2 WHERE emp_id = $1', [empId, role]);
  }

  async function setAccountActive(client, empId, isActive) {
    await client.query('UPDATE users SET is_active = $2 WHERE emp_id = $1', [empId, isActive]);
  }

  async function setEmployeePassword(pool, empId, newPassword, resetBy) {
    const empCheck = await pool.query(
      'SELECT emp_id, first_name, last_name FROM employees WHERE emp_id = $1',
      [empId]
    );
    if (empCheck.rows.length === 0) return null;

    const hashed = await hashPassword(newPassword, 12);
    await pool.query('UPDATE users SET password_hash = $1 WHERE emp_id = $2', [hashed, empId]);

    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, 'PASSWORD_RESET_BY_HR', 'user', $1, $2, $3, NOW())`,
        [empId, JSON.stringify({ reset_by: resetBy, method: 'hr_admin' }), resetBy]
      );
    } catch { /* non-fatal */ }

    return empCheck.rows[0];
  }

  return { createEmployeeUser, updateEmployeeRole, setAccountActive, setEmployeePassword };
}

module.exports = { createIdentityService };
