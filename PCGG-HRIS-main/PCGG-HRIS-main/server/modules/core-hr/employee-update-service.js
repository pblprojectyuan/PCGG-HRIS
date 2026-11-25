const { validPCN } = require('../../utils/pdsValidation');
const { resolvePlantillaTitle } = require('./position-service');
const { ACCOUNT_ROLES, validateAccountRole, lockSuperAdminChanges, requireAnotherActiveSuperAdmin } = require('../identity/account-roles');

function createEmployeeUpdateService({ pool, resolveDeployment, identityService, leaveBalanceService, issueEmailVerification }) {
  async function update(empId, input, performedBy, canManageEmployee, pdsChanges = []) {
    const {
      biometric_id,
      first_name,
      last_name,
      email,
      department,
      position,
      status,
      date_hired,
      salary,
      role,
      leave_balances,
      pds,
      position_id,
      grade,
      step,
      plantilla_id,
      deployed_department_id,
      deployed_division_id,
      deployed_sub_unit_id,
    } = input;

    let client;
    let oldEmployeeData = null;
    let derivedEmployeeType = null;
    let salary_grade_id;
    let legacyPositionTitle;

    try {
      client = await pool.connect();
      await client.query('BEGIN');
      if (canManageEmployee && (role !== undefined || status === 'Inactive')) {
        await lockSuperAdminChanges(client);
        if ((role !== undefined && role !== 'Super Administrator') || status === 'Inactive') {
          await requireAnotherActiveSuperAdmin(client, empId);
        }
      }
      if (role !== undefined && canManageEmployee && !ACCOUNT_ROLES.includes(role)) {
        const currentRole = await client.query('SELECT role FROM users WHERE emp_id = $1', [empId]);
        if (currentRole.rows[0]?.role !== role) validateAccountRole(role);
      }

      const currentEmp = await client.query(
        'SELECT position_id, step, salary_grade_id, status, employee_type, department, plantilla_id, email, first_name FROM employees WHERE emp_id = $1 FOR UPDATE',
        [empId]
      );
      if (!currentEmp.rows.length) {
        await client.query('ROLLBACK');
        return null;
      }
      oldEmployeeData = currentEmp.rows[0];
      if (pds && !validPCN(pds.philsys_no)) {
        const existingPds = await client.query("SELECT pds->>'philsys_no' AS philsys_no FROM employees WHERE emp_id = $1", [empId]);
        if (pds.philsys_no !== existingPds.rows[0]?.philsys_no) {
          throw createError('PhilSys Card Number must contain 16 digits.');
        }
      }
      const emailChanged = email !== undefined && email !== oldEmployeeData.email;
      if (emailChanged && !canManageEmployee) throw createError('Only HR may change the account email address.', 403);

      // If position_id is being updated, validate it and get salary_grade_id
      if (position_id !== undefined) {
        if (position_id === null) {
          // Clearing position assignment
          salary_grade_id = null;
        } else {
          // Validate position_id exists
          const positionCheck = await client.query(
            `SELECT p.id, p.title, p.salary_grade_id, et.name AS employment_type
             FROM positions p
             LEFT JOIN employment_types et ON p.employment_type_id = et.id
             WHERE p.id = $1`,
            [position_id]
          );

          if (positionCheck.rows.length === 0) throw createError('Invalid position_id: Position does not exist.');

          const positionData = positionCheck.rows[0];
          legacyPositionTitle = positionData.title;

          // Employment type is a property of the plantilla position, so the
          // employee always inherits it rather than it being set by the client.
          derivedEmployeeType = positionData.employment_type || null;
          const baseSalaryGradeId = positionData.salary_grade_id;

          if (grade === undefined) {
            const gradeResult = await client.query(
              'SELECT grade FROM salary_grades WHERE id = $1',
              [baseSalaryGradeId]
            );

            if (gradeResult.rows.length === 0) throw createError('Salary grade not found for position.');

            const positionGrade = gradeResult.rows[0].grade;
            const stepToUse = step !== undefined ? step : (oldEmployeeData?.step || 1);
            const stepSalaryGradeResult = await client.query(
              'SELECT id FROM salary_grades WHERE grade = $1 AND step = $2',
              [positionGrade, stepToUse]
            );

            if (stepSalaryGradeResult.rows.length === 0) {
              throw createError(`Salary grade not found for SG ${positionGrade} Step ${stepToUse}.`);
            }

            salary_grade_id = stepSalaryGradeResult.rows[0].id;

            if (stepToUse) {
              if (positionGrade === 33 && stepToUse > 2) {
                throw createError(`Invalid step for Salary Grade 33: Step must be 1 or 2 (provided: ${stepToUse}).`);
              }

              if (stepToUse < 1 || stepToUse > 8) {
                throw createError(`Invalid step: Step must be between 1 and 8 (provided: ${stepToUse}).`);
              }
            }
          }
        }
      } else if (step !== undefined && oldEmployeeData && grade === undefined) {
        // Step is being updated but position is not changing
        // Need to update salary_grade_id to match the new step
        if (oldEmployeeData.salary_grade_id) {
          // Get the current grade
          const gradeResult = await client.query(
            'SELECT grade FROM salary_grades WHERE id = $1',
            [oldEmployeeData.salary_grade_id]
          );

          if (gradeResult.rows.length > 0) {
            const grade = gradeResult.rows[0].grade;

            // Validate step
            if (grade === 33 && step > 2) {
              throw createError(`Invalid step for Salary Grade 33: Step must be 1 or 2 (provided: ${step}).`);
            }

            if (step < 1 || step > 8) {
              throw createError(`Invalid step: Step must be between 1 and 8 (provided: ${step}).`);
            }

            // Get the new salary_grade_id for the new step
            const newSalaryGradeResult = await client.query(
              'SELECT id FROM salary_grades WHERE grade = $1 AND step = $2',
              [grade, step]
            );

            if (newSalaryGradeResult.rows.length === 0) {
              throw createError(`Salary grade not found for SG ${grade} Step ${step}.`);
            }

            salary_grade_id = newSalaryGradeResult.rows[0].id;
          }
        }
      }

      // ── Plantilla item assignment ────────────────────────────────
      // The employee form's Position field selects a plantilla_positions
      // row. Seating an employee copies the item's official dept/division
      // onto official_*, syncs the legacy `position` text + salary grade,
      // clears the old-system position_id, and flips occupancy. Vacating
      // (plantilla_id = null) reverses the occupancy flag.
      let plantillaWrite;            // {plantilla_id, official_department_id, official_division_id}
      let plantillaTitle;            // -> writes to legacy `position` column
      if (plantilla_id !== undefined) {
        const newItemId = plantilla_id === null || plantilla_id === '' ? null : parseInt(plantilla_id, 10);
        const currentItemId = oldEmployeeData?.plantilla_id ?? null;

        if (newItemId === currentItemId) {
          // no-op — item already held by this employee
        } else if (newItemId === null) {
          if (currentItemId) {
            await client.query(
              `UPDATE plantilla_positions SET occupancy_status='VACANT', updated_at=NOW() WHERE id=$1`,
              [currentItemId]);
          }
          plantillaWrite = { plantilla_id: null, official_department_id: null, official_division_id: null };
        } else {
          const { rows: items } = await client.query(
            'SELECT * FROM plantilla_positions WHERE id = $1 AND archived_at IS NULL', [newItemId]);
          const item = items[0];
          if (!item || !item.is_active) throw createError('Plantilla item does not exist.');
          if (item.occupancy_status === 'FILLED') {
            throw createError(`Plantilla item ${item.item_number} is already filled.`, 409);
          }
          // Vacate the employee's previous seat if they held a different item
          if (currentItemId) {
            await client.query(
              `UPDATE plantilla_positions SET occupancy_status='VACANT', updated_at=NOW() WHERE id=$1`,
              [currentItemId]);
          }
          await client.query(
            `UPDATE plantilla_positions SET occupancy_status='FILLED', updated_at=NOW() WHERE id=$1`,
            [item.id]);
          plantillaWrite = {
            plantilla_id: item.id,
            official_department_id: item.plantilla_department_id,
            official_division_id: item.plantilla_division_id,
          };
          plantillaTitle = item.position_title;
          // Derive salary_grade_id from the item's SG + current/new step
          const stepToUse = step !== undefined ? step : (oldEmployeeData?.step || 1);
          const sgRes = await client.query(
            'SELECT id FROM salary_grades WHERE grade = $1 AND step = $2',
            [item.salary_grade, stepToUse]);
          salary_grade_id = sgRes.rows[0]?.id || null;
        }
      }

      const resultingPlantillaId = plantillaWrite !== undefined
        ? plantillaWrite.plantilla_id
        : oldEmployeeData?.plantilla_id;
      if (grade !== undefined && !resultingPlantillaId) {
        if (grade === null || grade === '') {
          salary_grade_id = null;
        } else {
          const gradeNumber = Number(grade);
          const stepNumber = Number(step ?? oldEmployeeData?.step ?? 1);
          if (!Number.isInteger(gradeNumber) || gradeNumber < 1 || gradeNumber > 33) {
            throw createError('Salary grade must be an integer between 1 and 33.');
          }
          if (!Number.isInteger(stepNumber) || stepNumber < 1 || stepNumber > (gradeNumber === 33 ? 2 : 8)) {
            throw createError(`Invalid step for SG ${gradeNumber}.`);
          }
          const selectedGrade = await client.query(
            'SELECT id FROM salary_grades WHERE grade = $1 AND step = $2',
            [gradeNumber, stepNumber]
          );
          if (!selectedGrade.rows.length) {
            throw createError(`Salary grade not found for SG ${gradeNumber} Step ${stepNumber}.`);
          }
          salary_grade_id = selectedGrade.rows[0].id;
        }
      }

      // ── Actual deployment (department / division / sub unit) ─────
      // Explicitly sent -> validate hierarchy and write all three columns.
      // If a plantilla item was just seated and no deployment was provided,
      // default the deployment to the item's official office.
      let deploymentWrite;
      if (deployed_department_id !== undefined || deployed_division_id !== undefined || deployed_sub_unit_id !== undefined) {
        deploymentWrite = await resolveDeployment({
          deployed_department_id, deployed_division_id, deployed_sub_unit_id }, client);
      } else if (plantillaWrite && plantillaWrite.plantilla_id) {
        deploymentWrite = {
          department_id: plantillaWrite.official_department_id,
          division_id: plantillaWrite.official_division_id,
          sub_unit_id: null,
        };
      }

      // Keep the legacy `department` varchar in sync with the deployed
      // department name (it still drives supervisor scoping & displays).
      let departmentFromDeployment;
      if (deploymentWrite?.department_id && department === undefined) {
        const { rows: drow } = await client.query('SELECT name FROM departments WHERE id = $1 AND archived_at IS NULL', [deploymentWrite.department_id]);
        departmentFromDeployment = drow[0]?.name;
      }

      // Build dynamic update query
      const updates = [];
      const values = [empId];
      let paramCount = 2;

      if (biometric_id !== undefined) {
        updates.push(`biometric_id = $${paramCount}`);
        values.push(biometric_id);
        paramCount++;
      }
      if (first_name !== undefined) {
        updates.push(`first_name = $${paramCount}`);
        values.push(first_name);
        paramCount++;
      }
      if (last_name !== undefined) {
        updates.push(`last_name = $${paramCount}`);
        values.push(last_name);
        paramCount++;
      }
      if (email !== undefined) {
        updates.push(`email = $${paramCount}`);
        values.push(email);
        paramCount++;
      }
      if (department !== undefined || departmentFromDeployment !== undefined) {
        updates.push(`department = $${paramCount}`);
        values.push(department !== undefined ? department : departmentFromDeployment);
        paramCount++;
      }
      // A seated plantilla item owns the position title — the form locks
      // the field to the item's official title, so enforce it server-side
      // too regardless of what the client sends.
      let positionToWrite =
        position !== undefined && position !== '' ? position : plantillaTitle ?? legacyPositionTitle;
      const seatId = plantillaWrite !== undefined
        ? plantillaWrite.plantilla_id
        : (oldEmployeeData?.plantilla_id ?? null);
      if (seatId) {
        positionToWrite = plantillaTitle
          ?? (await client.query(
               'SELECT position_title FROM plantilla_positions WHERE id = $1 AND archived_at IS NULL',
               [seatId])).rows[0]?.position_title
          ?? positionToWrite;
      }
      if (positionToWrite !== undefined) {
        if (!seatId) {
          positionToWrite = await resolvePlantillaTitle(client, positionToWrite);
          if (plantillaWrite === undefined) updates.push('position_id = NULL');
        }
        updates.push(`position = $${paramCount}`);
        values.push(positionToWrite);
        paramCount++;
      }
      if (plantillaWrite !== undefined) {
        updates.push(`plantilla_id = $${paramCount}`);
        values.push(plantillaWrite.plantilla_id);
        paramCount++;
        updates.push(`official_department_id = $${paramCount}`);
        values.push(plantillaWrite.official_department_id);
        paramCount++;
        updates.push(`official_division_id = $${paramCount}`);
        values.push(plantillaWrite.official_division_id);
        paramCount++;
        // A plantilla seat supersedes the legacy positions-table link
        updates.push('position_id = NULL');
      }
      if (deploymentWrite !== undefined) {
        updates.push(`deployed_department_id = $${paramCount}`);
        values.push(deploymentWrite.department_id);
        paramCount++;
        updates.push(`deployed_division_id = $${paramCount}`);
        values.push(deploymentWrite.division_id);
        paramCount++;
        updates.push(`deployed_sub_unit_id = $${paramCount}`);
        values.push(deploymentWrite.sub_unit_id);
        paramCount++;
      }
      if (status !== undefined) {
        updates.push(`status = $${paramCount}`);
        values.push(status);
        paramCount++;
      }
      if (date_hired !== undefined) {
        updates.push(`date_hired = $${paramCount}`);
        values.push(date_hired);
        paramCount++;
      }
      if (salary !== undefined) {
        updates.push(`salary = $${paramCount}`);
        values.push(salary);
        paramCount++;
      }
      if (pds !== undefined) {
        const linkedEligibility = await client.query(
          `SELECT pds_eligibility_id
           FROM employee_licenses
           WHERE emp_id = $1 AND pds_eligibility_id IS NOT NULL`,
          [empId]
        );
        const incomingEligibilityIds = new Set(
          Array.isArray(pds?.eligibility)
            ? pds.eligibility.map(row => row.eligibility_id).filter(Boolean)
            : []
        );
        const removedLinked = linkedEligibility.rows.some(
          row => !incomingEligibilityIds.has(row.pds_eligibility_id)
        );
        if (removedLinked) {
          throw createError(
            'A PDS eligibility entry linked to License Renewals cannot be removed. Unlink its renewal record first.',
            409
          );
        }
        updates.push(`pds = $${paramCount}`);
        values.push(pds ? JSON.stringify(pds) : null);
        paramCount++;
      }
      if (position_id !== undefined && plantillaWrite === undefined && (seatId || positionToWrite === undefined)) {
        updates.push(`position_id = $${paramCount}`);
        values.push(position_id);
        paramCount++;
      }
      if (step !== undefined) {
        updates.push(`step = $${paramCount}`);
        values.push(step);
        paramCount++;
      }
      if (salary_grade_id !== undefined) {
        updates.push(`salary_grade_id = $${paramCount}`);
        values.push(salary_grade_id);
        paramCount++;
      }

      // Employment type is never taken from the request body — it is derived
      // from the employment type of the plantilla position being assigned.
      if (derivedEmployeeType !== null) {
        updates.push(`employee_type = $${paramCount}`);
        values.push(derivedEmployeeType);
        paramCount++;
      }

      // Always update updated_at
      updates.push('updated_at = NOW()');

      // Update employee if there are changes
      if (updates.length > 1) { // More than just updated_at
        const updateQuery = `UPDATE employees SET ${updates.join(', ')} WHERE emp_id = $1`;
        await client.query(updateQuery, values);
      }

      if (emailChanged) await identityService.invalidateEmailSecurity(client, empId, performedBy);

      if (role !== undefined && canManageEmployee) {
        await identityService.updateEmployeeRole(client, empId, role);
      }

      if (leave_balances && canManageEmployee) {
        await leaveBalanceService.updateEmployeeBalances(client, empId, leave_balances);
      }

      await client.query('COMMIT');

      // Log position/step changes to audit trail
      if (oldEmployeeData && (position_id !== undefined || step !== undefined || salary_grade_id !== undefined)) {
        const positionChanged = position_id !== undefined && position_id !== oldEmployeeData.position_id;
        const stepChanged = step !== undefined && step !== oldEmployeeData.step;
        const gradeChanged = salary_grade_id !== undefined && String(salary_grade_id) !== String(oldEmployeeData.salary_grade_id);

        if (positionChanged || stepChanged || gradeChanged) {
          try {
            await client.query(
              `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
              [
                empId,
                'UPDATE_EMPLOYEE_POSITION',
                'employee',
                empId,
                JSON.stringify({
                  position_id: oldEmployeeData.position_id,
                  step: oldEmployeeData.step,
                  salary_grade_id: oldEmployeeData.salary_grade_id
                }),
                JSON.stringify({
                  position_id: position_id !== undefined ? position_id : oldEmployeeData.position_id,
                  step: step !== undefined ? step : oldEmployeeData.step,
                  salary_grade_id: salary_grade_id !== null ? salary_grade_id : oldEmployeeData.salary_grade_id
                }),
                performedBy
              ]
            );
          } catch (auditErr) {
            console.error('Audit trail error (employee position update):', auditErr);
          }
        }
      }

      // ── Employment History Logging ──────────────────────────────────────────
      // Auto-log significant changes to the employment_history table
      // so HR can view a complete Service Record for each employee.
      try {
        const currentEmpFull = await client.query(
          'SELECT position_id, step, salary_grade_id, status, employee_type, department FROM employees WHERE emp_id = $1',
          [empId]
        );
        if (currentEmpFull.rows.length > 0) {
          const cur = currentEmpFull.rows[0];

          // Fetch position title for readable history entries
          let positionTitle = null;
          if (cur.position_id) {
            const posRes = await client.query('SELECT title FROM positions WHERE id = $1', [cur.position_id]);
            if (posRes.rows.length > 0) positionTitle = posRes.rows[0].title;
          }

          // Fetch salary grade info
          let gradeInfo = null;
          if (cur.salary_grade_id) {
            const sgRes = await client.query('SELECT grade, step, monthly_salary FROM salary_grades WHERE id = $1', [cur.salary_grade_id]);
            if (sgRes.rows.length > 0) gradeInfo = sgRes.rows[0];
          }

          const historyEntries = [];

          // Position, salary grade, or step changed
          if (oldEmployeeData && (position_id !== undefined || step !== undefined || salary_grade_id !== undefined)) {
            const posChanged = position_id !== undefined && position_id !== oldEmployeeData.position_id;
            const stepChanged = step !== undefined && parseInt(step) !== parseInt(oldEmployeeData.step);
            const gradeChanged = salary_grade_id !== undefined && String(salary_grade_id) !== String(oldEmployeeData.salary_grade_id);
            if (posChanged || stepChanged || gradeChanged) {
              historyEntries.push({
                change_type: posChanged ? 'POSITION_CHANGE' : gradeChanged ? 'SALARY_CHANGE' : 'STEP_INCREMENT',
                old_value: {
                  position_id: oldEmployeeData.position_id,
                  step: oldEmployeeData.step,
                  salary_grade_id: oldEmployeeData.salary_grade_id
                },
                new_value: {
                  position_id: cur.position_id,
                  position_title: positionTitle,
                  step: cur.step,
                  salary_grade_id: cur.salary_grade_id,
                  grade: gradeInfo?.grade,
                  monthly_salary: gradeInfo?.monthly_salary
                }
              });
            }
          }

          // Status changed
          if (status !== undefined) {
            const prevStatus = oldEmployeeData?.status;
            if (prevStatus && prevStatus !== cur.status) {
              historyEntries.push({
                change_type: 'STATUS_CHANGE',
                old_value: { status: prevStatus },
                new_value: { status: cur.status }
              });
            }
          }

          // Employment type changed (inherited from the new position)
          if (derivedEmployeeType !== null) {
            const prevType = oldEmployeeData?.employee_type;
            if (prevType && prevType !== cur.employee_type) {
              historyEntries.push({
                change_type: 'EMPLOYMENT_TYPE_CHANGE',
                old_value: { employee_type: prevType },
                new_value: { employee_type: cur.employee_type }
              });
            }
          }

          // Department changed
          if (department !== undefined) {
            const prevDept = oldEmployeeData?.department;
            if (prevDept && prevDept !== cur.department) {
              historyEntries.push({
                change_type: 'DEPARTMENT_CHANGE',
                old_value: { department: prevDept },
                new_value: { department: cur.department }
              });
            }
          }

          for (const entry of historyEntries) {
            await client.query(
              `INSERT INTO employment_history
                 (emp_id, change_type, old_value, new_value, effective_date, recorded_by)
               VALUES ($1, $2, $3, $4, CURRENT_DATE, $5)`,
              [
                empId,
                entry.change_type,
                entry.old_value ? JSON.stringify(entry.old_value) : null,
                JSON.stringify(entry.new_value),
                performedBy
              ]
            );
          }
        }
      } catch (histErr) {
        // Non-fatal — don't fail the update if history logging fails
        console.error('Employment history logging error:', histErr.message);
      }
      // ── End Employment History Logging ──────────────────────────────────────

      let verificationWarning;
      if (emailChanged) {
        client.release();
        client = null;
        try {
          await issueEmailVerification(empId, email, first_name || oldEmployeeData.first_name);
        } catch (mailErr) {
          console.error('Employee verification email error:', mailErr.message);
          verificationWarning = 'The email address was changed, but the verification email could not be sent. Sign in to request another email.';
        }
      }

      return {
        message: 'Employee updated successfully.',
        ...(emailChanged ? { email_verification_required: true } : {}),
        ...(verificationWarning ? { verification_warning: verificationWarning } : {}),
        ...(pdsChanges?.length ? { pds_warnings: pdsChanges } : {}),
      };
    } catch (err) {
      if (client) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          console.error('Employee update rollback error:', rollbackError.message);
        }
      }
      if (!err.status) {
        err.status = err.code === '23505' ? 409 : ['23503', '23514', '22P02'].includes(err.code) ? 400 : 500;
        err.log = true;
      }
      throw err;
    } finally {
      client?.release();
    }
  }

  return { update };
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createEmployeeUpdateService };
