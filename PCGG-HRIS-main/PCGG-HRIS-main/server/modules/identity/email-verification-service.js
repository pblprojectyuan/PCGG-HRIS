function createEmailVerificationService(pool, { signToken, sendEmail }) {
  async function issue(empId, email, firstName) {
    const client = await pool.connect();
    let token;
    try {
      await client.query('BEGIN');
      const employee = await client.query('SELECT email FROM employees WHERE emp_id = $1 FOR UPDATE', [empId]);
      const user = await client.query('SELECT session_version, email_verified FROM users WHERE emp_id = $1 FOR UPDATE', [empId]);
      if (!employee.rows.length || !user.rows.length || employee.rows[0].email !== email || user.rows[0].email_verified) {
        const error = new Error('Email address or verification status changed. Please try again.');
        error.status = 409;
        throw error;
      }
      token = signToken(empId, email, user.rows[0].session_version);
      await client.query(
        `INSERT INTO email_verification_tokens (emp_id, token, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '24 hours')
         ON CONFLICT (emp_id) DO UPDATE SET
           token = EXCLUDED.token,
           expires_at = EXCLUDED.expires_at,
           used = FALSE`,
        [empId, token]
      );
      await client.query('COMMIT');
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('[Auth] Rollback failed:', rollbackError.message); }
      throw error;
    } finally { client.release(); }
    await sendEmail(email, firstName, token);
    return token;
  }
  return { issue };
}

module.exports = { createEmailVerificationService };
