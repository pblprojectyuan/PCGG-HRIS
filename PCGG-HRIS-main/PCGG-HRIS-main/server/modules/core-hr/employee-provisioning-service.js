const { validateCreationSource } = require('../compliance-records/pds-compliance-service');
const { resolvePlantillaTitle } = require('./position-service');
const { validateAccountRole } = require('../identity/account-roles');

function createEmployeeProvisioningService({ pool, resolveDeployment, identityService, leaveBalanceService, documentFolderService, complianceService, outboxService, createEmployeeCreatedEvent, issueEmailVerification }) {
  async function create(input, pdsChanges = [], performedBy = input.emp_id) {
    const source = validateCreationSource(input.creation_source);
    const {
      emp_id,
      biometric_id,
      first_name,
      last_name,
      email,
      department,
      position,
      status,
      date_hired,
      salary,
      password,
      role = 'Regular Employee',
      leave_balances,
      pds,
      position_id,
      grade,
      step,
      plantilla_id,
      pds_record_id,
      deployed_department_id,
      deployed_division_id,
      deployed_sub_unit_id,
      employee_type,
    } = input;

    validateAccountRole(role);
    if (pds_record_id != null && !/^[1-9]\d*$/.test(String(pds_record_id))) {
      throw createError('pds_record_id must be a positive integer.');
    }
    if (biometric_id !== undefined && biometric_id !== null
      && (!Number.isInteger(Number(biometric_id)) || Number(biometric_id) < 0)) {
      throw createError('Biometric ID must be a non-negative integer.');
    }
      if (pds_record_id != null && source !== 'pds_xlsx_import') {
        throw createError('Imported PDS records can only be linked during PDS XLSX employee creation.');
      }

    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');

      // Check for duplicate email
      const emailCheck = await client.query(
        'SELECT emp_id FROM employees WHERE LOWER(email) = LOWER($1)',
        [email]
      );
      if (emailCheck.rows.length > 0) {
        throw createError('Email already exists. Please use a different email address.', 400);
      }

      // ── Deployment: Department -> Division -> optional Sub Unit ──
      let deployment = { department_id: null, division_id: null, sub_unit_id: null };
      if (deployed_department_id || deployed_division_id || deployed_sub_unit_id) {
        deployment = await resolveDeployment({ deployed_department_id, deployed_division_id, deployed_sub_unit_id }, client);
      }

      const stepNum = step == null ? 1 : Number(step);
      if (!Number.isInteger(stepNum) || stepNum < 1 || stepNum > 8) {
        throw createError('Step must be an integer between 1 and 8.');
      }
      let salary_grade_id = null;
      let empType = employee_type || 'Permanent';
      let positionTitle = position;
      let legacyPositionId = null;
      let seat = null;

      if (plantilla_id) {
        if (String(status).toUpperCase() === 'INACTIVE') {
          throw createError('An inactive employee cannot occupy a plantilla item.');
        }
        // ── Plantilla seat: must be VACANT and inside the chosen office ──
        const { rows } = await client.query(
          'SELECT * FROM plantilla_positions WHERE id = $1 AND archived_at IS NULL FOR UPDATE', [plantilla_id]);
        seat = rows[0];
        if (!seat || !seat.is_active) throw createError('Plantilla item does not exist.');
        if (seat.occupancy_status === 'FILLED') {
          throw createError(`Plantilla item ${seat.item_number} is already filled.`, 409);
        }
        if (deployment.department_id && seat.plantilla_department_id !== deployment.department_id) {
          throw createError('Plantilla item does not belong to the selected department.');
        }
        if (deployment.division_id && seat.plantilla_division_id !== deployment.division_id) {
          throw createError('Plantilla item does not belong to the selected division.');
        }
        const maxStep = seat.salary_grade === 33 ? 2 : 8;
        if (stepNum < 1 || stepNum > maxStep) {
          throw createError(`Invalid step for Salary Grade ${seat.salary_grade}: must be 1-${maxStep} (provided: ${stepNum}).`);
        }
        const sg = await client.query(
          'SELECT id FROM salary_grades WHERE grade = $1 AND step = $2', [seat.salary_grade, stepNum]);
        if (!sg.rows.length) throw createError('Salary grade and step are not configured.');
        salary_grade_id = sg.rows[0].id;
        // The item owns the title; appointment status drives employment type
        positionTitle = seat.position_title;
        const et = await client.query(
          `SELECT name FROM employment_types
           WHERE UPPER(REPLACE(REPLACE(name, '-', ''), ' ', '')) = UPPER(REPLACE(REPLACE($1, '-', ''), ' ', ''))`,
          [seat.appointment_status || '']);
        if (!et.rows.length) throw createError('Plantilla appointment status has no configured employment type.');
        empType = et.rows[0].name;
        // Default deployment to the item's official office if none chosen
        if (!deployment.department_id) {
          deployment = {
            department_id: seat.plantilla_department_id,
            division_id: seat.plantilla_division_id,
            sub_unit_id: seat.plantilla_sub_unit_id || null,
          };
        }
      } else if (position_id) {
        // Legacy positions-table path (kept for older callers)
        const { rows } = await client.query(
          `SELECT p.id, p.salary_grade_id, sg.grade, et.name AS employment_type
           FROM positions p
           LEFT JOIN salary_grades sg ON sg.id = p.salary_grade_id
           LEFT JOIN employment_types et ON p.employment_type_id = et.id
           WHERE p.id = $1`, [position_id]);
        if (!rows.length) throw createError('Invalid position_id: Position does not exist.');
        const selectedGrade = grade === undefined ? Number(rows[0].grade) : Number(grade);
        if (selectedGrade !== Number(rows[0].grade)) {
          throw createError('Salary grade must match the selected position.');
        }
        const maxStep = selectedGrade === 33 ? 2 : 8;
        if (stepNum < 1 || stepNum > maxStep) {
          throw createError(`Invalid step: must be 1-${maxStep} (provided: ${stepNum}).`);
        }
        legacyPositionId = rows[0].id;
        const sg = await client.query(
          'SELECT id FROM salary_grades WHERE grade = $1 AND step = $2', [selectedGrade, stepNum]);
        if (!sg.rows.length) throw createError('Salary grade and step are not configured.');
        salary_grade_id = sg.rows[0].id;
        empType = rows[0].employment_type || empType;
      } else if (grade !== undefined && grade !== null && grade !== '') {
        const gradeNum = Number(grade);
        const maxStep = gradeNum === 33 ? 2 : 8;
        if (!Number.isInteger(gradeNum) || gradeNum < 1 || gradeNum > 33) {
          throw createError('Salary grade must be an integer between 1 and 33.');
        }
        if (stepNum < 1 || stepNum > maxStep) {
          throw createError(`Invalid step for Salary Grade ${gradeNum}: must be 1-${maxStep} (provided: ${stepNum}).`);
        }
        const sg = await client.query(
          'SELECT id FROM salary_grades WHERE grade = $1 AND step = $2', [gradeNum, stepNum]);
        if (!sg.rows.length) throw createError('Salary grade and step are not configured.');
        salary_grade_id = sg.rows[0].id;
      }

      if (!positionTitle) throw createError('Position title is required.');
      if (!seat) {
        positionTitle = await resolvePlantillaTitle(client, positionTitle);
        legacyPositionId = null;
      }

      // Legacy `department` varchar mirrors the deployed department name
      let deptName = department || null;
      if (deployment.department_id) {
        const { rows } = await client.query('SELECT name FROM departments WHERE id = $1 AND archived_at IS NULL', [deployment.department_id]);
        deptName = rows[0]?.name || deptName;
      }

      await client.query(
        `INSERT INTO employees (emp_id, biometric_id, first_name, last_name, email, department, position, status, date_hired, salary, pds,
                                position_id, step, salary_grade_id, employee_type,
                                plantilla_id, official_department_id, official_division_id,
                                deployed_department_id, deployed_division_id, deployed_sub_unit_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
        [emp_id, biometric_id, first_name, last_name, email, deptName, positionTitle, status || 'Active', date_hired,
         salary_grade_id ? 0 : (salary || 0), pds ? JSON.stringify(pds) : null,
         legacyPositionId, stepNum, salary_grade_id, empType,
         seat?.id || null, seat?.plantilla_department_id || null, seat?.plantilla_division_id || null,
         deployment.department_id, deployment.division_id, deployment.sub_unit_id]
      );

      if (pds_record_id != null) {
        const linkedRecord = await client.query(
          `UPDATE pds_records SET emp_id = $1
           WHERE id = $2 AND (emp_id IS NULL OR emp_id = $1)
           RETURNING id`,
          [emp_id, String(pds_record_id)]
        );
        if (!linkedRecord.rows.length) {
          throw createError('Imported PDS record was not found or is already linked to another employee.', 409);
        }
      }

      if (seat) {
        await client.query(
          `UPDATE plantilla_positions SET occupancy_status = 'FILLED', updated_at = NOW() WHERE id = $1`, [seat.id]);
      }

      await identityService.createEmployeeUser(client, { emp_id, password, role });
      await leaveBalanceService.initializeEmployeeBalances(client, emp_id, leave_balances);
      // Every employee starts with the standard 201-file subfolders.
      await documentFolderService.initializeEmployeeFolders(client, emp_id);
      await complianceService.initialize(client, emp_id, source, performedBy);
      await outboxService.enqueue(client, createEmployeeCreatedEvent({
        emp_id,
        status: status || 'Active',
        date_hired,
        employee_type: empType,
        position_title: positionTitle,
        plantilla_id: seat?.id || null,
        official_department_id: seat?.plantilla_department_id || null,
        official_division_id: seat?.plantilla_division_id || null,
        deployed_department_id: deployment.department_id,
        deployed_division_id: deployment.division_id,
        deployed_sub_unit_id: deployment.sub_unit_id,
      }));
      await client.query('COMMIT');
      client.release();
      client = null;

      // The private storage directories are a convenience; uploads recreate
      // them on demand, so a failure here must not fail the hire.
      try {
        await documentFolderService.prepareEmployeeStorage(emp_id);
      } catch (storageErr) {
        console.error('Employee document storage preparation error:', storageErr.message);
      }

      let verificationWarning;
      try {
        await issueEmailVerification(emp_id, email, first_name, { reuseExisting: true });
      } catch (mailErr) {
        console.error('Employee verification email error:', mailErr.message);
        verificationWarning = 'Employee created, but the verification email could not be sent. The employee can request another email at sign-in.';
      }

      return {
        message: 'Employee created successfully.',
        emp_id,
        ...(verificationWarning ? { verification_warning: verificationWarning } : {}),
        ...(pds_record_id != null ? { pds_record_id: String(pds_record_id) } : {}),
        ...(pdsChanges?.length ? { pds_warnings: pdsChanges } : {}),
      };
    } catch (err) {
      if (client) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          console.error('Employee provisioning rollback error:', rollbackError.message);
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

  return { create };
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createEmployeeProvisioningService };
