/**
 * Access control helpers — shared role checks and ownership guards.
 */
const { canAccessHub } = require('../modules/identity/access-policy');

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
// Salary-grade analytics (/api/reports/*). Mirrors the Sidebar "Reports" entry.
// Supervisors are additionally limited to their own department by the service.
const REPORT_ROLES = [...EMPLOYEE_LIST_ROLES];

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

// Hub membership is decided by Identity (modules/identity/access-policy.js).
function requireHub(hub) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Not authenticated.' });
    }
    if (!canAccessHub(req.user.role, hub)) {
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
  'grade',
  'position_id',
  'step',
  'employee_type',
  'department',
  'biometric_id',
  'leave_balances',
  'position',
  'date_hired',
  'salary_grade_id',
  // Org-structure assignment fields — HR only; employees cannot redeploy
  // themselves or change their plantilla seat via self-service edits.
  'plantilla_id',
  'official_department_id',
  'official_division_id',
  'deployed_department_id',
  'deployed_division_id',
  'deployed_sub_unit_id',
  // PDS Item 1 — Name fields are the official CS Form No. 212 record.
  // Only HR may correct them; a self-service edit is stripped back to the
  // value already on file (see stripPrivilegedEmployeeFields below).
  'first_name',
  'last_name',
]);

// PDS (CS Form No. 212) identity fields that must likewise stay in sync with
// the official record and can only be corrected by HR — not by the employee
// editing their own profile. Everything else inside `pds` (contact info,
// education, work experience, etc.) remains freely editable by the employee.
const PRIVILEGED_PDS_FIELDS = new Set([
  'middle_name',
  'name_extension',
  'name_extension_other',
  'date_of_birth',
  'place_of_birth',
  'sex',
]);

function stripPrivilegedEmployeeFields(body) {
  const copy = { ...body };
  for (const key of PRIVILEGED_EMPLOYEE_FIELDS) {
    delete copy[key];
  }
  return copy;
}

/**
 * Reverts locked PDS identity fields (see PRIVILEGED_PDS_FIELDS) back to
 * their current DB values when a non-HR user edits their own profile, so a
 * self-service PUT can't silently rewrite the official record.
 */
function stripPrivilegedPDSFields(incomingPds, currentPds) {
  if (!incomingPds || typeof incomingPds !== 'object') return incomingPds;
  const merged = { ...incomingPds };
  for (const key of PRIVILEGED_PDS_FIELDS) {
    merged[key] = currentPds?.[key] ?? null;
  }
  return merged;
}

const requireSuperAdmin = requireAnyRole('Super Administrator');

module.exports = {
  HR_ROLES,
  PAYROLL_ROLES,
  FINANCE_ROLES,
  EMPLOYEE_LIST_ROLES,
  LEAVE_APPROVER_ROLES,
  REPORT_ROLES,
  hasRole,
  isHR,
  isSuperAdmin,
  requireSuperAdmin,
  canListEmployees,
  canManageEmployees,
  isSelf,
  requireAnyRole,
  requireHub,
  canAccessEmployee,
  stripPrivilegedEmployeeFields,
  stripPrivilegedPDSFields,
  PRIVILEGED_EMPLOYEE_FIELDS,
  PRIVILEGED_PDS_FIELDS,
};
