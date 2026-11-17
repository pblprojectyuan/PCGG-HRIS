const { stripPrivilegedEmployeeFields } = require('./access');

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