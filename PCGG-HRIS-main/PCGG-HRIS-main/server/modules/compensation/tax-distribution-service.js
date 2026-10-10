const TAX_DISTRIBUTION_VIEW_ROLES = ['Super Administrator', 'HR Administrator', 'Payroll Officer', 'Finance / Auditor'];

function createTaxDistributionService(pool) {
  async function audit(query, params) {
    try {
      await pool.query(query, params);
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }
  }

  async function getSettings() {
    const result = await pool.query('SELECT * FROM tax_distribution_settings ORDER BY bonus_type');
    return result.rows;
  }

  async function list(user, filters = {}) {
    const { emp_id, tax_year, status } = filters;
    let query = `
      SELECT td.*, e.first_name, e.last_name, e.position
      FROM tax_distributions td
      JOIN employees e ON td.emp_id = e.emp_id
      WHERE 1=1
    `;
    const params = [];
    let paramCount = 1;

    // IDOR prevention: non-privileged users can only see their own distributions
    const isPrivileged = TAX_DISTRIBUTION_VIEW_ROLES.includes(user.role);
    if (!isPrivileged) {
      query += ` AND td.emp_id = $${paramCount}`;
      params.push(user.emp_id);
      paramCount++;
    } else if (emp_id) {
      query += ` AND td.emp_id = $${paramCount}`;
      params.push(emp_id);
      paramCount++;
    }

    if (tax_year) {
      query += ` AND td.tax_year = $${paramCount}`;
      params.push(tax_year);
      paramCount++;
    }
    if (status) {
      query += ` AND td.status = $${paramCount}`;
      params.push(status);
    }

    query += ' ORDER BY td.created_at DESC';
    const result = await pool.query(query, params);
    return result.rows;
  }

  async function getById(user, id) {
    const result = await pool.query(
      `SELECT td.*, e.first_name, e.last_name, e.position, e.department
       FROM tax_distributions td
       JOIN employees e ON td.emp_id = e.emp_id
       WHERE td.id = $1`,
      [id]
    );
    if (result.rows.length === 0) return null;

    const record = result.rows[0];
    // IDOR prevention: non-HR/Payroll users can only view their own distributions
    if (!TAX_DISTRIBUTION_VIEW_ROLES.includes(user.role) && record.emp_id !== user.emp_id) {
      throw createError('Access denied.', 403);
    }
    return record;
  }

  async function create(data, performedBy) {
    const {
      emp_id, tax_year, bonus_type, total_bonus_amount,
      taxable_amount, total_tax_due, distribution_months,
    } = data;
    const monthly_deduction = (total_tax_due / distribution_months).toFixed(2);
    const start_date = new Date();
    const end_date = new Date();
    end_date.setMonth(end_date.getMonth() + distribution_months);

    const result = await pool.query(
      `INSERT INTO tax_distributions
       (emp_id, tax_year, bonus_type, total_bonus_amount, taxable_amount, total_tax_due,
        monthly_deduction, distribution_months, months_remaining, start_date, end_date, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        emp_id, tax_year, bonus_type, total_bonus_amount, taxable_amount, total_tax_due,
        monthly_deduction, distribution_months, distribution_months, start_date, end_date, 'Active',
      ]
    );

    // Audit logging
    await audit(
      `INSERT INTO audit_trail
       (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [emp_id, 'TAX_DISTRIBUTION_CREATED', 'tax_distribution', result.rows[0].id.toString(),
        JSON.stringify({ tax_year, bonus_type, total_bonus_amount, total_tax_due, distribution_months }), performedBy]
    );
    return result.rows[0];
  }

  async function update(id, data, performedBy) {
    const { status, months_remaining } = data;
    // Get old values first
    const oldResult = await pool.query('SELECT * FROM tax_distributions WHERE id = $1', [id]);
    if (oldResult.rows.length === 0) return null;
    const oldValues = oldResult.rows[0];

    const result = await pool.query(
      `UPDATE tax_distributions
       SET status = COALESCE($2, status),
           months_remaining = COALESCE($3, months_remaining),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, status, months_remaining]
    );
    const updated = result.rows[0];

    // Audit logging
    await audit(
      `INSERT INTO audit_trail
       (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      [updated.emp_id, 'TAX_DISTRIBUTION_UPDATED', 'tax_distribution', id,
        JSON.stringify({ status: oldValues.status, months_remaining: oldValues.months_remaining }),
        JSON.stringify({ status: updated.status, months_remaining: updated.months_remaining }), performedBy]
    );
    return updated;
  }

  async function cancel(id, performedBy) {
    const result = await pool.query(
      `UPDATE tax_distributions
       SET status = 'Cancelled', updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id]
    );
    if (result.rows.length === 0) return null;
    const distribution = result.rows[0];

    // Audit logging
    await audit(
      `INSERT INTO audit_trail
       (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [distribution.emp_id, 'TAX_DISTRIBUTION_CANCELLED', 'tax_distribution', id,
        JSON.stringify({ tax_year: distribution.tax_year, bonus_type: distribution.bonus_type, total_tax_due: distribution.total_tax_due }), performedBy]
    );
    return { message: 'Tax distribution cancelled.', distribution };
  }

  async function updateSetting(id, data) {
    const { counts_toward_threshold, is_active } = data;
    const result = await pool.query(
      `UPDATE tax_distribution_settings
       SET counts_toward_threshold = COALESCE($2, counts_toward_threshold),
           is_active = COALESCE($3, is_active)
       WHERE id = $1
       RETURNING *`,
      [id, counts_toward_threshold, is_active]
    );
    return result.rows[0] || null;
  }

  async function calculate(data = {}) {
    const { emp_id, bonus_amount, distribution_months = 12 } = data;
    // Get employee's annual salary from salary grade system
    const empResult = await pool.query(
      `SELECT sg.monthly_salary
       FROM employees e
       JOIN salary_grades sg ON e.salary_grade_id = sg.id
       WHERE e.emp_id = $1`,
      [emp_id]
    );
    if (empResult.rows.length === 0) return null;

    const monthlySalary = parseFloat(empResult.rows[0].monthly_salary);
    const annualSalary = monthlySalary * 12;
    const taxFreeThreshold = 90000;
    const taxableBonus = Math.max(0, bonus_amount - taxFreeThreshold);
    // Calculate tax on salary + taxable bonus, then subtract tax on salary alone
    // This gives us the incremental tax due to the bonus
    const taxOnSalary = calculateAnnualTax2025(annualSalary);
    const taxOnSalaryPlusBonus = calculateAnnualTax2025(annualSalary + taxableBonus);
    const totalTaxDue = taxOnSalaryPlusBonus - taxOnSalary;
    const monthlyDeduction = (totalTaxDue / distribution_months).toFixed(2);

    return {
      bonus_amount: parseFloat(bonus_amount),
      tax_free_threshold: taxFreeThreshold,
      taxable_amount: parseFloat(taxableBonus.toFixed(2)),
      total_tax_due: parseFloat(totalTaxDue.toFixed(2)),
      distribution_months,
      monthly_deduction: parseFloat(monthlyDeduction),
      // Additional info for transparency
      annual_salary: parseFloat(annualSalary.toFixed(2)),
      tax_on_salary: parseFloat(taxOnSalary.toFixed(2)),
      tax_on_salary_plus_bonus: parseFloat(taxOnSalaryPlusBonus.toFixed(2)),
    };
  }

  return { getSettings, list, getById, create, update, cancel, updateSetting, calculate };
}

// Helper function to calculate annual tax based on TRAIN Law 2025
function calculateAnnualTax2025(annualIncome) {
  if (annualIncome <= 250000) {
    return 0;
  } else if (annualIncome <= 400000) {
    return (annualIncome - 250000) * 0.20;
  } else if (annualIncome <= 800000) {
    return 30000 + (annualIncome - 400000) * 0.25;
  } else if (annualIncome <= 2000000) {
    return 130000 + (annualIncome - 800000) * 0.30;
  } else if (annualIncome <= 8000000) {
    return 490000 + (annualIncome - 2000000) * 0.32;
  } else {
    return 2410000 + (annualIncome - 8000000) * 0.35;
  }
}

function createError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createTaxDistributionService, calculateAnnualTax2025, TAX_DISTRIBUTION_VIEW_ROLES };
