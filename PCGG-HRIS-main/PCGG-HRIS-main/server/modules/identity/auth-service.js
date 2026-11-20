const { httpError } = require('./identity-errors');

function createAuthService(pool, { comparePassword, fetchUserProfile, signSessionToken, signMfaChallengeToken }) {
  async function login(body, ctx = {}) {
    const { emp_id, password } = body;
    if (!emp_id || !password) throw httpError(400, 'Employee ID and password are required.');

    const result = await pool.query(
      `SELECT u.emp_id, u.password_hash, u.role, u.is_active,
              u.email_verified, u.mfa_enabled, u.mfa_secret, u.must_change_password, u.session_version,
              e.first_name, e.last_name, e.email, e.department, e.position,
              e.status, e.salary, e.biometric_id, e.date_hired
       FROM users u JOIN employees e ON u.emp_id = e.emp_id WHERE u.emp_id = $1`, [emp_id]
    );
    if (!result.rows.length) {
      console.warn(`[Auth] Failed login — unknown emp_id: ${emp_id} from ${ctx.ip}`);
      throw httpError(401, 'Invalid Employee ID or password.');
    }
    const user = result.rows[0];
    if (!user.is_active || user.status === 'Inactive') throw httpError(401, 'Account is inactive. Contact HR.');
    if (!(await comparePassword(password, user.password_hash))) {
      console.warn(`[Auth] Failed login — bad password for ${emp_id} from ${ctx.ip}`);
      throw httpError(401, 'Invalid Employee ID or password.');
    }
    if (password === 'pcgg1234' && !user.must_change_password) {
      const flagged = await pool.query(
        'UPDATE users SET must_change_password = TRUE WHERE emp_id = $1 AND password_hash = $2 RETURNING emp_id',
        [emp_id, user.password_hash]
      );
      if (!flagged.rows.length) throw httpError(401, 'Please log in again.');
    }
    if (user.mfa_enabled && user.mfa_secret) {
      return {
        success: true, mfaRequired: true,
        mfaToken: signMfaChallengeToken(user.emp_id, user.session_version),
        email: user.email,
      };
    }
    const token = signSessionToken(user.emp_id, user.role, user.session_version);
    const profile = await fetchUserProfile(user.emp_id);
    await pool.query('UPDATE users SET last_login = NOW() WHERE emp_id = $1', [emp_id]);
    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [emp_id, 'USER_LOGIN', 'user', emp_id, JSON.stringify({
          ip_address: ctx.ip || ctx.remoteAddress, user_agent: ctx.userAgent, mfa: false,
        }), emp_id]
      );
    } catch (error) {
      console.error('Error logging audit trail:', error);
    }
    return { success: true, token, user: profile, emailVerificationRequired: profile ? !profile.email_verified : false };
  }

  async function getProfile(empId) {
    const profile = await fetchUserProfile(empId);
    if (!profile) throw httpError(404, 'User not found.');
    return profile;
  }
  return { login, getProfile };
}

module.exports = { createAuthService };
