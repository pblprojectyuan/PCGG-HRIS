const { stripPrivilegedEmployeeFields, requireHub } = require('./access');

describe('requireHub', () => {
  const run = (user, hub) => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    requireHub(hub)({ user }, res, next);
    return { res, next };
  };

  test('lets a role through only to hubs Identity grants it', () => {
    expect(run({ role: 'HR Administrator' }, 'admin').next).toHaveBeenCalled();
    expect(run({ role: 'Regular Employee' }, 'employee').next).toHaveBeenCalled();
    expect(run({ role: 'Applicant' }, 'applicant').next).toHaveBeenCalled();
  });

  test('rejects roles outside the hub with 403 and unauthenticated callers with 401', () => {
    const denied = run({ role: 'Regular Employee' }, 'admin');
    expect(denied.next).not.toHaveBeenCalled();
    expect(denied.res.status).toHaveBeenCalledWith(403);
    expect(run({ role: 'Applicant' }, 'employee').res.status).toHaveBeenCalledWith(403);
    expect(run(undefined, 'admin').res.status).toHaveBeenCalledWith(401);
  });
});

describe('employee self-service field protection', () => {
  test('strips salary grade, step, and biometric ID from non-HR updates', () => {
    expect(stripPrivilegedEmployeeFields({
      grade: 12,
      step: 3,
      salary_grade_id: 123,
      biometric_id: 456,
      email: 'employee@example.test',
    })).toEqual({ email: 'employee@example.test' });
  });
});