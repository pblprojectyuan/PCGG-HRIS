/**
 * Access control helpers — shared role checks and ownership guards.
 */
const HR_ROLES = ['Super Administrator', 'HR Administrator'];
const PAYROLL_ROLES = ['Super Administrator', 'HR Administrator', 'Payroll Officer'];
const FINANCE_ROLES = ['Super Administrator', 'Finance / Auditor', 'Payroll Officer'];
const EMPLOYEE_LIST_ROLES = [
  ...HR_ROLES,
  'Department Supervisor',
  'Payroll Officer',
  'Finance / Auditor',
];
const LEAVE_APPROVER_ROLES = [...HR_ROLES, 'Department Supervisor'];

function hasRole(user, ...roles) {
  return Boolean(user && roles.includes(user.role));
}

function isHR(user) {
  return hasRole(user, ...HR_ROLES);
}

function isSuperAdmin(user) {
  return user?.role === 'Super Administrator';
}

function canListEmployees(user) {
  return EMPLOYEE_LIST_ROLES.includes(user?.role);
}

function canManageEmployees(user) {
  return isHR(user);
}

function isSelf(user, empId) {
  return user?.emp_id === empId;
}

function requireAnyRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Not authenticated.' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions.' });
    }
    next();
  };
}

async function canAccessEmployee(pool, user, targetEmpId) {
  if (isHR(user) || hasRole(user, 'Payroll Officer', 'Finance / Auditor')) {
    return true;
  }
  if (isSelf(user, targetEmpId)) {
    return true;
  }
  if (user.role === 'Department Supervisor') {
    const [target, supervisor] = await Promise.all([
      pool.query('SELECT department FROM employees WHERE emp_id = $1', [targetEmpId]),
      pool.query('SELECT department FROM employees WHERE emp_id = $1', [user.emp_id]),
    ]);
    if (target.rows.length === 0) return false;
    return supervisor.rows[0]?.department === target.rows[0].department;
  }
  return false;
}

const PRIVILEGED_EMPLOYEE_FIELDS = new Set([
  'role',
  'status',
  'salary',
  'position_id',
  'step',
  'employee_type',
  'department',
  'biometric_id',
  'leave_balances',
  'position',
  'date_hired',
  'salary_grade_id',
]);

function stripPrivilegedEmployeeFields(body) {
  const copy = { ...body };
  for (const key of PRIVILEGED_EMPLOYEE_FIELDS) {
    delete copy[key];
  }
  return copy;
}

module.exports = {
  HR_ROLES,
  PAYROLL_ROLES,
  FINANCE_ROLES,
  EMPLOYEE_LIST_ROLES,
  LEAVE_APPROVER_ROLES,
  hasRole,
  isHR,
  isSuperAdmin,
  canListEmployees,
  canManageEmployees,
  isSelf,
  requireAnyRole,
  canAccessEmployee,
  stripPrivilegedEmployeeFields,
  PRIVILEGED_EMPLOYEE_FIELDS,
};
