const { createEmployeeCreatedEvent } = require('./employee-events');

test('builds the versioned EmployeeCreated contract without employee PII', () => {
  const event = createEmployeeCreatedEvent({
    emp_id: 'EMP-1',
    status: 'Active',
    date_hired: '2026-10-01',
    employee_type: 'Permanent',
    position_title: 'Analyst',
    plantilla_id: 9,
    official_department_id: 2,
    official_division_id: 3,
    deployed_department_id: 2,
    deployed_division_id: 3,
    deployed_sub_unit_id: null,
    email: 'private@example.test',
    first_name: 'Private',
  }, {
    event_id: '0c10b3a4-d233-4abc-8f7c-123456789abc',
    occurred_at: new Date('2026-10-05T12:00:00.000Z'),
  });

  expect(event).toEqual({
    event_id: '0c10b3a4-d233-4abc-8f7c-123456789abc',
    event_type: 'core_hr.employee.created',
    event_version: 1,
    aggregate_type: 'employee',
    aggregate_id: 'EMP-1',
    occurred_at: '2026-10-05T12:00:00.000Z',
    payload: {
      emp_id: 'EMP-1',
      status: 'Active',
      date_hired: '2026-10-01',
      employee_type: 'Permanent',
      position_title: 'Analyst',
      plantilla_id: 9,
      official_department_id: 2,
      official_division_id: 3,
      deployed_department_id: 2,
      deployed_division_id: 3,
      deployed_sub_unit_id: null,
    },
  });
});

test('normalizes missing employment defaults and accepts string timestamps', () => {
  const event = createEmployeeCreatedEvent({ emp_id: 'EMP-2', position_title: 'Officer' }, {
    event_id: '0c10b3a4-d233-4abc-8f7c-123456789abd',
    occurred_at: '2026-10-05T12:00:00.000Z',
  });

  expect(event.payload.status).toBe('Active');
  expect(event.payload.employee_type).toBe('Permanent');
  expect(event.aggregate_id).toBe('EMP-2');
});
