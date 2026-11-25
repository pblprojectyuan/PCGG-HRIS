function createHrddIntegrationService(pool) {
  async function syncLeaveBalance(data = {}) {
    const { emp_id, vacation_leave, sick_leave } = data;

    if (!emp_id) throw createError('emp_id is required.', 400);
    if (vacation_leave === undefined && sick_leave === undefined) {
      throw createError('At least one of vacation_leave or sick_leave is required.', 400);
    }

    const result = await pool.query(
      `INSERT INTO leave_balances (emp_id, vacation_leave, sick_leave, updated_at)
       VALUES ($1, COALESCE($2::numeric, 0), COALESCE($3::numeric, 0), NOW())
       ON CONFLICT (emp_id) DO UPDATE SET
         vacation_leave = COALESCE($2::numeric, leave_balances.vacation_leave),
         sick_leave     = COALESCE($3::numeric, leave_balances.sick_leave),
         updated_at     = NOW()
       RETURNING *`,
      [emp_id, vacation_leave, sick_leave]
    );

    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [emp_id, 'HRDD_LEAVE_BALANCE_SYNCED', 'leave_balance', emp_id,
          JSON.stringify({ vacation_leave, sick_leave }), 'HRDD_SYSTEM']
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    return result.rows[0];
  }

  async function syncCtoBalance(data = {}) {
    const { emp_id, balance_hours } = data;
    if (!emp_id || balance_hours === undefined) {
      throw createError('emp_id and balance_hours are required.', 400);
    }

    const result = await pool.query(
      `INSERT INTO cto_balances (emp_id, balance_hours, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (emp_id) DO UPDATE SET
         balance_hours = $2,
         updated_at    = NOW()
       RETURNING *`,
      [emp_id, balance_hours]
    );
    return result.rows[0];
  }

  async function syncLeaveRecord(data = {}) {
    const {
      external_id, emp_id, leave_type, start_date, end_date,
      days_with_pay, days_without_pay, status,
    } = data;

    if (!external_id || !emp_id || !start_date || !end_date) {
      throw createError('external_id, emp_id, start_date, and end_date are required.', 400);
    }
    if (status && !['Approved', 'Rejected', 'Cancelled'].includes(status)) {
      throw createError("status must be 'Approved', 'Rejected', or 'Cancelled'.", 400);
    }

    const result = await pool.query(
      `INSERT INTO external_leave_records
         (external_id, emp_id, leave_type, start_date, end_date, days_with_pay, days_without_pay, status, synced_at)
       VALUES ($1, $2, $3, $4, $5, COALESCE($6, 0), COALESCE($7, 0), COALESCE($8, 'Approved'), NOW())
       ON CONFLICT (external_id) DO UPDATE SET
         leave_type       = EXCLUDED.leave_type,
         start_date       = EXCLUDED.start_date,
         end_date         = EXCLUDED.end_date,
         days_with_pay    = EXCLUDED.days_with_pay,
         days_without_pay = EXCLUDED.days_without_pay,
         status           = EXCLUDED.status,
         synced_at        = NOW()
       RETURNING *`,
      [external_id, emp_id, leave_type || 'Leave', start_date, end_date, days_with_pay, days_without_pay, status]
    );

    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [emp_id, 'HRDD_LEAVE_RECORD_SYNCED', 'external_leave_record', external_id,
          JSON.stringify({ leave_type, start_date, end_date, status }), 'HRDD_SYSTEM']
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    return result.rows[0];
  }

  async function listApprovedLeaveRecords(empId) {
    let query = `SELECT * FROM external_leave_records WHERE status = 'Approved'`;
    const params = [];
    if (empId) {
      params.push(empId);
      query += ` AND emp_id = $${params.length}`;
    }
    query += ' ORDER BY start_date DESC';

    const result = await pool.query(query, params);

    // Reshape into the same "leave request" object payrollEngine.js's LWOP
    // logic already reads: status + start_date/end_date + hr_action with
    // approved_days_with_pay / approved_days_without_pay.
    return result.rows.map(record => ({
      emp_id: record.emp_id,
      leave_type: record.leave_type,
      start_date: record.start_date,
      end_date: record.end_date,
      status: 'Approved',
      hr_action: {
        approved_days_with_pay: parseFloat(record.days_with_pay || 0),
        approved_days_without_pay: parseFloat(record.days_without_pay || 0),
      },
    }));
  }

  return { syncLeaveBalance, syncCtoBalance, syncLeaveRecord, listApprovedLeaveRecords };
}

function createError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createHrddIntegrationService };
