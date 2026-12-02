const PRIVILEGED_ROLES = Object.freeze([
  'Super Administrator', 'HR Administrator', 'Payroll Officer',
  'Department Supervisor', 'Finance / Auditor',
]);
const EMPLOYEE_ROLE = 'Regular Employee';
// Applicants are not staff: the role is never assignable through employee
// provisioning (validateAccountRole rejects it) and has no employee record.
const APPLICANT_ROLE = 'Applicant';

// Roles HR may assign to an employee account.
const ACCOUNT_ROLES = Object.freeze([...PRIVILEGED_ROLES, EMPLOYEE_ROLE]);
const ALL_ROLES = Object.freeze([...ACCOUNT_ROLES, APPLICANT_ROLE]);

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

module.exports = {
  ACCOUNT_ROLES,
  PRIVILEGED_ROLES,
  EMPLOYEE_ROLE,
  APPLICANT_ROLE,
  ALL_ROLES,
  validateAccountRole,
  lockSuperAdminChanges,
  requireAnotherActiveSuperAdmin,
};
