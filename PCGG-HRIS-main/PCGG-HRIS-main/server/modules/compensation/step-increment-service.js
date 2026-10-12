function createStepIncrementService(pool) {
  async function increment(empId, performedBy) {
    return incrementOne(empId, performedBy, { batch: false });
  }

  async function incrementBatch(empIds, performedBy) {
    if (!Array.isArray(empIds) || empIds.length === 0) {
      throw createError('empIds must be a non-empty array of employee IDs.', 400);
    }

    let processed = 0;
    let skipped = 0;
    const errors = [];

    for (const empId of empIds) {
      try {
        const result = await incrementOne(empId, performedBy, { batch: true });
        if (result.maxedOut) {
          skipped++;
        } else {
          processed++;
        }
      } catch (err) {
        errors.push({ empId, error: err.message });
      }
    }

    return { processed, skipped, errors };
  }

  async function incrementOne(empId, performedBy, { batch }) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const empResult = await client.query(
        `SELECT e.emp_id, e.first_name, e.last_name, e.step, e.salary_grade_id, e.position_id,
                sg.grade
         FROM employees e
         LEFT JOIN salary_grades sg ON sg.id = e.salary_grade_id AND sg.step = e.step
         WHERE e.emp_id = $1
         FOR UPDATE OF e`,
        [empId]
      );

      if (empResult.rows.length === 0) {
        throw createError('Employee not found.', 404);
      }

      const employee = empResult.rows[0];
      if (!employee.position_id || !employee.salary_grade_id) {
        throw createError('Employee does not have a position or salary grade assigned.', 400);
      }

      const maxStep = employee.grade === 33 ? 2 : 8;
      const currentStep = employee.step || 1;
      if (currentStep >= maxStep) {
        if (batch) {
          await client.query('ROLLBACK');
          return { maxedOut: true };
        }
        throw createError(`Employee is already at maximum step (Step ${currentStep}) for SG ${employee.grade}.`, 400);
      }

      const newStep = currentStep + 1;
      const salaryGradeResult = await client.query(
        'SELECT id FROM salary_grades WHERE grade = $1 AND step = $2',
        [employee.grade, newStep]
      );
      if (salaryGradeResult.rows.length === 0) {
        throw createError(`Salary grade record not found for SG ${employee.grade} Step ${newStep}.`, 500, true);
      }

      const newSalaryGradeId = salaryGradeResult.rows[0].id;
      await client.query(
        'UPDATE employees SET step = $2, salary_grade_id = $3, updated_at = NOW() WHERE emp_id = $1',
        [empId, newStep, newSalaryGradeId]
      );

      await client.query('SAVEPOINT step_increment_audit');
      try {
        await client.query(
          `INSERT INTO audit_trail (emp_id, action, details, performed_by, created_at)
           VALUES ($1, 'STEP_INCREMENT', $2, $3, NOW())`,
          [
            empId,
            `Step incremented from ${currentStep} to ${newStep}${batch ? ' (batch)' : ''}`,
            performedBy,
          ]
        );
      } catch (auditErr) {
        await client.query('ROLLBACK TO SAVEPOINT step_increment_audit');
        if (batch) {
          console.log(`Audit trail: Batch step increment for ${empId} from ${currentStep} to ${newStep}`);
        } else {
          console.log(`Audit trail: Step increment for employee ${empId} from step ${currentStep} to ${newStep} by ${performedBy}`);
        }
      }

      let response;
      if (!batch) {
        const updated = await client.query(
          `SELECT e.*, u.role, lb.vacation_leave, lb.sick_leave,
                  p.title as position_title,
                  sg_base.grade as base_grade,
                  sg_current.grade, sg_current.monthly_salary
           FROM employees e
           LEFT JOIN users u ON e.emp_id = u.emp_id
           LEFT JOIN leave_balances lb ON e.emp_id = lb.emp_id
           LEFT JOIN positions p ON e.position_id = p.id
           LEFT JOIN salary_grades sg_base ON sg_base.id = e.salary_grade_id
           LEFT JOIN salary_grades sg_current ON sg_current.grade = sg_base.grade AND sg_current.step = e.step
           WHERE e.emp_id = $1`,
          [empId]
        );
        const row = updated.rows[0];
        response = {
          message: `Step incremented to Step ${row.step} for ${row.first_name} ${row.last_name}.`,
          employee: {
            emp_id: row.emp_id,
            first_name: row.first_name,
            last_name: row.last_name,
            position_id: row.position_id,
            step: row.step,
            salary_grade_id: row.salary_grade_id,
            position_title: row.position_title,
            grade: row.grade,
            monthly_salary: row.monthly_salary ? parseFloat(row.monthly_salary) : null,
          },
        };
      }

      await client.query('COMMIT');
      return response || { maxedOut: false };
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Step increment rollback error:', rollbackError.message);
      }
      throw err;
    } finally {
      client.release();
    }
  }

  return { increment, incrementBatch };
}

function createError(message, status = 400, expose = false) {
  const error = new Error(message);
  error.status = status;
  error.expose = expose;
  return error;
}

module.exports = { createStepIncrementService };
