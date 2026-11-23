const { lockSuperAdminChanges, requireAnotherActiveSuperAdmin } = require('../identity/account-roles');

function createEmployeeLifecycleService(pool, identityService) {
  async function toggleActiveStatus(empId) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await lockSuperAdminChanges(client);
      const current = await client.query(
        'SELECT status FROM employees WHERE emp_id = $1 FOR UPDATE',
        [empId]
      );
      if (current.rows.length === 0) {
        await client.query('ROLLBACK');
        return null;
      }

      const newStatus = String(current.rows[0].status).toUpperCase() === 'ACTIVE' ? 'Inactive' : 'Active';
      const isActive = newStatus === 'Active';
      if (!isActive) await requireAnotherActiveSuperAdmin(client, empId);
      await client.query(
        'UPDATE employees SET status = $2, updated_at = NOW() WHERE emp_id = $1',
        [empId, newStatus]
      );
      await identityService.setAccountActive(client, empId, isActive);
      await client.query('COMMIT');
      return { message: `Employee ${newStatus === 'Active' ? 'reactivated' : 'deactivated'}.` };
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Employee status toggle rollback error:', rollbackError.message);
      }
      throw err;
    } finally {
      client.release();
    }
  }

  return { toggleActiveStatus };
}

module.exports = { createEmployeeLifecycleService };
