const { parse } = require('csv-parse/sync');
const { stringify } = require('csv-stringify/sync');
const {
  SALARY_CSV_MAX_BYTES,
  SALARY_CSV_MAX_ROWS,
  SALARY_CSV_MAX_RECORD_BYTES,
  resourceLimitError,
  boundedRows,
} = require('../../utils/resource-limits');

// csv-parse's decoded field lengths exclude CSV syntax; also bound raw UTF-8 record bytes.
function assertCsvRecordSizes(buffer) {
  let quoted = false;
  let recordStart = 0;
  for (let i = 0; i < buffer.length; i++) {
    const byte = buffer[i];
    if (!quoted && (byte === 10 || byte === 13)) {
      if (byte === 13 && buffer[i + 1] === 10) i++;
      recordStart = i + 1;
      continue;
    }
    if (byte === 34) {
      if (quoted && buffer[i + 1] === 34) i++;
      else quoted = !quoted;
    }
    if (i - recordStart + 1 > SALARY_CSV_MAX_RECORD_BYTES) {
      throw resourceLimitError('CSV records may not exceed 16 KiB.');
    }
  }
}

function validateGrade(grade) {
  const gradeNum = parseInt(grade);
  if (isNaN(gradeNum)) {
    return { valid: false, error: 'Salary grade must be a valid number. Please enter a number between 1 and 33.' };
  }
  if (gradeNum < 1 || gradeNum > 33) {
    return { valid: false, error: `Salary grade must be between 1 and 33. You entered: ${gradeNum}` };
  }
  return { valid: true, value: gradeNum };
}

function validateStep(step, grade) {
  const stepNum = parseInt(step);
  if (isNaN(stepNum)) {
    return { valid: false, error: 'Step must be a valid number. Please enter a number between 1 and 8.' };
  }
  if (stepNum < 1 || stepNum > 8) {
    return { valid: false, error: `Step must be between 1 and 8. You entered: ${stepNum}` };
  }
  // Special validation for SG 33
  if (grade === 33 && stepNum > 2) {
    return { valid: false, error: `Salary Grade 33 only has steps 1 and 2. You entered step ${stepNum}, which is not valid for this grade.` };
  }
  return { valid: true, value: stepNum };
}

function validateMonthlySalary(salary) {
  if (salary === undefined || salary === null) {
    return { valid: false, error: 'Monthly salary is required. Please enter a salary amount.' };
  }
  const salaryNum = parseFloat(salary);
  if (isNaN(salaryNum)) {
    return { valid: false, error: 'Monthly salary must be a valid number. Please enter a numeric value (e.g., 25000.00).' };
  }
  if (salaryNum <= 0) {
    return { valid: false, error: `Monthly salary must be greater than zero. You entered: ₱${salaryNum.toLocaleString('en-PH', { minimumFractionDigits: 2 })}` };
  }
  return { valid: true, value: salaryNum };
}

function createSalaryGradeService(pool) {
  // In-memory cache: salary grades rarely change (only when government schedules update).
  let salaryGradesCache = null;
  let cacheTimestamp = null;

  async function loadSalaryGradesCache() {
    try {
      const result = await pool.query(
        `SELECT id, grade, step, monthly_salary, effective_date, created_at, updated_at
         FROM salary_grades
         ORDER BY grade ASC, step ASC`
      );
      salaryGradesCache = result.rows;
      cacheTimestamp = new Date();
      console.log(`Salary grades cache loaded: ${salaryGradesCache.length} records at ${cacheTimestamp.toISOString()}`);
      return salaryGradesCache;
    } catch (err) {
      console.error('Error loading salary grades cache:', err);
      throw err;
    }
  }

  function invalidateSalaryGradesCache() {
    salaryGradesCache = null;
    cacheTimestamp = null;
    console.log('Salary grades cache invalidated');
  }

  async function listSalaryGrades() {
    if (!salaryGradesCache) {
      return loadSalaryGradesCache();
    }
    return salaryGradesCache;
  }

  async function exportCsv() {
    const result = await pool.query(
      `SELECT grade, step, monthly_salary
       FROM salary_grades
       ORDER BY grade ASC, step ASC LIMIT 10001`
    );
    return stringify(boundedRows(result.rows, 10000, 'Salary export'), {
      header: true,
      columns: ['grade', 'step', 'monthly_salary'],
    });
  }

  async function listByGrade(grade) {
    const gradeValidation = validateGrade(grade);
    if (!gradeValidation.valid) {
      throw createError(gradeValidation.error, 400);
    }
    const salaryGrades = await listSalaryGrades();
    return salaryGrades.filter(sg => sg.grade === gradeValidation.value);
  }

  async function listPositionsByGrade(gradeId) {
    const result = await pool.query(
      `SELECT p.*,
              sg.grade, sg.step, sg.monthly_salary,
              COUNT(e.emp_id) as employee_count
       FROM positions p
       JOIN salary_grades sg ON p.salary_grade_id = sg.id
       LEFT JOIN employees e ON e.position_id = p.id AND e.status = 'Active'
       WHERE p.salary_grade_id = $1
       GROUP BY p.id, sg.grade, sg.step, sg.monthly_salary
       ORDER BY p.title`,
      [gradeId]
    );
    return result.rows;
  }

  async function getSalaryGrade(id) {
    const salaryGrades = await listSalaryGrades();
    const salaryGrade = salaryGrades.find(sg => sg.id === parseInt(id));
    if (!salaryGrade) {
      throw createError('Salary grade not found.', 404);
    }
    return salaryGrade;
  }

  async function updateSalary(user, id, monthlySalary) {
    const salaryValidation = validateMonthlySalary(monthlySalary);
    if (!salaryValidation.valid) {
      throw createError(salaryValidation.error, 400);
    }

    // Get old value for audit trail
    const oldResult = await pool.query('SELECT * FROM salary_grades WHERE id = $1', [id]);
    if (oldResult.rows.length === 0) {
      throw createError('Salary grade not found.', 404);
    }
    const oldValue = oldResult.rows[0].monthly_salary;

    const result = await pool.query(
      `UPDATE salary_grades
       SET monthly_salary = $2,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, salaryValidation.value]
    );

    invalidateSalaryGradesCache();

    // Don't fail the request if audit logging fails
    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          user.emp_id,
          'UPDATE_SALARY_GRADE',
          'salary_grade',
          id,
          JSON.stringify({ monthly_salary: parseFloat(oldValue) }),
          JSON.stringify({ monthly_salary: salaryValidation.value }),
          user.emp_id,
        ]
      );
    } catch (auditErr) {
      console.error('Audit trail error:', auditErr);
    }

    return result.rows[0];
  }

  // NOTE: hard delete moved unchanged from the route (archive conversion is out of scope).
  async function deleteSalaryGrade(user, id) {
    // Check if salary grade is referenced by positions
    const posCheck = await pool.query(
      'SELECT COUNT(*) as count, array_agg(title) as position_titles FROM positions WHERE salary_grade_id = $1',
      [id]
    );

    if (parseInt(posCheck.rows[0].count) > 0) {
      const positionTitles = posCheck.rows[0].position_titles.slice(0, 3).join(', ');
      const remaining = parseInt(posCheck.rows[0].count) - 3;
      const titlesList = remaining > 0 ? `${positionTitles}, and ${remaining} more` : positionTitles;

      throw createError(
        `Cannot delete this salary grade because ${posCheck.rows[0].count} position(s) are currently assigned to it: ${titlesList}. To delete this salary grade, please first reassign these positions to a different salary grade or delete the positions.`,
        400
      );
    }

    // Get salary grade details for audit log
    const gradeResult = await pool.query(
      'SELECT grade, step, monthly_salary FROM salary_grades WHERE id = $1',
      [id]
    );
    if (gradeResult.rows.length === 0) {
      throw createError('Salary grade not found.', 404);
    }
    const gradeDetails = gradeResult.rows[0];

    await pool.query('DELETE FROM salary_grades WHERE id = $1', [id]);

    invalidateSalaryGradesCache();

    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          user.emp_id,
          'DELETE_SALARY_GRADE',
          'salary_grade',
          id,
          JSON.stringify({
            grade: gradeDetails.grade,
            step: gradeDetails.step,
            monthly_salary: parseFloat(gradeDetails.monthly_salary),
          }),
          null,
          user.emp_id,
        ]
      );
    } catch (auditErr) {
      console.error('Audit trail error:', auditErr);
    }

    return { message: 'Salary grade deleted successfully.' };
  }

  async function importCsv(user, buffer) {
    if (Buffer.byteLength(buffer) > SALARY_CSV_MAX_BYTES) {
      throw resourceLimitError('CSV files may not exceed 1 MiB.');
    }
    const csvBuffer = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer, 'utf-8');
    assertCsvRecordSizes(csvBuffer);
    let records;
    let rowCount = 0;
    try {
      records = parse(csvBuffer, {
        columns: true,
        skip_empty_lines: true,
        trim: true,
        max_record_size: SALARY_CSV_MAX_RECORD_BYTES,
        on_record(record) {
          if (++rowCount > SALARY_CSV_MAX_ROWS) {
            throw resourceLimitError('CSV imports may not exceed 1000 data rows.');
          }
          return record;
        },
      });
    } catch (err) {
      if (err.code === 'RESOURCE_LIMIT') throw err;
      if (err.code === 'CSV_MAX_RECORD_SIZE') {
        throw resourceLimitError('CSV records may not exceed 16 KiB.');
      }
      if (typeof err.code === 'string' && err.code.startsWith('CSV_')) {
        throw createError('Invalid CSV file.', 400);
      }
      throw err;
    }

    // Validate all rows before applying changes
    const errors = [];
    const validRecords = [];

    for (let i = 0; i < records.length; i++) {
      const record = records[i];
      const rowNum = i + 2; // +2 for header row and 0-index

      if (!record.grade || !record.step || !record.monthly_salary) {
        errors.push(`Row ${rowNum}: Missing required columns (grade, step, monthly_salary)`);
        continue;
      }

      const grade = parseInt(record.grade);
      const step = parseInt(record.step);
      const monthly_salary = parseFloat(record.monthly_salary);

      const gradeValidation = validateGrade(grade);
      if (!gradeValidation.valid) {
        errors.push(`Row ${rowNum}: ${gradeValidation.error} (found: ${record.grade})`);
        continue;
      }

      const stepValidation = validateStep(step, gradeValidation.value);
      if (!stepValidation.valid) {
        errors.push(`Row ${rowNum}: ${stepValidation.error} (found: ${record.step})`);
        continue;
      }

      const salaryValidation = validateMonthlySalary(monthly_salary);
      if (!salaryValidation.valid) {
        errors.push(`Row ${rowNum}: ${salaryValidation.error} (found: ${record.monthly_salary})`);
        continue;
      }

      validRecords.push({
        grade: gradeValidation.value,
        step: stepValidation.value,
        monthly_salary: salaryValidation.value,
      });
    }

    // If there are validation errors, reject the entire import
    if (errors.length > 0) {
      const error = createError('Import validation failed', 400);
      error.errors = errors;
      throw error;
    }

    // Apply changes in a transaction
    const client = await pool.connect();
    let imported = 0;
    let updated = 0;

    try {
      await client.query('BEGIN');

      for (const record of validRecords) {
        const result = await client.query(
          `INSERT INTO salary_grades (grade, step, monthly_salary, effective_date)
           VALUES ($1, $2, $3, CURRENT_DATE)
           ON CONFLICT (grade, step)
           DO UPDATE SET
             monthly_salary = EXCLUDED.monthly_salary,
             effective_date = EXCLUDED.effective_date,
             updated_at = NOW()
           RETURNING (xmax = 0) AS inserted`,
          [record.grade, record.step, record.monthly_salary]
        );

        if (result.rows[0].inserted) {
          imported++;
        } else {
          updated++;
        }
      }

      // Don't fail the request if audit logging fails
      try {
        await client.query(
          `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
          [
            user.emp_id,
            'IMPORT_SALARY_GRADES',
            'salary_grade',
            null,
            null,
            JSON.stringify({ imported, updated, total: validRecords.length }),
            user.emp_id,
          ]
        );
      } catch (auditErr) {
        console.error('Audit trail error:', auditErr);
      }

      await client.query('COMMIT');

      invalidateSalaryGradesCache();

      return { success: true, imported, updated, errors: [] };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  return {
    listSalaryGrades,
    exportCsv,
    listByGrade,
    listPositionsByGrade,
    getSalaryGrade,
    updateSalary,
    deleteSalaryGrade,
    importCsv,
  };
}

function createError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createSalaryGradeService, validateGrade, validateStep, validateMonthlySalary };
