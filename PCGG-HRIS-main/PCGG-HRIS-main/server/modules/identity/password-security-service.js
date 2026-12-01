const crypto = require('crypto');
const { httpError } = require('./identity-errors');

const GENERIC_REQUEST = {
  success: true,
  message: 'If the employee details match an active account, a password reset request will be sent to HR for review.',
};

function createPasswordSecurityService(pool, { comparePassword, hashPassword, sendCode, secret }) {
  const hashCode = (empId, purpose, code) => crypto.createHmac('sha256', secret)
    .update(`${purpose}\0${empId}\0${code}`).digest('hex');
  const newCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const validCode = (expected, actual) => {
    if (typeof expected !== 'string' || typeof actual !== 'string' || !/^[0-9a-f]{64}$/.test(expected)) return false;
    return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(actual, 'hex'));
  };
  const checkPassword = password => {
    if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
      throw httpError(400, 'Password must be at least 8 characters and at most 72 UTF-8 bytes.');
    }
    if (password === 'pcgg1234') throw httpError(400, 'Choose a password other than the shared default.');
  };
  const checkCode = code => {
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw httpError(400, 'Enter the six-digit verification code.');
  };

  async function sendChangeCode(empId, body = {}) {
    if (typeof body.current_password !== 'string' || !body.current_password || Buffer.byteLength(body.current_password, 'utf8') > 128) {
      throw httpError(400, 'Current password is required.');
    }
    const result = await pool.query(
      `SELECT u.password_hash, u.email_verified, u.session_version, e.email, e.first_name
       FROM users u JOIN employees e ON e.emp_id = u.emp_id WHERE u.emp_id = $1 AND u.is_active = TRUE`, [empId]
    );
    const user = result.rows[0];
    if (!user || !(await comparePassword(body.current_password, user.password_hash))) throw httpError(400, 'Current password is incorrect.');
    if (!user.email_verified) throw httpError(403, 'Verify your email address first.');
    const code = newCode();
    const codeHash = hashCode(empId, 'change', code);
    await pool.query(
      `INSERT INTO password_change_challenges (emp_id, code_hash, expires_at, attempts, session_version, used)
       VALUES ($1, $2, NOW() + INTERVAL '15 minutes', 0, $3, FALSE)
       ON CONFLICT (emp_id) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at,
         attempts = 0, session_version = EXCLUDED.session_version, used = FALSE`,
      [empId, codeHash, user.session_version]
    );
    try {
      await sendCode(user.email, user.first_name, code, 'change');
    } catch (error) {
      await pool.query('UPDATE password_change_challenges SET used = TRUE WHERE emp_id = $1 AND code_hash = $2', [empId, codeHash]);
      console.error('[Auth] Password change email failed:', error.message);
      throw httpError(503, 'Verification email could not be sent. Please try again later.');
    }
    return { success: true, message: 'A verification code has been sent to your email.' };
  }

  async function processPasswordChange(empId, body = {}, verifyOnly = false) {
    const { current_password: current, new_password: password, code, verification_token: verificationToken } = body;
    if (typeof current !== 'string' || !current || Buffer.byteLength(current, 'utf8') > 128) throw httpError(400, 'Current password is required.');
    if (verifyOnly) {
      checkCode(code);
    } else {
      if (typeof verificationToken !== 'string' || !/^[0-9a-f]{64}$/.test(verificationToken)) throw httpError(400, 'Verify the code sent to your email before changing your password.');
      checkPassword(password);
      if (body.confirm_password !== password) throw httpError(400, 'Passwords do not match.');
      if (current === password) throw httpError(400, 'New password must be different from your current password.');
    }
    const initial = await pool.query('SELECT password_hash FROM users WHERE emp_id = $1 AND is_active = TRUE', [empId]);
    if (!initial.rows[0] || !(await comparePassword(current, initial.rows[0].password_hash))) throw httpError(400, 'Current password is incorrect.');
    const client = await pool.connect();
    let finished = false;
    try {
      await client.query('BEGIN');
      const state = await client.query(
        `SELECT c.code_hash, c.attempts, c.used, (c.expires_at > NOW()) AS valid_time,
                c.session_version, u.session_version AS current_version
         FROM password_change_challenges c JOIN users u ON u.emp_id = c.emp_id
         WHERE c.emp_id = $1 AND u.password_hash = $2 AND u.is_active = TRUE AND u.email_verified = TRUE
         FOR UPDATE OF c, u`, [empId, initial.rows[0].password_hash]
      );
      const row = state.rows[0];
      if (!row || row.used || !row.valid_time || row.attempts >= 5 || row.session_version !== row.current_version) {
        await client.query('ROLLBACK');
        finished = true;
        throw httpError(400, 'Verification code is invalid, expired or already used.');
      }
      const verifiedProof = hashCode(empId, 'change-verified', row.code_hash);
      if (verifyOnly ? !validCode(row.code_hash, hashCode(empId, 'change', code)) : !validCode(verifiedProof, verificationToken)) {
        await client.query('UPDATE password_change_challenges SET attempts = attempts + 1 WHERE emp_id = $1', [empId]);
        await client.query('COMMIT');
        finished = true;
        throw httpError(400, 'Verification code is invalid, expired or already used.');
      }
      if (verifyOnly) {
        await client.query('COMMIT');
        finished = true;
        return { success: true, verification_token: verifiedProof, message: 'Email verified. You can now set your new password.' };
      }
      const hashed = await hashPassword(password, 12);
      await client.query('UPDATE password_change_challenges SET used = TRUE WHERE emp_id = $1', [empId]);
      await client.query('UPDATE users SET password_hash = $2, must_change_password = FALSE, session_version = session_version + 1 WHERE emp_id = $1', [empId, hashed]);
      await client.query("UPDATE password_reset_requests SET status = 'Expired' WHERE emp_id = $1 AND status IN ('Pending', 'Approved')", [empId]);
      await client.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, performed_by, created_at)
         VALUES ($1, 'PASSWORD_CHANGED', 'user', $1, $1, NOW())`, [empId]
      );
      await client.query('COMMIT');
      finished = true;
      return { success: true, message: 'Password changed. Please sign in again.' };
    } catch (error) {
      if (!finished) { try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('[Auth] Rollback failed:', rollbackError.message); } }
      throw error;
    } finally { client.release(); }
  }

  async function requestReset(body = {}) {
    const { emp_id: empId, email } = body;
    if (typeof empId !== 'string' || !empId || empId.length > 20 || typeof email !== 'string' || !email || email.length > 200) {
      throw httpError(400, 'Employee ID and email are required.');
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const user = await client.query(
        `SELECT u.emp_id FROM users u JOIN employees e ON e.emp_id = u.emp_id
         WHERE u.emp_id = $1 AND LOWER(e.email) = LOWER($2) AND u.is_active = TRUE AND e.status <> 'Inactive'
         FOR UPDATE OF u`, [empId, email]
      );
      if (user.rows.length) {
        await client.query(
          "UPDATE password_reset_requests SET status = 'Expired' WHERE emp_id = $1 AND status = 'Approved' AND expires_at <= NOW()", [empId]
        );
        await client.query(
          `INSERT INTO password_reset_requests (emp_id)
           SELECT $1 WHERE NOT EXISTS (SELECT 1 FROM password_reset_requests WHERE emp_id = $1 AND status IN ('Pending', 'Approved'))`,
          [empId]
        );
      }
      await client.query('COMMIT');
      return GENERIC_REQUEST;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('[Auth] Rollback failed:', rollbackError.message); }
      throw error;
    } finally { client.release(); }
  }

  async function listRequests() {
    const result = await pool.query(
      `SELECT r.id, r.emp_id, r.status, r.requested_at, e.first_name, e.last_name
       FROM password_reset_requests r JOIN employees e ON e.emp_id = r.emp_id
       WHERE r.status = 'Pending' ORDER BY r.requested_at ASC LIMIT 500`
    );
    return result.rows;
  }

  async function reviewRequest(id, reviewer, decision) {
    if (!/^\d+$/.test(String(id)) || !['approve', 'reject'].includes(decision)) throw httpError(400, 'Invalid request or decision.');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `SELECT r.emp_id, e.email, e.first_name, u.session_version FROM password_reset_requests r
         JOIN users u ON u.emp_id = r.emp_id JOIN employees e ON e.emp_id = r.emp_id
         WHERE r.id = $1 AND r.status = 'Pending' AND u.is_active = TRUE AND e.status <> 'Inactive'
         FOR UPDATE OF r`, [id]
      );
      const row = result.rows[0];
      if (!row) throw httpError(409, 'Request is no longer pending or the account is inactive.');
      if (row.emp_id === reviewer) throw httpError(403, 'You cannot review your own password reset request.');
      if (decision === 'approve') {
        const code = newCode();
        await client.query(
          `UPDATE password_reset_requests SET status = 'Approved', reviewed_by = $2, reviewed_at = NOW(),
           code_hash = $3, expires_at = NOW() + INTERVAL '15 minutes', attempts = 0, session_version = $4 WHERE id = $1`,
          [id, reviewer, hashCode(row.emp_id, 'reset', code), row.session_version]
        );
        try { await sendCode(row.email, row.first_name, code, 'reset'); } catch (error) {
          console.error('[Auth] Password reset email failed:', error.message);
          throw httpError(503, 'Verification email could not be sent. The request remains pending.');
        }
      } else {
        await client.query("UPDATE password_reset_requests SET status = 'Rejected', reviewed_by = $2, reviewed_at = NOW() WHERE id = $1", [id, reviewer]);
      }
      await client.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, performed_by, created_at)
         VALUES ($1, $2, 'password_reset_request', $3, $4, NOW())`,
        [row.emp_id, decision === 'approve' ? 'PASSWORD_RESET_APPROVED' : 'PASSWORD_RESET_REJECTED', String(id), reviewer]
      );
      await client.query('COMMIT');
      return { success: true, message: decision === 'approve' ? 'Request approved and verification code sent.' : 'Request rejected.' };
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('[Auth] Rollback failed:', rollbackError.message); }
      throw error;
    } finally { client.release(); }
  }

  async function resetPassword(body = {}) {
    const { emp_id: empId, code, new_password: password } = body;
    if (typeof empId !== 'string' || !empId || empId.length > 20) throw httpError(400, 'Employee ID is required.');
    checkCode(code);
    checkPassword(password);
    const client = await pool.connect();
    let finished = false;
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `SELECT r.id, r.code_hash, r.attempts, (r.expires_at > NOW()) AS valid_time
         FROM password_reset_requests r JOIN users u ON u.emp_id = r.emp_id
         JOIN employees e ON e.emp_id = r.emp_id
         WHERE r.emp_id = $1 AND r.status = 'Approved' AND r.session_version = u.session_version
           AND u.is_active = TRUE AND e.status <> 'Inactive'
         FOR UPDATE OF r, u`, [empId]
      );
      const row = result.rows[0];
      if (!row || !row.valid_time || row.attempts >= 5) {
        await client.query('ROLLBACK');
        finished = true;
        throw httpError(401, 'Verification code is invalid, expired or already used.');
      }
      if (!validCode(row.code_hash, hashCode(empId, 'reset', code))) {
        await client.query('UPDATE password_reset_requests SET attempts = attempts + 1 WHERE id = $1', [row.id]);
        await client.query('COMMIT');
        finished = true;
        throw httpError(401, 'Verification code is invalid, expired or already used.');
      }
      const hashed = await hashPassword(password, 12);
      await client.query("UPDATE password_reset_requests SET status = 'Completed', completed_at = NOW(), code_hash = NULL WHERE id = $1", [row.id]);
      await client.query('UPDATE users SET password_hash = $2, must_change_password = FALSE, email_verified = TRUE, session_version = session_version + 1 WHERE emp_id = $1', [empId, hashed]);
      await client.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, performed_by, created_at)
         VALUES ($1, 'PASSWORD_RESET', 'user', $1, $1, NOW())`, [empId]
      );
      await client.query('COMMIT');
      finished = true;
      return { success: true, message: 'Password reset. Please sign in with your new password.' };
    } catch (error) {
      if (!finished) { try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('[Auth] Rollback failed:', rollbackError.message); } }
      throw error;
    } finally { client.release(); }
  }

  return {
    sendChangeCode,
    verifyChangeCode: (empId, body) => processPasswordChange(empId, body, true),
    changePassword: (empId, body) => processPasswordChange(empId, body),
    requestReset, listRequests, reviewRequest, resetPassword,
  };
}

module.exports = { createPasswordSecurityService, GENERIC_REQUEST };
