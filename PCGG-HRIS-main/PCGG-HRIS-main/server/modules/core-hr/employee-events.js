const { randomUUID } = require('crypto');

function createEmployeeCreatedEvent(employee, options = {}) {
  const { event_id = randomUUID(), occurred_at = new Date() } = options;
  return {
    event_id,
    event_type: 'core_hr.employee.created',
    event_version: 1,
    aggregate_type: 'employee',
    aggregate_id: String(employee.emp_id),
    occurred_at: occurred_at instanceof Date ? occurred_at.toISOString() : new Date(occurred_at).toISOString(),
    payload: {
      emp_id: employee.emp_id,
      status: employee.status || 'Active',
      date_hired: employee.date_hired || null,
      employee_type: employee.employee_type || 'Permanent',
      position_title: employee.position_title,
      plantilla_id: employee.plantilla_id || null,
      official_department_id: employee.official_department_id || null,
      official_division_id: employee.official_division_id || null,
      deployed_department_id: employee.deployed_department_id || null,
      deployed_division_id: employee.deployed_division_id || null,
      deployed_sub_unit_id: employee.deployed_sub_unit_id || null,
    },
  };
}

module.exports = { createEmployeeCreatedEvent };
