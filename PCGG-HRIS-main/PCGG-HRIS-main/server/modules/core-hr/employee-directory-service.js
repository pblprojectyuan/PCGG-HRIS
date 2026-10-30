const { canListEmployees } = require('../../middleware/access');
const { boundedRows } = require('../../utils/resource-limits');

// The list returns only the PDS keys list consumers read (HR dashboard
// demographics, name display). The full CS Form 212 PDS averages ~10 KB per
// employee; shipping it for every row made GET /api/employees ~4 MB at 400
// employees and dominated event-loop JSON time. Full PDS: GET /employees/:id.
const PDS_SUMMARY_KEYS = ['sex', 'date_of_birth', 'civil_status', 'middle_name', 'name_extension'];
const PDS_SUMMARY_SQL = `CASE WHEN e.pds IS NULL THEN NULL ELSE jsonb_strip_nulls(jsonb_build_object(${
  PDS_SUMMARY_KEYS.map(k => `'${k}', e.pds->'${k}'`).join(', ')
})) END AS pds`;

function createEmployeeDirectoryService(pool) {
  async function list(user, filters = {}) {
    let query = `SELECT e.emp_id, e.biometric_id, e.first_name, e.last_name, e.email, e.department,
              e.position, e.status, e.date_hired, e.salary, e.position_id, e.plantilla_id, e.step,
              e.salary_grade_id, e.employee_type, e.official_department_id, e.official_division_id,
              e.deployed_department_id, e.deployed_division_id, ${PDS_SUMMARY_SQL},
              u.role, lb.vacation_leave, lb.sick_leave,
              COALESCE((SELECT pp.position_title FROM plantilla_positions pp WHERE pp.id = e.plantilla_id AND pp.archived_at IS NULL), p.title, e.position) AS position_title, p.salary_grade_id as pos_salary_grade_id,
              sg_base.grade as base_grade,
              sg_current.grade, sg_current.monthly_salary,
              pp.item_number AS plantilla_item_number, pp.appointment_status AS plantilla_appointment_status,
              odp.name AS official_department_name, odv.name AS official_division_name,
              ddp.name AS deployed_department_name, ddv.name AS deployed_division_name
       FROM employees e
       LEFT JOIN plantilla_positions pp ON pp.id = e.plantilla_id AND pp.archived_at IS NULL
       LEFT JOIN departments odp ON odp.id = e.official_department_id AND odp.archived_at IS NULL
       LEFT JOIN divisions odv ON odv.id = e.official_division_id AND odv.archived_at IS NULL
       LEFT JOIN departments ddp ON ddp.id = e.deployed_department_id AND ddp.archived_at IS NULL
       LEFT JOIN divisions ddv ON ddv.id = e.deployed_division_id AND ddv.archived_at IS NULL
       LEFT JOIN users u ON e.emp_id = u.emp_id
       LEFT JOIN leave_balances lb ON e.emp_id = lb.emp_id
       LEFT JOIN positions p ON e.position_id = p.id
       LEFT JOIN salary_grades sg_base ON sg_base.id = e.salary_grade_id
       LEFT JOIN salary_grades sg_current ON sg_current.grade = sg_base.grade AND sg_current.step = e.step
       WHERE 1=1`;

    const params = [];

    // SECURITY: Department Supervisors can only see their own department
    if (user.role === 'Department Supervisor') {
      params.push(user.department);
      query += ` AND e.department = $${params.length}`;
    } else if (!canListEmployees(user)) {
      params.push(user.emp_id);
      query += ` AND e.emp_id = $${params.length}`;
    }

    if (filters.emp_id && canListEmployees(user)) {
      params.push(filters.emp_id);
      query += ` AND e.emp_id = $${params.length}`;
    }

    query += ' ORDER BY e.emp_id DESC LIMIT 1001';
    const result = await pool.query(query, params);

    return boundedRows(result.rows, 1000, 'Employee list').map(row => ({
      emp_id: row.emp_id,
      biometric_id: row.biometric_id,
      first_name: row.first_name,
      last_name: row.last_name,
      email: row.email,
      role: row.role,
      department: row.department,
      position: row.position,
      status: row.status,
      date_hired: row.date_hired,
      // Legacy salary field - only include if employee has no salary grade
      salary: ((row.position_id || row.plantilla_id) && row.salary_grade_id) ? null : parseFloat(row.salary || 0),
      leave_balances: {
        vacation_leave: parseFloat(row.vacation_leave || 0),
        sick_leave: parseFloat(row.sick_leave || 0)
      },
      pds: row.pds || null,
      // New salary grade fields
      position_id: row.position_id || null,
      step: row.step || null,
      salary_grade_id: row.salary_grade_id || null,
      position_title: row.position_title || null,
      grade: row.grade || null,
      monthly_salary: row.monthly_salary ? parseFloat(row.monthly_salary) : null,
      employee_type: row.employee_type || 'Permanent',
      plantilla_id: row.plantilla_id || null,
      plantilla_item_number: row.plantilla_item_number || null,
      plantilla_appointment_status: row.plantilla_appointment_status || null,
      official_department_id: row.official_department_id || null,
      official_department_name: row.official_department_name || null,
      official_division_id: row.official_division_id || null,
      official_division_name: row.official_division_name || null,
      deployed_department_id: row.deployed_department_id || null,
      deployed_department_name: row.deployed_department_name || null,
      deployed_division_id: row.deployed_division_id || null,
      deployed_division_name: row.deployed_division_name || null
    }));
  }

  return { list };
}

module.exports = { createEmployeeDirectoryService, PDS_SUMMARY_KEYS };
