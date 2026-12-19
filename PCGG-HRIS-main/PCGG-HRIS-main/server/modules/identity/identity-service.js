const { randomBytes } = require('crypto');
const { validateAccountRole } = require('./account-roles');

function createIdentityService({ hashPassword }) {
  async function createEmployeeUser(client, { emp_id, password, role = 'Regular Employee' }) {
    validateAccountRole(role);
    // Create user credentials
    // No shared default password (security rules "known deferred risks"): when
    // no initial password is given, the account gets a random one nobody knows,
    // so it cannot be used until HR issues a password reset.
    const initialPassword = password || randomBytes(32).toString('base64url');
    const passwordHash = await hashPassword(initialPassword, 12);
    await client.query(
      'INSERT INTO users (emp_id, password_hash, role, email_verified, must_change_password) VALUES ($1, $2, $3, FALSE, TRUE)',
      [emp_id, passwordHash, role]
    );
  }

  async function updateEmployeeRole(client, empId, role) {
    await client.query('UPDATE users SET role = $2 WHERE emp_id = $1', [empId, role]);
  }

  async function setAccountActive(client, empId, isActive) {
    await client.query('UPDATE users SET is_active = $2 WHERE emp_id = $1', [empId, isActive]);
  }

  async function invalidateEmailSecurity(client, empId, performedBy) {
    await client.query('UPDATE users SET email_verified = FALSE, session_version = session_version + 1 WHERE emp_id = $1', [empId]);
    await client.query('UPDATE email_verification_tokens SET used = TRUE WHERE emp_id = $1', [empId]);
    await client.query('UPDATE password_change_challenges SET used = TRUE WHERE emp_id = $1', [empId]);
    await client.query("UPDATE password_reset_requests SET status = 'Expired' WHERE emp_id = $1 AND status IN ('Pending', 'Approved')", [empId]);
    await client.query(
      `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, performed_by, created_at)
       VALUES ($1, 'ACCOUNT_EMAIL_CHANGED', 'user', $1, $2, NOW())`, [empId, performedBy]
    );
  }

  return { createEmployeeUser, updateEmployeeRole, setAccountActive, invalidateEmailSecurity };
}

module.exports = { createIdentityService };
