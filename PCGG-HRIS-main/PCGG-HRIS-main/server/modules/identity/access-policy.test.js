const { ACCOUNT_ROLES, PRIVILEGED_ROLES, APPLICANT_ROLE, ALL_ROLES, validateAccountRole } = require('./account-roles');
const {
  HUBS, isKnownRole, isStaffRole, isPrivilegedRole, isApplicantRole, canAccessHub, hubsForRole,
} = require('./access-policy');

describe('role registry', () => {
  test('keeps the five privileged roles and Regular Employee as the six staff roles', () => {
    expect(PRIVILEGED_ROLES).toEqual([
      'Super Administrator', 'HR Administrator', 'Payroll Officer', 'Department Supervisor', 'Finance / Auditor',
    ]);
    expect(ACCOUNT_ROLES).toEqual([...PRIVILEGED_ROLES, 'Regular Employee']);
  });

  test('Applicant is a known role but never assignable to an employee account', () => {
    expect(ALL_ROLES).toContain(APPLICANT_ROLE);
    expect(ACCOUNT_ROLES).not.toContain(APPLICANT_ROLE);
    expect(() => validateAccountRole(APPLICANT_ROLE)).toThrow('Select a valid account role.');
    expect(() => validateAccountRole('Regular Employee')).not.toThrow();
  });
});

describe('hub access policy', () => {
  test.each(PRIVILEGED_ROLES)('%s may enter the admin and employee hubs only', role => {
    expect(hubsForRole(role)).toEqual([HUBS.ADMIN, HUBS.EMPLOYEE]);
  });

  test('Regular Employee is limited to the employee hub', () => {
    expect(hubsForRole('Regular Employee')).toEqual([HUBS.EMPLOYEE]);
  });

  test('Applicant is limited to the applicant hub', () => {
    expect(hubsForRole(APPLICANT_ROLE)).toEqual([HUBS.APPLICANT]);
    expect(canAccessHub(APPLICANT_ROLE, HUBS.ADMIN)).toBe(false);
    expect(canAccessHub(APPLICANT_ROLE, HUBS.EMPLOYEE)).toBe(false);
  });

  test('unknown roles and hubs get no access', () => {
    expect(hubsForRole('Intern')).toEqual([]);
    expect(canAccessHub('Super Administrator', 'unknown')).toBe(false);
    expect(isKnownRole('Intern')).toBe(false);
  });

  test('classifies roles', () => {
    expect(isStaffRole('Regular Employee')).toBe(true);
    expect(isStaffRole(APPLICANT_ROLE)).toBe(false);
    expect(isPrivilegedRole('Regular Employee')).toBe(false);
    expect(isPrivilegedRole('Payroll Officer')).toBe(true);
    expect(isApplicantRole(APPLICANT_ROLE)).toBe(true);
  });
});
