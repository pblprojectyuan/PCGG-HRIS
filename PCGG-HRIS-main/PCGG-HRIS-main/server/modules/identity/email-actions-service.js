const { httpError } = require('./identity-errors');

function createEmailActionsService(pool, { jwt, jwtSecret, issueEmailVerification }) {
  async function verifyEmail(body) {
    const { token } = body;
    if (!token) throw httpError(400, 'Verification token is required.');
    let decoded;
    try {
      decoded = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
    } catch {
      throw httpError(401, 'Invalid or expired verification token.');
    }
    if (decoded.purpose !== 'email_verify') throw httpError(401, 'Invalid token purpose.');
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

  async function resendVerification(empId, body = {}) {
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        (body.reuse_existing !== undefined && typeof body.reuse_existing !== 'boolean')) {
      throw httpError(400, 'Invalid verification request.');
    }
    const row = await pool.query(
      `SELECT e.email, e.first_name, u.email_verified
       FROM users u JOIN employees e ON e.emp_id = u.emp_id
       WHERE u.emp_id = $1`, [empId]
    );
    if (!row.rows.length) throw httpError(404, 'User not found.');
    if (row.rows[0].email_verified) return { success: true, message: 'Email is already verified.' };
    await issueEmailVerification(empId, row.rows[0].email, row.rows[0].first_name,
      { reuseExisting: body.reuse_existing === true });
    return { success: true, message: 'Verification email sent.' };
  }
  return { verifyEmail, resendVerification };
}

module.exports = { createEmailActionsService };
