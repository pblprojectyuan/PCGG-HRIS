const { createIdentityService } = require('../identity/identity-service');
const { lockSuperAdminChanges, requireAnotherActiveSuperAdmin } = require('../identity/account-roles');

const OFFBOARDING_CHECKLIST_KEYS = [
  'assets_returned',
  'access_revoked',
  'records_cleared',
  'leave_reviewed',
  'final_payroll_referred',
];

function createEmploymentActionsService(pool, identityService = createIdentityService({})) {
  async function list() {
    const { rows } = await pool.query(`
      SELECT a.*, e.first_name, e.last_name, e.department, e.position,
             pp.item_number AS target_item_number,
             pp.position_title AS target_position_title,
             pp.salary_grade AS target_salary_grade,
             d.name AS target_department
      FROM employment_actions a
      JOIN employees e ON e.emp_id = a.emp_id
      LEFT JOIN plantilla_positions pp ON pp.id = a.target_plantilla_id
      LEFT JOIN departments d ON d.id = pp.plantilla_department_id
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT 500
    `);
    return rows;
  }

  async function create(user, input = {}) {
    const actionType = String(input.action_type || '').toUpperCase();
    const empId = String(input.emp_id || '').trim();
    const effectiveDate = normalizeDate(input.effective_date);
    const reason = String(input.reason || '').trim();
    if (!['OFFBOARDING', 'PROMOTION'].includes(actionType)) {
      throw createError('Select Offboarding or Promotion.', 400);
    }
    if (!empId) throw createError('Employee ID is required.', 400);
    if (!effectiveDate) throw createError('A valid effective date is required.', 400);
    if (!reason) throw createError('A reason is required.', 400);
    if (reason.length > 2000) throw createError('Reason must be 2000 characters or fewer.', 400);

    const targetPlantillaId = actionType === 'PROMOTION' ? Number(input.target_plantilla_id) : null;
    const targetStep = actionType === 'PROMOTION' ? Number(input.target_step) : null;
    if (actionType === 'PROMOTION' &&
        (!Number.isSafeInteger(targetPlantillaId) || targetPlantillaId <= 0 ||
         !Number.isSafeInteger(targetStep) || targetStep < 1 || targetStep > 8)) {
      throw createError('Select a valid promotion position and salary step.', 400);
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (actionType === 'OFFBOARDING') await lockSuperAdminChanges(client);
      const { rows: clockRows } = await client.query(
        "SELECT to_char(CURRENT_DATE, 'YYYY-MM-DD') AS today"
      );
      const today = clockRows[0].today;
      if (effectiveDate < today) {
        throw createError('Effective date cannot be in the past.', 400);
      }

      const { rows: employees } = await client.query(
        `SELECT e.emp_id, e.status, e.position, e.position_id, e.plantilla_id,
                e.salary_grade_id, e.step, e.employee_type, e.department,
                sg.grade
         FROM employees e
         LEFT JOIN salary_grades sg ON sg.id = e.salary_grade_id AND sg.step = e.step
         WHERE e.emp_id = $1
         FOR UPDATE OF e`,
        [empId]
      );
      const employee = employees[0];
      if (!employee) throw createError('Employee not found.', 404);
      if (String(employee.status).toUpperCase() !== 'ACTIVE') {
        throw createError('Only active employees can be scheduled for these actions.', 409);
      }

      const { rows: pending } = await client.query(
        `SELECT id FROM employment_actions
         WHERE emp_id = $1 AND status = 'SCHEDULED'
         FOR UPDATE`,
        [empId]
      );
      if (pending.length) throw createError('This employee already has a scheduled employment action.', 409);

      let applyOn = effectiveDate;
      let target = null;
      if (actionType === 'PROMOTION') {
        applyOn = promotionApplyDate(effectiveDate);
        if (effectiveDate < today) {
          throw createError('Promotion effective date cannot be in the past.', 400);
        }
        const { rows: targetRows } = await client.query(
          `SELECT pp.id, pp.item_number, pp.position_title, pp.salary_grade,
                  pp.plantilla_department_id, pp.plantilla_division_id,
                  pp.occupancy_status, pp.is_active, e.emp_id AS occupant_emp_id
           FROM plantilla_positions pp
           LEFT JOIN employees e ON e.plantilla_id = pp.id
           WHERE pp.id = $1 AND pp.archived_at IS NULL
           FOR UPDATE OF pp`,
          [targetPlantillaId]
        );
        target = targetRows[0];
        if (!target || !target.is_active) throw createError('Active promotion position not found.', 404);
        if ((target.occupancy_status === 'FILLED' && target.occupant_emp_id !== empId) ||
            (target.occupant_emp_id && target.occupant_emp_id !== empId)) {
          throw createError('The selected promotion position is already occupied.', 409);
        }
        const maxStep = Number(target.salary_grade) === 33 ? 2 : 8;
        if (targetStep > maxStep) {
          throw createError(`The selected salary grade allows steps 1 through ${maxStep}.`, 400);
        }
        const salaryGrade = await client.query(
          'SELECT id FROM salary_grades WHERE grade = $1 AND step = $2',
          [target.salary_grade, targetStep]
        );
        if (!salaryGrade.rows.length) {
          throw createError('Salary grade and step are not configured.', 409);
        }
      }

      const oldValue = employeeSnapshot(employee);
      const checklist = actionType === 'OFFBOARDING'
        ? Object.fromEntries(OFFBOARDING_CHECKLIST_KEYS.map(key => [key, false]))
        : {};
      const { rows: inserted } = await client.query(
        `INSERT INTO employment_actions
           (emp_id, action_type, status, effective_date, apply_on, reason,
            target_plantilla_id, target_step, old_value, checklist, created_by)
         VALUES ($1, $2, 'SCHEDULED', $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10)
         RETURNING *`,
        [
          empId,
          actionType,
          effectiveDate,
          applyOn,
          reason,
          targetPlantillaId,
          targetStep,
          JSON.stringify(oldValue),
          JSON.stringify(checklist),
          user.emp_id,
        ]
      );
      let action = inserted[0];

      if (applyOn <= today) {
        const newValue = await applyAction(client, action, identityService);
        const { rows: completed } = await client.query(
          `UPDATE employment_actions
           SET status = 'COMPLETED', new_value = $2::jsonb,
               completed_at = NOW(), updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [action.id, JSON.stringify(newValue)]
        );
        action = completed[0];
      }

      await client.query('COMMIT');
      return action;
    } catch (err) {
      await rollback(client, err, 'Employment action create');
      if (!err.status) {
        err.status = err.code === '23505' ? 409 :
          ['23503', '23514', '22P02'].includes(err.code) ? 400 : 500;
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async function updateChecklist(id, checklist = {}) {
    if (!isPositiveInteger(id)) throw createError('Invalid employment action ID.', 400);
    if (!checklist || typeof checklist !== 'object' || Array.isArray(checklist)) {
      throw createError('Checklist must be an object.', 400);
    }
    const invalidKey = Object.keys(checklist).find(key => !OFFBOARDING_CHECKLIST_KEYS.includes(key));
    if (invalidKey) throw createError(`Unknown checklist item: ${invalidKey}.`, 400);
    if (Object.values(checklist).some(value => typeof value !== 'boolean')) {
      throw createError('Checklist values must be true or false.', 400);
    }

    const { rows } = await pool.query(
      `UPDATE employment_actions
       SET checklist = checklist || $2::jsonb, updated_at = NOW()
       WHERE id = $1 AND action_type = 'OFFBOARDING'
       RETURNING *`,
      [id, JSON.stringify(checklist)]
    );
    return rows[0] || null;
  }

  async function cancel(id, user) {
    if (!isPositiveInteger(id)) throw createError('Invalid employment action ID.', 400);
    const { rows } = await pool.query(
      `UPDATE employment_actions
       SET status = 'CANCELLED', cancelled_at = NOW(), cancelled_by = $2,
           updated_at = NOW()
       WHERE id = $1 AND status = 'SCHEDULED'
       RETURNING *`,
      [id, user.emp_id]
    );
    if (rows[0]) return rows[0];

    const existing = await pool.query('SELECT id FROM employment_actions WHERE id = $1', [id]);
    if (!existing.rows.length) return null;
    throw createError('Only scheduled actions can be cancelled.', 409);
  }

  async function applyDueActions() {
    const client = await pool.connect();
    let completed = 0;
    let failed = 0;
    try {
      await client.query('BEGIN');
      await lockSuperAdminChanges(client);
      const { rows: due } = await client.query(`
        SELECT id FROM employment_actions
        WHERE status = 'SCHEDULED' AND apply_on <= CURRENT_DATE
        ORDER BY apply_on, id
        FOR UPDATE SKIP LOCKED
        LIMIT 50
      `);

      for (const { id } of due) {
        await client.query('SAVEPOINT employment_action_apply');
        try {
          const { rows } = await client.query(
            'SELECT * FROM employment_actions WHERE id = $1 FOR UPDATE',
            [id]
          );
          const action = rows[0];
          const newValue = await applyAction(client, action, identityService);
          await client.query(
            `UPDATE employment_actions
             SET status = 'COMPLETED', new_value = $2::jsonb,
                 completed_at = NOW(), processing_error = NULL, updated_at = NOW()
             WHERE id = $1`,
            [id, JSON.stringify(newValue)]
          );
          await client.query('RELEASE SAVEPOINT employment_action_apply');
          completed++;
        } catch (err) {
          await client.query('ROLLBACK TO SAVEPOINT employment_action_apply');
          await client.query(
            `UPDATE employment_actions
             SET status = 'FAILED', processing_error = $2, updated_at = NOW()
             WHERE id = $1`,
            [id, err.message]
          );
          await client.query('RELEASE SAVEPOINT employment_action_apply');
          console.error(`[EmploymentActions] Action ${id} failed:`, err.message);
          failed++;
        }
      }

      await client.query('COMMIT');
      return { completed, failed };
    } catch (err) {
      await rollback(client, err, 'Employment action worker');
      throw err;
    } finally {
      client.release();
    }
  }

  return { list, create, updateChecklist, cancel, applyDueActions };
}

async function applyAction(client, action, identityService) {
  const { rows: employees } = await client.query(
    `SELECT e.emp_id, e.status, e.position, e.position_id, e.plantilla_id,
            e.salary_grade_id, e.step, e.employee_type, e.department,
            sg.grade
     FROM employees e
     LEFT JOIN salary_grades sg ON sg.id = e.salary_grade_id AND sg.step = e.step
     WHERE e.emp_id = $1
     FOR UPDATE OF e`,
    [action.emp_id]
  );
  const employee = employees[0];
  if (!employee || String(employee.status).toUpperCase() !== 'ACTIVE') {
    throw createError('Employee is missing or no longer active.', 409);
  }
  if (!sameAssignment(employee, action.old_value)) {
    throw createError('Employee position or salary changed after this action was scheduled.', 409);
  }

  let newValue;
  if (action.action_type === 'OFFBOARDING') {
    await requireAnotherActiveSuperAdmin(client, action.emp_id);
    await client.query(
      `UPDATE employees SET status = 'Inactive', updated_at = NOW()
       WHERE emp_id = $1`,
      [action.emp_id]
    );
    await identityService.setAccountActive(client, action.emp_id, false);
    newValue = { status: 'Inactive', effective_date: action.apply_on, reason: action.reason };
    await insertHistory(client, action, 'STATUS_CHANGE', employeeSnapshot(employee), newValue);
  } else {
    const { rows: positions } = await client.query(
      `SELECT pp.id, pp.item_number, pp.position_title, pp.salary_grade,
              pp.plantilla_department_id, pp.plantilla_division_id,
              pp.occupancy_status, pp.is_active, e.emp_id AS occupant_emp_id,
              d.name AS department_name
       FROM plantilla_positions pp
       JOIN departments d ON d.id = pp.plantilla_department_id
       LEFT JOIN employees e ON e.plantilla_id = pp.id
       WHERE pp.id = $1 AND pp.archived_at IS NULL
       FOR UPDATE OF pp`,
      [action.target_plantilla_id]
    );
    const position = positions[0];
    if (!position || !position.is_active) throw createError('Promotion position is no longer active.', 409);
    if ((position.occupancy_status === 'FILLED' && position.occupant_emp_id !== action.emp_id) ||
        (position.occupant_emp_id && position.occupant_emp_id !== action.emp_id)) {
      throw createError('Promotion position is no longer available.', 409);
    }

    const salaryGrade = await client.query(
      'SELECT id, monthly_salary FROM salary_grades WHERE grade = $1 AND step = $2',
      [position.salary_grade, action.target_step]
    );
    if (!salaryGrade.rows.length) throw createError('Promotion salary grade and step are no longer configured.', 409);

    await client.query(
      `UPDATE employees
       SET plantilla_id = $1,
           step = $2,
           official_department_id = $3,
           official_division_id = $4,
           deployed_department_id = COALESCE(deployed_department_id, $3),
           deployed_division_id = CASE
             WHEN deployed_department_id IS NULL THEN $4
             ELSE deployed_division_id
           END,
           updated_at = NOW()
       WHERE emp_id = $5`,
      [
        position.id,
        action.target_step,
        position.plantilla_department_id,
        position.plantilla_division_id,
        action.emp_id,
      ]
    );
    newValue = {
      position: position.position_title,
      position_title: position.position_title,
      position_id: null,
      plantilla_id: position.id,
      item_number: position.item_number,
      department: position.department_name,
      salary_grade: Number(position.salary_grade),
      grade: Number(position.salary_grade),
      salary_grade_id: salaryGrade.rows[0].id,
      step: Number(action.target_step),
      monthly_salary: salaryGrade.rows[0].monthly_salary,
      effective_date: action.apply_on,
      reason: action.reason,
    };
    await insertHistory(client, action, 'POSITION_CHANGE', employeeSnapshot(employee), newValue);
  }

  return newValue;
}

async function insertHistory(client, action, changeType, oldValue, newValue) {
  await client.query(
    `INSERT INTO employment_history
       (emp_id, change_type, old_value, new_value, effective_date, notes, recorded_by)
     VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6, $7)`,
    [
      action.emp_id,
      changeType,
      JSON.stringify(oldValue),
      JSON.stringify(newValue),
      action.apply_on,
      action.reason,
      action.created_by,
    ]
  );
}

function employeeSnapshot(employee) {
  return {
    status: employee.status,
    position: employee.position,
    position_title: employee.position,
    position_id: employee.position_id,
    plantilla_id: employee.plantilla_id,
    salary_grade_id: employee.salary_grade_id,
    grade: employee.grade,
    step: employee.step,
    employee_type: employee.employee_type,
    department: employee.department,
  };
}

function sameAssignment(employee, oldValue = {}) {
  return ['position_id', 'plantilla_id', 'salary_grade_id', 'step'].every(
    key => String(employee[key] ?? '') === String(oldValue[key] ?? '')
  );
}

function normalizeDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return value;
}

function isPositiveInteger(value) {
  return /^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value)) && Number(value) > 0;
}

function promotionApplyDate(effectiveDate) {
  const normalized = normalizeDate(effectiveDate);
  if (!normalized) throw createError('A valid promotion effective date is required.', 400);
  const [year, month, day] = normalized.split('-').map(Number);
  const secondCutoff = month === 2 ? 28 : 30;
  if (day !== 15 && day !== secondCutoff) {
    throw createError('Promotion dates must be the 15th or 30th; February uses the 28th.', 400);
  }
  const startsNextMonth = day === secondCutoff;
  const next = startsNextMonth
    ? new Date(Date.UTC(year, month, 1))
    : new Date(Date.UTC(year, month - 1, 16));
  return next.toISOString().slice(0, 10);
}

async function rollback(client, err, label) {
  try {
    await client.query('ROLLBACK');
  } catch (rollbackError) {
    console.error(`${label} rollback error:`, rollbackError.message);
  }
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = {
  createEmploymentActionsService,
  promotionApplyDate,
  OFFBOARDING_CHECKLIST_KEYS,
};
