const { boundedRows } = require('../../utils/resource-limits');

const PAYROLL_ROLES = ['Super Administrator', 'HR Administrator', 'Payroll Officer'];
const PAYROLL_VIEW_ALL_ROLES = [...PAYROLL_ROLES, 'Finance / Auditor'];

function createPayrollRecordService(pool) {
  async function audit(client, { emp_id, action, entity_id, old_value, new_value, details, performed_by }, transactional = false) {
    let savepointCreated = false;
    try {
      if (transactional) {
        await client.query('SAVEPOINT payroll_record_audit');
        savepointCreated = true;
      }
      await client.query(
        `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, old_value, new_value, details, performed_by, created_at)
         VALUES ($1,$2,'payroll_record',$3,$4,$5,$6,$7,NOW())`,
        [emp_id, action, entity_id,
          old_value ? JSON.stringify(old_value) : null,
          new_value ? JSON.stringify(new_value) : null,
          details ? JSON.stringify(details) : null,
          performed_by]
      );
      if (savepointCreated) await client.query('RELEASE SAVEPOINT payroll_record_audit');
    } catch (err) {
      if (savepointCreated) {
        try {
          await client.query('ROLLBACK TO SAVEPOINT payroll_record_audit');
          await client.query('RELEASE SAVEPOINT payroll_record_audit');
        } catch (rollbackError) {
          console.error('Audit savepoint rollback error:', rollbackError.message);
        }
      }
      console.error('Audit trail error:', err.message);
    }
  }

  async function canViewRecord(user, record) {
    if (PAYROLL_VIEW_ALL_ROLES.includes(user.role)) return true;
    if (record.emp_id === user.emp_id) return true;
    if (user.role === 'Department Supervisor') {
      const dept = await pool.query(
        `SELECT e.department AS target_dept, s.department AS supervisor_dept
         FROM employees e
         JOIN employees s ON s.emp_id = $2
         WHERE e.emp_id = $1`,
        [record.emp_id, user.emp_id]
      );
      if (dept.rows.length === 0) return false;
      return dept.rows[0].target_dept === dept.rows[0].supervisor_dept;
    }
    return false;
  }

  async function listActive(user, filters = {}) {
    let query = 'SELECT * FROM payroll_records WHERE is_archived = FALSE';
    const params = [];
    let n = 0;

    if (user.role === 'Department Supervisor') {
      query = `
        SELECT pr.* FROM payroll_records pr
        JOIN employees e ON e.emp_id = pr.emp_id
        WHERE pr.is_archived = FALSE
          AND e.department = (SELECT department FROM employees WHERE emp_id = $1)
      `;
      params.push(user.emp_id);
      n = 1;
    } else if (!PAYROLL_VIEW_ALL_ROLES.includes(user.role)) {
      params.push(user.emp_id);
      query += ` AND emp_id = $${++n}`;
    } else if (filters.emp_id) {
      params.push(filters.emp_id);
      query += ` AND emp_id = $${++n}`;
    }

    if (filters.status) {
      params.push(filters.status);
      const statusCol = user.role === 'Department Supervisor' ? 'pr.status' : 'status';
      query += ` AND ${statusCol} = $${++n}`;
    }

    const orderCol = user.role === 'Department Supervisor' ? 'pr.payroll_id' : 'payroll_id';
    query += ` ORDER BY ${orderCol} DESC LIMIT 5001`;
    const result = await pool.query(query, params);
    return boundedRows(result.rows, 5000, 'Payroll list');
  }

  async function listOwnPayslips(user) {
    const { rows } = await pool.query(
      `SELECT payroll_id, period_start, period_end, net_pay, adjusted_net_pay, is_archived
       FROM payroll_records
       WHERE emp_id = $1 AND status = 'Released'
       ORDER BY period_start DESC, payroll_id DESC LIMIT 5001`,
      [user.emp_id]
    );
    return boundedRows(rows, 5000, 'Your payslips');
  }

  // Dashboard aggregates computed in SQL. Dashboards previously downloaded every
  // active payroll record (~9,600 rows/year at 400 staff) to count drafts and
  // sum net pay, which exceeds the 5000-row list budget within the first year.
  // Visibility matches listActive: all for PAYROLL_VIEW_ALL_ROLES, own department
  // for supervisors, own records for everyone else.
  async function summary(user) {
    let from = 'payroll_records pr WHERE pr.is_archived = FALSE';
    const params = [];
    if (user.role === 'Department Supervisor') {
      from = `payroll_records pr JOIN employees e ON e.emp_id = pr.emp_id
              WHERE pr.is_archived = FALSE
                AND e.department = (SELECT department FROM employees WHERE emp_id = $1)`;
      params.push(user.emp_id);
    } else if (!PAYROLL_VIEW_ALL_ROLES.includes(user.role)) {
      from += ' AND pr.emp_id = $1';
      params.push(user.emp_id);
    }

    const [totals, recent] = await Promise.all([
      pool.query(
        `SELECT COUNT(*) FILTER (WHERE pr.status = 'Draft')::int AS draft_count,
                COUNT(*) FILTER (WHERE pr.status = 'Released')::int AS released_count,
                COALESCE(SUM(pr.net_pay) FILTER (WHERE pr.status = 'Released'), 0) AS released_net_total
         FROM ${from}`,
        params
      ),
      pool.query(
        `SELECT pr.payroll_id, pr.emp_id, pr.period_start, pr.period_end, pr.net_pay, pr.status
         FROM ${from}
         ORDER BY pr.payroll_id DESC LIMIT 5`,
        params
      ),
    ]);
    const row = totals.rows[0] || {};
    return {
      draft_count: row.draft_count || 0,
      released_count: row.released_count || 0,
      released_net_total: parseFloat(row.released_net_total || 0),
      recent: recent.rows,
    };
  }

  async function listArchived(filters = {}) {
    let query = `
      SELECT pr.*,
             e.first_name, e.last_name,
             ab.first_name AS archived_by_first, ab.last_name AS archived_by_last
      FROM payroll_records pr
      JOIN employees e ON e.emp_id = pr.emp_id
      LEFT JOIN employees ab ON ab.emp_id = pr.archived_by
      WHERE pr.is_archived = TRUE
    `;
    const params = [];
    let n = 0;

    if (filters.emp_id) {
      params.push(filters.emp_id);
      query += ` AND pr.emp_id = $${++n}`;
    }
    if (filters.year) {
      params.push(filters.year);
      query += ` AND EXTRACT(YEAR FROM pr.period_start) = $${++n}`;
    }

    query += ' ORDER BY pr.archived_at DESC, pr.payroll_id DESC LIMIT 5001';
    const result = await pool.query(query, params);
    return boundedRows(result.rows, 5000, 'Archived payroll list');
  }

  async function getByPayrollId(user, payrollId) {
    const result = await pool.query(
      'SELECT * FROM payroll_records WHERE payroll_id = $1',
      [payrollId]
    );
    if (result.rows.length === 0) return null;
    const record = result.rows[0];
    if (!(await canViewRecord(user, record))) throw createError('Insufficient permissions.', 403);
    return record;
  }

  async function createOrUpsert(data, performedBy) {
    const {
      payroll_id, emp_id, period_start, period_end,
      basic_pay, allowances, holiday_pay, deductions,
      net_pay, status, computation_details,
    } = data;
    const result = await pool.query(
      `INSERT INTO payroll_records
         (payroll_id, emp_id, period_start, period_end,
          basic_pay, allowances, holiday_pay, deductions, net_pay, status, computation_details)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (payroll_id) DO UPDATE SET
         basic_pay          = EXCLUDED.basic_pay,
         allowances         = EXCLUDED.allowances,
         holiday_pay        = EXCLUDED.holiday_pay,
         deductions         = EXCLUDED.deductions,
         net_pay            = EXCLUDED.net_pay,
         status             = EXCLUDED.status,
         computation_details= EXCLUDED.computation_details,
         is_archived        = FALSE,
         archived_at        = NULL,
         archived_by        = NULL,
         updated_at         = NOW()
       RETURNING *`,
      [
        payroll_id, emp_id, period_start, period_end,
        basic_pay,
        JSON.stringify(allowances),
        holiday_pay || 0,
        JSON.stringify(deductions),
        net_pay,
        status || 'Draft',
        computation_details ? JSON.stringify(computation_details) : null,
      ]
    );

    await audit(pool, {
      emp_id,
      action: 'PAYROLL_CREATED',
      entity_id: payroll_id,
      details: { period_start, period_end, status: status || 'Draft' },
      performed_by: performedBy,
    });
    return result.rows[0];
  }

  async function update(payrollId, data, performedBy) {
    const oldResult = await pool.query(
      'SELECT * FROM payroll_records WHERE payroll_id = $1',
      [payrollId]
    );
    if (oldResult.rows.length === 0) return null;
    const old = oldResult.rows[0];
    if (old.is_archived) throw createError('Cannot update an archived payroll record.', 409);

    const result = await pool.query(
      `UPDATE payroll_records SET
         basic_pay   = COALESCE($2, basic_pay),
         allowances  = COALESCE($3, allowances),
         deductions  = COALESCE($4, deductions),
         net_pay     = COALESCE($5, net_pay),
         status      = COALESCE($6, status),
         updated_at  = NOW()
       WHERE payroll_id = $1
       RETURNING *`,
      [payrollId, data.basic_pay,
        data.allowances ? JSON.stringify(data.allowances) : null,
        data.deductions ? JSON.stringify(data.deductions) : null,
        data.net_pay, data.status]
    );

    const updated = result.rows[0];
    await audit(pool, {
      emp_id: updated.emp_id,
      action: 'PAYROLL_UPDATED',
      entity_id: payrollId,
      old_value: { status: old.status, net_pay: old.net_pay },
      new_value: { status: updated.status, net_pay: updated.net_pay },
      details: { updated_fields: Object.keys(data) },
      performed_by: performedBy,
    });
    return updated;
  }

  async function updateTaxDistribution(payrollId, data, performedBy) {
    const moneyPattern = /^\d{1,10}(?:\.\d{1,2})?$/;
    if (typeof data?.amount !== 'string' || !moneyPattern.test(data.amount) ||
        !Object.prototype.hasOwnProperty.call(data, 'expected_amount') ||
        (data.expected_amount !== null &&
          (typeof data.expected_amount !== 'string' || !moneyPattern.test(data.expected_amount)))) {
      throw createError('Enter a non-negative amount with at most two decimal places.', 400);
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        'SELECT * FROM payroll_records WHERE payroll_id = $1 FOR UPDATE', [payrollId]
      );
      if (!rows.length) throw createError('Payroll record not found.', 404);
      const old = rows[0];
      if (!['Draft', 'Released'].includes(old.status) || old.is_archived) {
        throw createError('Only non-archived draft or released payroll records can be edited.', 409);
      }
      if (old.net_pay == null || (old.deductions != null &&
          (typeof old.deductions !== 'object' || Array.isArray(old.deductions)))) {
        throw createError('Payroll amounts are invalid. Review the payroll record first.', 409);
      }
      const prior = old.deductions?.tax_distribution;
      const priorText = prior == null ? null : String(prior);
      if (priorText !== null && !moneyPattern.test(priorText)) {
        throw createError('The saved tax distribution amount is invalid. Review the payroll record first.', 409);
      }
      if ((priorText === null) !== (data.expected_amount === null) ||
          (priorText !== null && Number(priorText) !== Number(data.expected_amount))) {
        throw createError('The tax distribution changed. Refresh and try again.', 409);
      }
      const result = await client.query(
        `UPDATE payroll_records
         SET deductions = jsonb_set(COALESCE(deductions, '{}'::jsonb), '{tax_distribution}', to_jsonb($2::numeric), true),
             net_pay = net_pay + $3::numeric - $2::numeric,
             adjusted_net_pay = CASE WHEN adjusted_net_pay IS NULL THEN NULL
               ELSE adjusted_net_pay + $3::numeric - $2::numeric END,
             updated_at = NOW()
         WHERE payroll_id = $1 RETURNING *`,
        [payrollId, data.amount, priorText || '0']
      );
      await client.query(
        `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, 'PAYROLL_TAX_DISTRIBUTION_UPDATED', 'payroll_record', $2, $3, $4, $5, NOW())`,
        [old.emp_id, payrollId, JSON.stringify({ status: old.status, tax_distribution: prior ?? null, net_pay: old.net_pay, adjusted_net_pay: old.adjusted_net_pay }),
          JSON.stringify({ status: result.rows[0].status, tax_distribution: data.amount, net_pay: result.rows[0].net_pay, adjusted_net_pay: result.rows[0].adjusted_net_pay }), performedBy]
      );
      await client.query('COMMIT');
      return result.rows[0];
    } catch (err) {
      await rollback(client, 'Payroll tax distribution update');
      throw err;
    } finally {
      client.release();
    }
  }

  async function employeesByType(employeeType, periodStart, periodEnd) {
    const empResult = await pool.query(
      `SELECT e.emp_id, e.first_name, e.last_name, e.employee_type,
              sg.monthly_salary as salary
       FROM employees e
       LEFT JOIN salary_grades sg ON e.salary_grade_id = sg.id AND sg.step = e.step
       WHERE e.employee_type = $1 AND e.status = 'Active'
       ORDER BY e.last_name, e.first_name`,
      [employeeType]
    );
    if (empResult.rows.length === 0) return null;
    return {
      success: true,
      employee_type: employeeType,
      employees: empResult.rows,
      period: { start: periodStart, end: periodEnd },
      message: `Found ${empResult.rows.length} ${employeeType} employees`,
    };
  }

  async function archivePeriod(periodStart, periodEnd, performedBy) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `UPDATE payroll_records
         SET is_archived = TRUE,
             archived_at = NOW(),
             archived_by = $3,
             updated_at  = NOW()
         WHERE period_start = $1
           AND period_end   = $2
           AND status       = 'Released'
           AND is_archived  = FALSE
         RETURNING payroll_id, emp_id`,
        [periodStart, periodEnd, performedBy]
      );
      if (result.rows.length === 0) {
        await client.query('ROLLBACK');
        return null;
      }

      await audit(client, {
        emp_id: null,
        action: 'PAYROLL_PERIOD_ARCHIVED',
        entity_id: `${periodStart}/${periodEnd}`,
        details: { period_start: periodStart, period_end: periodEnd, archived_count: result.rows.length },
        performed_by: performedBy,
      }, true);

      await client.query('COMMIT');
      return {
        message: `Successfully archived ${result.rows.length} payroll record(s) for ${periodStart} – ${periodEnd}.`,
        archived_count: result.rows.length,
        archived_ids: result.rows.map(row => row.payroll_id),
      };
    } catch (err) {
      await rollback(client, 'Payroll period archive');
      throw err;
    } finally {
      client.release();
    }
  }

  // Records are archived, never hard-deleted (AGENTS.md §5). A draft that is
  // discarded stays in the table as an archived row — regenerating the same
  // payroll_id restores it via upsert.
  async function archiveDraft(payrollId, performedBy) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query(
        'SELECT * FROM payroll_records WHERE payroll_id = $1',
        [payrollId]
      );
      if (existing.rows.length === 0) {
        await client.query('ROLLBACK');
        return null;
      }

      const record = existing.rows[0];
      if (record.status !== 'Draft') {
        throw createError(`Only Draft records can be discarded. This record is ${record.status} — use release or archive instead.`, 409);
      }
      if (record.is_archived) throw createError('Cannot archive an already-archived record.', 409);

      await client.query(
        `UPDATE payroll_adjustments SET archived_at = NOW(), archived_by = $2
         WHERE payroll_id = $1 AND archived_at IS NULL`,
        [payrollId, performedBy]
      );
      await client.query(
        `UPDATE payroll_records
         SET is_archived = TRUE, archived_at = NOW(), archived_by = $2, updated_at = NOW()
         WHERE payroll_id = $1`,
        [payrollId, performedBy]
      );
      await audit(client, {
        emp_id: record.emp_id,
        action: 'PAYROLL_DRAFT_ARCHIVED',
        entity_id: payrollId,
        details: { period_start: record.period_start, period_end: record.period_end, status: record.status },
        performed_by: performedBy,
      }, true);
      await client.query('COMMIT');
      return { message: `Draft payroll record ${payrollId} archived.` };
    } catch (err) {
      await rollback(client, 'Payroll draft archival');
      throw err;
    } finally {
      client.release();
    }
  }

  async function archive(payrollId, performedBy) {
    // A Draft is archived through its own path (discarded drafts stay in the
    // table — records are never hard-deleted, AGENTS.md §5).
    const statusCheck = await pool.query(
      'SELECT status FROM payroll_records WHERE payroll_id = $1',
      [payrollId]
    );
    if (statusCheck.rows.length > 0 && statusCheck.rows[0].status === 'Draft') {
      return archiveDraft(payrollId, performedBy);
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query(
        'SELECT * FROM payroll_records WHERE payroll_id = $1',
        [payrollId]
      );
      if (existing.rows.length === 0) {
        await client.query('ROLLBACK');
        return null;
      }

      const record = existing.rows[0];
      if (record.is_archived) throw createError('This record is already archived.', 409);
      if (record.status !== 'Released') {
        throw createError(`Only Released or Draft records can be archived. This record is ${record.status}.`, 409);
      }

      const result = await client.query(
        `UPDATE payroll_records
         SET is_archived = TRUE,
             archived_at = NOW(),
             archived_by = $2,
             updated_at  = NOW()
         WHERE payroll_id = $1
         RETURNING *`,
        [payrollId, performedBy]
      );
      await audit(client, {
        emp_id: record.emp_id,
        action: 'PAYROLL_ARCHIVED',
        entity_id: payrollId,
        details: { period_start: record.period_start, period_end: record.period_end },
        performed_by: performedBy,
      }, true);
      await client.query('COMMIT');
      return { message: `Payroll record ${payrollId} archived successfully.`, record: result.rows[0] };
    } catch (err) {
      await rollback(client, 'Payroll archive');
      throw err;
    } finally {
      client.release();
    }
  }

  async function unarchive(payrollId, performedBy) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query(
        'SELECT * FROM payroll_records WHERE payroll_id = $1',
        [payrollId]
      );
      if (existing.rows.length === 0) {
        await client.query('ROLLBACK');
        return null;
      }

      const record = existing.rows[0];
      if (!record.is_archived) throw createError('This record is not archived.', 409);

      const result = await client.query(
        `UPDATE payroll_records
         SET is_archived = FALSE,
             archived_at = NULL,
             archived_by = NULL,
             updated_at  = NOW()
         WHERE payroll_id = $1
         RETURNING *`,
        [payrollId]
      );
      await audit(client, {
        emp_id: record.emp_id,
        action: 'PAYROLL_UNARCHIVED',
        entity_id: payrollId,
        details: { period_start: record.period_start, period_end: record.period_end },
        performed_by: performedBy,
      }, true);
      await client.query('COMMIT');
      return { message: `Payroll record ${payrollId} restored from archive.`, record: result.rows[0] };
    } catch (err) {
      await rollback(client, 'Payroll unarchive');
      throw err;
    } finally {
      client.release();
    }
  }

  return { listActive, listOwnPayslips, summary, listArchived, getByPayrollId, createOrUpsert, update, updateTaxDistribution, employeesByType, archivePeriod, archiveDraft, archive, unarchive };
}

async function rollback(client, operation) {
  try {
    await client.query('ROLLBACK');
  } catch (err) {
    console.error(`${operation} rollback error:`, err.message);
  }
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createPayrollRecordService, PAYROLL_ROLES, PAYROLL_VIEW_ALL_ROLES };
