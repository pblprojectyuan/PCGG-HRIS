const { httpError } = require('./identity-errors');

/**
 * MFA (TOTP) and email-verification flows.
 *
 * deps: { comparePassword, jwt, jwtSecret, verifyTotp, generateSecret, qrDataUrl,
 *         fetchUserProfile, signSessionToken, issueEmailVerification }
 */
function createIdentityMfaService(pool, deps) {
  const {
    comparePassword,
    jwt,
    jwtSecret,
    verifyTotp,
    generateSecret,
    qrDataUrl,
    fetchUserProfile,
    signSessionToken,
    issueEmailVerification,
  } = deps;

  async function verifyMfaLogin(body, ctx = {}) {
    const { mfaToken, code } = body;
    if (!mfaToken || !code) {
      throw httpError(400, 'MFA token and code are required.');
    }

    let decoded;
    try {
      decoded = jwt.verify(mfaToken, jwtSecret, { algorithms: ['HS256'] });
    } catch {
      throw httpError(401, 'MFA session expired. Please log in again.');
    }
    if (decoded.purpose !== 'mfa_challenge') {
      throw httpError(401, 'Invalid MFA session.');
    }

    const userResult = await pool.query(
      'SELECT mfa_secret, mfa_enabled, role, session_version, is_active FROM users WHERE emp_id = $1',
      [decoded.emp_id]
    );
    if (userResult.rows.length === 0 || !userResult.rows[0].mfa_enabled || !userResult.rows[0].is_active ||
        !Number.isInteger(decoded.session_version) || decoded.session_version !== userResult.rows[0].session_version) {
      throw httpError(401, 'MFA is not enabled for this account.');
    }

    if (!verifyTotp(userResult.rows[0].mfa_secret, code)) {
      console.warn(`[Auth] MFA failed for ${decoded.emp_id} from ${ctx.ip}`);
      throw httpError(401, 'Invalid authenticator code.');
    }

    const profile = await fetchUserProfile(decoded.emp_id);
    if (!profile) {
      throw httpError(404, 'User not found.');
    }

    const token = signSessionToken(profile.emp_id, profile.role, userResult.rows[0].session_version);
    await pool.query('UPDATE users SET last_login = NOW() WHERE emp_id = $1', [profile.emp_id]);

    return {
      success: true,
      token,
      user: profile,
      emailVerificationRequired: !profile.email_verified,
    };
  }

  async function verifyEmail(body) {
    const { token } = body;
    if (!token) throw httpError(400, 'Verification token is required.');

    let decoded;
    try {
      decoded = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
    } catch {
      throw httpError(401, 'Invalid or expired verification token.');
    }
    if (decoded.purpose !== 'email_verify') {
      throw httpError(401, 'Invalid token purpose.');
    }

    if (typeof decoded.email !== 'string' || !Number.isInteger(decoded.session_version)) {
      throw httpError(401, 'Invalid, expired, or already used token.');
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const employee = await client.query('SELECT email FROM employees WHERE emp_id = $1 FOR UPDATE', [decoded.emp_id]);
      const user = await client.query('SELECT session_version FROM users WHERE emp_id = $1 FOR UPDATE', [decoded.emp_id]);
      const row = await client.query(
        `SELECT emp_id FROM email_verification_tokens
         WHERE emp_id = $1 AND token = $2 AND used = FALSE AND expires_at > NOW() FOR UPDATE`,
        [decoded.emp_id, token]
      );
      if (!employee.rows.length || employee.rows[0].email !== decoded.email || !user.rows.length ||
          user.rows[0].session_version !== decoded.session_version || !row.rows.length) {
        throw httpError(401, 'Invalid, expired, or already used token.');
      }
      await client.query('UPDATE users SET email_verified = TRUE WHERE emp_id = $1', [decoded.emp_id]);
      await client.query('UPDATE email_verification_tokens SET used = TRUE WHERE emp_id = $1', [decoded.emp_id]);
      await client.query('COMMIT');
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('[Auth] Rollback failed:', rollbackError.message); }
      throw error;
    } finally { client.release(); }

    return { success: true, message: 'Email verified successfully.' };
  }

  async function resendVerification(empId) {
    const row = await pool.query(
      `SELECT e.email, e.first_name, u.email_verified
       FROM users u JOIN employees e ON e.emp_id = u.emp_id
       WHERE u.emp_id = $1`,
      [empId]
    );
    if (row.rows.length === 0) throw httpError(404, 'User not found.');
    if (row.rows[0].email_verified) {
      return { success: true, message: 'Email is already verified.' };
    }

    await issueEmailVerification(empId, row.rows[0].email, row.rows[0].first_name);
    return { success: true, message: 'Verification email sent.' };
  }

  async function startSetup(empId) {
    const secret = generateSecret(empId);
    await pool.query(
      `UPDATE users SET mfa_pending_secret = $2, mfa_secret = NULL, mfa_enabled = FALSE
       WHERE emp_id = $1`,
      [empId, secret.base32]
    );

    const qr = await qrDataUrl(secret.otpauth_url);
    return {
      qrDataUrl: qr,
      manualEntryKey: secret.base32,
      issuer: secret.issuer,
    };
  }

  async function enable(empId, body) {
    const { code } = body;
    if (!code) throw httpError(400, 'Authenticator code is required.');

    const row = await pool.query(
      'SELECT mfa_pending_secret FROM users WHERE emp_id = $1',
      [empId]
    );
    if (!row.rows[0]?.mfa_pending_secret) {
      throw httpError(400, 'Start MFA setup first.');
    }
    if (!verifyTotp(row.rows[0].mfa_pending_secret, code)) {
      throw httpError(401, 'Invalid code. Check your authenticator app and try again.');
    }

    await pool.query(
      `UPDATE users SET mfa_secret = mfa_pending_secret, mfa_pending_secret = NULL,
       mfa_enabled = TRUE WHERE emp_id = $1`,
      [empId]
    );

    return { success: true, message: 'Authenticator app enabled.' };
  }

  async function disable(empId, body) {
    const { password, code } = body;
    if (!password || !code) {
      throw httpError(400, 'Password and authenticator code are required.');
    }

    const row = await pool.query(
      'SELECT password_hash, mfa_secret, mfa_enabled FROM users WHERE emp_id = $1',
      [empId]
    );
    if (!row.rows[0]?.mfa_enabled) {
      throw httpError(400, 'MFA is not enabled.');
    }

    const valid = await comparePassword(password, row.rows[0].password_hash);
    if (!valid) throw httpError(401, 'Incorrect password.');
    if (!verifyTotp(row.rows[0].mfa_secret, code)) {
      throw httpError(401, 'Invalid authenticator code.');
    }

    await pool.query(
      `UPDATE users SET mfa_enabled = FALSE, mfa_secret = NULL, mfa_pending_secret = NULL
       WHERE emp_id = $1`,
      [empId]
    );

    return { success: true, message: 'Authenticator app disabled.' };
  }

  async function getStatus(empId) {
    const row = await pool.query(
      `SELECT email_verified, mfa_enabled,
              mfa_pending_secret IS NOT NULL AS mfa_setup_pending
       FROM users WHERE emp_id = $1`,
      [empId]
    );
    if (row.rows.length === 0) throw httpError(404, 'User not found.');
    return row.rows[0];
  }

  return {
    verifyMfaLogin,
    verifyEmail,
    resendVerification,
    startSetup,
    enable,
    disable,
    getStatus,
  };
}

module.exports = { createIdentityMfaService };
