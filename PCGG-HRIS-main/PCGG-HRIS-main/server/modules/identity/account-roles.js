const ACCOUNT_ROLES = [
  'Super Administrator', 'HR Administrator', 'Payroll Officer',
  'Department Supervisor', 'Finance / Auditor', 'Regular Employee',
];

function validateAccountRole(role) {
  if (!ACCOUNT_ROLES.includes(role)) {
    throw Object.assign(new Error('Select a valid account role.'), { status: 400 });
  }
}

async function lockSuperAdminChanges(client) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('pcgg.active_super_admin'))");
}

async function requireAnotherActiveSuperAdmin(client, empId) {
  const { rows } = await client.query(
    `SELECT EXISTS (
       SELECT 1 FROM users u JOIN employees e ON e.emp_id = u.emp_id
       WHERE u.emp_id = $1 AND u.role = 'Super Administrator'
         AND u.is_active = TRUE AND e.status IS DISTINCT FROM 'Inactive'
     ) AS target_active,
     EXISTS (
       SELECT 1 FROM users u JOIN employees e ON e.emp_id = u.emp_id
       WHERE u.emp_id <> $1 AND u.role = 'Super Administrator'
         AND u.is_active = TRUE AND e.status IS DISTINCT FROM 'Inactive'
     ) AS other_active`,
    [empId]
  );
  if (!rows.length) throw new Error('Unable to verify Super Administrator accounts.');
  if (rows[0].target_active && !rows[0].other_active) {
    throw Object.assign(new Error('At least one active Super Administrator must remain.'), { status: 409 });
  }
}

module.exports = { ACCOUNT_ROLES, validateAccountRole, lockSuperAdminChanges, requireAnotherActiveSuperAdmin };
