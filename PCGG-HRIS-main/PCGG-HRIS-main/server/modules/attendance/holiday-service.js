function createHolidayService(pool) {
  async function audit(query, params) {
    try {
      await pool.query(query, params);
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }
  }

  async function listHolidays(filters = {}) {
    const { year, type, date_from, date_to } = filters;
    const conditions = [];
    const params = [];

    if (year) {
      params.push(parseInt(year, 10));
      conditions.push(`EXTRACT(YEAR FROM holiday_date) = $${params.length}`);
    }
    if (type) {
      params.push(type);
      conditions.push(`holiday_type = $${params.length}`);
    }
    if (date_from) {
      params.push(date_from);
      conditions.push(`holiday_date >= $${params.length}`);
    }
    if (date_to) {
      params.push(date_to);
      conditions.push(`holiday_date <= $${params.length}`);
    }

    const whereClause = `WHERE archived_at IS NULL${conditions.length ? ` AND ${conditions.join(' AND ')}` : ''}`;
    const result = await pool.query(
      `SELECT * FROM holidays
       ${whereClause}
       ORDER BY holiday_date ASC`,
      params
    );
    return result.rows;
  }

  async function listSuspensions(filters = {}) {
    const conditions = [];
    const params = [];
    if (filters.year) {
      params.push(parseInt(filters.year, 10));
      conditions.push(`EXTRACT(YEAR FROM suspension_date) = $${params.length}`);
    }

    const whereClause = `WHERE archived_at IS NULL${conditions.length ? ` AND ${conditions.join(' AND ')}` : ''}`;
    const result = await pool.query(
      `SELECT * FROM work_suspensions
       ${whereClause}
       ORDER BY suspension_date ASC`,
      params
    );
    return result.rows;
  }

  async function checkDate(date) {
    const [holidayResult, suspensionResult] = await Promise.all([
      pool.query('SELECT holiday_type FROM holidays WHERE holiday_date = $1 AND archived_at IS NULL', [date]),
      pool.query('SELECT id FROM work_suspensions WHERE suspension_date = $1 AND archived_at IS NULL', [date]),
    ]);
    const isHoliday = holidayResult.rows.length > 0;
    return {
      is_holiday: isHoliday,
      is_suspension: suspensionResult.rows.length > 0,
      holiday_type: isHoliday ? holidayResult.rows[0].holiday_type : null,
    };
  }

  async function createHoliday(data, performedBy) {
    const { holiday_date, holiday_name, holiday_type, is_nationwide, description } = data;
    if (!holiday_date) throw createError('holiday_date is required.', 400);
    if (!holiday_name) throw createError('holiday_name is required.', 400);

    const result = await pool.query(
      `INSERT INTO holidays
         (holiday_date, holiday_name, holiday_type, is_nationwide, description, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [holiday_date, holiday_name, holiday_type || 'Regular Holiday',
        is_nationwide !== false, // default true
        description || null, performedBy]
    );
    const holiday = result.rows[0];

    // Audit logging
    await audit(
      `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [null, 'HOLIDAY_CREATED', 'holiday', holiday.id.toString(),
        JSON.stringify({ holiday_date: holiday.holiday_date, holiday_name: holiday.holiday_name, holiday_type: holiday.holiday_type }),
        performedBy]
    );
    return holiday;
  }

  async function createSuspension(data, performedBy) {
    const { suspension_date, suspension_type, reason, affected_areas } = data;
    if (!suspension_date) throw createError('suspension_date is required.', 400);
    if (!suspension_type) throw createError('suspension_type is required.', 400);

    const result = await pool.query(
      `INSERT INTO work_suspensions
         (suspension_date, suspension_type, reason, affected_areas, announced_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [suspension_date, suspension_type, reason || null, affected_areas || null, performedBy]
    );
    const suspension = result.rows[0];

    // Audit logging
    await audit(
      `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [null, 'SUSPENSION_CREATED', 'suspension', suspension.id.toString(),
        JSON.stringify({ suspension_date: suspension.suspension_date, suspension_type: suspension.suspension_type, reason: suspension.reason }),
        performedBy]
    );
    return suspension;
  }

  // Records are archived, never hard-deleted (AGENTS.md §5).
  async function archiveSuspension(id, performedBy) {
    const result = await pool.query(
      `UPDATE work_suspensions SET archived_at = NOW(), archived_by = $2
       WHERE id = $1 AND archived_at IS NULL RETURNING *`, [id, performedBy]);
    if (result.rows.length === 0) return null;
    const suspension = result.rows[0];

    // Audit logging
    await audit(
      `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [null, 'SUSPENSION_ARCHIVED', 'suspension', suspension.id.toString(),
        JSON.stringify({ suspension_date: suspension.suspension_date, suspension_type: suspension.suspension_type }),
        performedBy]
    );
    return { message: 'Work suspension archived successfully.' };
  }

  async function updateHoliday(id, data, performedBy) {
    const { holiday_date, holiday_name, holiday_type, is_nationwide, description } = data;
    // Get old values before update
    const oldResult = await pool.query('SELECT * FROM holidays WHERE id = $1 AND archived_at IS NULL', [id]);
    if (oldResult.rows.length === 0) return null;
    const oldHoliday = oldResult.rows[0];

    const result = await pool.query(
      `UPDATE holidays
       SET holiday_date  = COALESCE($2, holiday_date),
           holiday_name  = COALESCE($3, holiday_name),
           holiday_type  = COALESCE($4, holiday_type),
           is_nationwide = COALESCE($5, is_nationwide),
           description   = COALESCE($6, description)
       WHERE id = $1
       RETURNING *`,
      [id, holiday_date, holiday_name, holiday_type, is_nationwide, description]
    );
    const updatedHoliday = result.rows[0];

    // Audit logging
    await audit(
      `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      [null, 'HOLIDAY_UPDATED', 'holiday', updatedHoliday.id.toString(),
        JSON.stringify({ holiday_date: oldHoliday.holiday_date, holiday_name: oldHoliday.holiday_name, holiday_type: oldHoliday.holiday_type, is_nationwide: oldHoliday.is_nationwide }),
        JSON.stringify({ holiday_date: updatedHoliday.holiday_date, holiday_name: updatedHoliday.holiday_name, holiday_type: updatedHoliday.holiday_type, is_nationwide: updatedHoliday.is_nationwide }),
        performedBy]
    );
    return updatedHoliday;
  }

  async function archiveHoliday(id, performedBy) {
    const result = await pool.query(
      `UPDATE holidays SET archived_at = NOW(), archived_by = $2
       WHERE id = $1 AND archived_at IS NULL RETURNING *`, [id, performedBy]);
    if (result.rows.length === 0) return null;
    const holiday = result.rows[0];

    // Audit logging
    await audit(
      `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [null, 'HOLIDAY_ARCHIVED', 'holiday', holiday.id.toString(),
        JSON.stringify({ holiday_date: holiday.holiday_date, holiday_name: holiday.holiday_name, holiday_type: holiday.holiday_type }),
        performedBy]
    );
    return { message: 'Holiday archived successfully.' };
  }

  return {
    listHolidays,
    listSuspensions,
    checkDate,
    createHoliday,
    createSuspension,
    archiveSuspension,
    updateHoliday,
    archiveHoliday,
  };
}

function createError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createHolidayService };
