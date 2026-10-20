const { httpError } = require('./identity-errors');

// Always returned for reset requests so account existence cannot be enumerated.
const RESET_REQUEST_RESPONSE = {
  success: true,
  message: 'If the Employee ID and email match our records, password reset instructions have been sent to that email.',
};

/**
 * Login, session profile and password flows.
 *
 * deps: { comparePassword, hashPassword, jwt, jwtSecret, fetchUserProfile,
 *         signSessionToken, signMfaChallengeToken, sendPasswordResetEmail }
 */
function createAuthService(pool, deps) {
  const {
    comparePassword,
    hashPassword,
    jwt,
    jwtSecret,
    fetchUserProfile,
    signSessionToken,
    signMfaChallengeToken,
    sendPasswordResetEmail,
  } = deps;

  async function login(body, ctx = {}) {
    const { emp_id, password } = body;

    if (!emp_id || !password) {
      throw httpError(400, 'Employee ID and password are required.');
    }

    const result = await pool.query(
      `SELECT u.emp_id, u.password_hash, u.role, u.is_active,
              u.email_verified, u.mfa_enabled, u.mfa_secret,
              e.first_name, e.last_name, e.email, e.department, e.position, 
              e.status, e.salary, e.biometric_id, e.date_hired
       FROM users u
       JOIN employees e ON u.emp_id = e.emp_id
       WHERE u.emp_id = $1`,
      [emp_id]
    );

    if (result.rows.length === 0) {
      console.warn(`[Auth] Failed login — unknown emp_id: ${emp_id} from ${ctx.ip}`);
      throw httpError(401, 'Invalid Employee ID or password.');
    }

    const user = result.rows[0];

    if (!user.is_active || user.status === 'Inactive') {
      throw httpError(401, 'Account is inactive. Contact HR.');
    }

    const validPassword = await comparePassword(password, user.password_hash);
    if (!validPassword) {
      console.warn(`[Auth] Failed login — bad password for ${emp_id} from ${ctx.ip}`);
      throw httpError(401, 'Invalid Employee ID or password.');
    }

    // MFA challenge (Google Authenticator / TOTP)
    if (user.mfa_enabled && user.mfa_secret) {
      const mfaToken = signMfaChallengeToken(user.emp_id);
      return {
        success: true,
        mfaRequired: true,
        mfaToken,
        email: user.email,
      };
    }

    const token = signSessionToken(user.emp_id, user.role);
    const profile = await fetchUserProfile(user.emp_id);

    await pool.query('UPDATE users SET last_login = NOW() WHERE emp_id = $1', [emp_id]);

    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          emp_id,
          'USER_LOGIN',
          'user',
          emp_id,
          JSON.stringify({
            ip_address: ctx.ip || ctx.remoteAddress,
            user_agent: ctx.userAgent,
            mfa: false,
          }),
          emp_id,
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    const emailVerificationRequired = profile ? !profile.email_verified : false;
    return {
      success: true,
      token,
      user: profile,
      emailVerificationRequired,
    };
  }

  async function getProfile(empId) {
    const profile = await fetchUserProfile(empId);
    if (!profile) throw httpError(404, 'User not found.');
    return profile;
  }

  async function requestPasswordReset(body) {
    const { emp_id, email } = body;

    if (!emp_id || !email) {
      throw httpError(400, 'Employee ID and email are required.');
    }

    const result = await pool.query(
      `SELECT e.emp_id, e.first_name, e.last_name, e.email, u.is_active
       FROM employees e
       JOIN users u ON e.emp_id = u.emp_id
       WHERE e.emp_id = $1 AND LOWER(e.email) = LOWER($2)`,
      [emp_id, email]
    );

    if (result.rows.length === 0) {
      return RESET_REQUEST_RESPONSE;
    }

    const user = result.rows[0];

    if (!user.is_active) {
      return RESET_REQUEST_RESPONSE;
    }

    // Reset token is valid for 1 hour
    const resetToken = jwt.sign(
      { emp_id: user.emp_id, purpose: 'password_reset' },
      jwtSecret,
      { algorithm: 'HS256', expiresIn: '1h' }
    );

    await pool.query(
      `INSERT INTO password_reset_tokens (emp_id, token, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '1 hour')
       ON CONFLICT (emp_id) DO UPDATE SET
         token = EXCLUDED.token,
         expires_at = EXCLUDED.expires_at,
         used = FALSE`,
      [user.emp_id, resetToken]
    );

    try {
      await sendPasswordResetEmail(user.email, user.first_name, resetToken);
    } catch (emailErr) {
      // Not exposed to the client — the token is still valid in the DB
      console.error('[Auth] Failed to send reset email:', emailErr.message);
    }

    return RESET_REQUEST_RESPONSE;
  }

  async function resetPassword(body) {
    const { token, new_password } = body;

    if (!token || !new_password) {
      throw httpError(400, 'Token and new password are required.');
    }

    if (new_password.length < 8) {
      throw httpError(400, 'Password must be at least 8 characters long.');
    }

    let decoded;
    try {
      decoded = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
    } catch (err) {
      throw httpError(401, 'Invalid or expired reset token.');
    }

    if (decoded.purpose !== 'password_reset') {
      throw httpError(401, 'Invalid token purpose.');
    }

    const tokenResult = await pool.query(
      `SELECT * FROM password_reset_tokens 
       WHERE emp_id = $1 AND token = $2 AND used = FALSE AND expires_at > NOW()`,
      [decoded.emp_id, token]
    );

    if (tokenResult.rows.length === 0) {
      throw httpError(401, 'Invalid, expired, or already used reset token.');
    }

    const hashedPassword = await hashPassword(new_password, 12);

    await pool.query(
      'UPDATE users SET password_hash = $1 WHERE emp_id = $2',
      [hashedPassword, decoded.emp_id]
    );

    await pool.query(
      'UPDATE password_reset_tokens SET used = TRUE WHERE emp_id = $1 AND token = $2',
      [decoded.emp_id, token]
    );

    return {
      success: true,
      message: 'Password has been reset successfully. You can now login with your new password.',
    };
  }

  async function changePassword(empId, body) {
    const { current_password, new_password } = body;

    if (!current_password || !new_password) {
      throw httpError(400, 'Current password and new password are required.');
    }
    if (new_password.length < 8) {
      throw httpError(400, 'New password must be at least 8 characters long.');
    }
    if (new_password.length > 128) {
      throw httpError(400, 'New password must not exceed 128 characters.');
    }
    if (current_password === new_password) {
      throw httpError(400, 'New password must be different from your current password.');
    }

    const result = await pool.query(
      'SELECT password_hash FROM users WHERE emp_id = $1',
      [empId]
    );
    if (result.rows.length === 0) {
      throw httpError(404, 'User not found.');
    }

    const valid = await comparePassword(current_password, result.rows[0].password_hash);
    if (!valid) {
      throw httpError(401, 'Current password is incorrect.');
    }

    const hashed = await hashPassword(new_password, 12);
    await pool.query('UPDATE users SET password_hash = $1 WHERE emp_id = $2', [hashed, empId]);

    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, 'PASSWORD_CHANGED', 'user', $1, $2, $1, NOW())`,
        [empId, JSON.stringify({ method: 'self_service' })]
      );
    } catch { /* non-fatal */ }

    return { success: true, message: 'Password changed successfully.' };
  }

  return { login, getProfile, requestPasswordReset, resetPassword, changePassword };
}

module.exports = { createAuthService, RESET_REQUEST_RESPONSE };
