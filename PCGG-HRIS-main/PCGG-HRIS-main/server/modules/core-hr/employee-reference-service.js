function createEmployeeReferenceService(pool) {
  // Step increments recorded in the audit trail; falls back to a snapshot of
  // current steps when the audit query cannot be run.
  async function getStepIncrementReport(filters = {}) {
    const { from, to } = filters;

    try {
      let query = `
        SELECT at.id, at.emp_id, at.details, at.performed_by, at.created_at,
               e.first_name, e.last_name, e.department,
               p.title as position_title,
               sg.grade, e.step as current_step
        FROM audit_trail at
        JOIN employees e ON e.emp_id = at.emp_id
        LEFT JOIN positions p ON e.position_id = p.id
        LEFT JOIN salary_grades sg ON sg.id = e.salary_grade_id AND sg.step = e.step
        WHERE at.action = 'STEP_INCREMENT'
      `;
      const params = [];
      if (from) {
        params.push(from);
        query += ` AND at.created_at >= $${params.length}`;
      }
      if (to) {
        params.push(to);
        query += ` AND at.created_at <= $${params.length}::date + interval '1 day'`;
      }
      query += ' ORDER BY at.created_at DESC';

      const result = await pool.query(query, params);
      return result.rows;
    } catch (auditErr) {
      const result = await pool.query(
        `SELECT e.emp_id, e.first_name, e.last_name, e.department, e.step,
                p.title as position_title,
                sg.grade, sg.monthly_salary
         FROM employees e
         LEFT JOIN positions p ON e.position_id = p.id
         LEFT JOIN salary_grades sg ON sg.id = e.salary_grade_id AND sg.step = e.step
         WHERE e.position_id IS NOT NULL AND e.step IS NOT NULL
         ORDER BY e.last_name ASC, e.first_name ASC`
      );
      return result.rows.map(row => ({
        emp_id: row.emp_id,
        first_name: row.first_name,
        last_name: row.last_name,
        department: row.department,
        position_title: row.position_title,
        grade: row.grade,
        current_step: row.step,
        monthly_salary: row.monthly_salary ? parseFloat(row.monthly_salary) : null,
        note: 'Audit trail not available - showing current step snapshot',
      }));
    }
  }

  // Next unused sequential employee ID (PCGG-YYYY-NNN) and biometric ID.
  async function getNextIdentifiers() {
    const result = await pool.query(
      `SELECT emp_id FROM employees WHERE emp_id ~ '^PCGG-\\d{4}-\\d+$' ORDER BY emp_id`
    );

    const usedNumbers = new Set(
      result.rows.map(r => {
        const parts = r.emp_id.split('-');
        return parseInt(parts[2], 10);
      }).filter(n => !isNaN(n))
    );

    // Find the lowest unused sequential number starting from 1
    let next = 1;
    while (usedNumbers.has(next)) {
      next++;
    }

    // Use the year from the highest existing ID, or current year if none exist
    let year = new Date().getFullYear();
    if (result.rows.length > 0) {
      const lastId = result.rows[result.rows.length - 1].emp_id;
      const yearPart = parseInt(lastId.split('-')[1], 10);
      if (!isNaN(yearPart)) year = yearPart;
    }

    const bioResult = await pool.query(
      `SELECT COALESCE(MAX(biometric_id), 100) + 1 AS next_bio FROM employees`
    );
    const nextBiometric = parseInt(bioResult.rows[0].next_bio, 10);

    return {
      emp_id: `PCGG-${year}-${String(next).padStart(3, '0')}`,
      biometric_id: nextBiometric,
    };
  }

  // Distinct values already in use for the free-text PDS lists, deduplicated
  // case-insensitively keeping the first-seen casing.
  async function getPdsSuggestions() {
    const { rows } = await pool.query(`
      SELECT 'skills' AS field, v.value AS value
        FROM employees e, jsonb_array_elements_text(e.pds->'skills') v
        WHERE jsonb_typeof(e.pds->'skills') = 'array'
      UNION ALL
      SELECT 'non_academic_distinctions', v.value
        FROM employees e, jsonb_array_elements_text(e.pds->'non_academic_distinctions') v
        WHERE jsonb_typeof(e.pds->'non_academic_distinctions') = 'array'
      UNION ALL
      SELECT 'memberships', v.value
        FROM employees e, jsonb_array_elements_text(e.pds->'memberships') v
        WHERE jsonb_typeof(e.pds->'memberships') = 'array'
    `);
    const suggestions = { skills: [], non_academic_distinctions: [], memberships: [] };
    const seen = { skills: new Set(), non_academic_distinctions: new Set(), memberships: new Set() };
    for (const { field, value } of rows) {
      const trimmed = String(value || '').trim();
      const key = trimmed.toLowerCase();
      if (!trimmed || seen[field].has(key)) continue;
      seen[field].add(key);
      suggestions[field].push(trimmed);
    }
    Object.values(suggestions).forEach(list => list.sort((a, b) => a.localeCompare(b)));
    return suggestions;
  }

  async function getStoredPds(empId) {
    const result = await pool.query('SELECT pds FROM employees WHERE emp_id = $1', [empId]);
    return result.rows[0]?.pds;
  }

  return { getStepIncrementReport, getNextIdentifiers, getPdsSuggestions, getStoredPds };
}

module.exports = { createEmployeeReferenceService };
