const { philippineHolidays } = require('./philippine-holiday-calendar');
const { parseIsoDate } = require('../../utils/manila-date');

const HOLIDAY_TYPES = [
  'Regular Holiday', 'Special Non-Working Holiday', 'Special Working Holiday', 'Local Holiday',
];
const SUSPENSION_TYPES = ['Weather', 'Emergency', 'Government Order', 'Other'];

function validateHolidayInput(data) {
  const date = parseIsoDate(data.holiday_date, 'Holiday date');
  if (!date) throw createError('Holiday date is required.', 400);
  const name = typeof data.holiday_name === 'string' ? data.holiday_name.trim() : '';
  if (!name) throw createError('Holiday name is required.', 400);
  if (name.length > 200) throw createError('Holiday name must be 200 characters or fewer.', 400);
  if (!HOLIDAY_TYPES.includes(data.holiday_type)) {
    throw createError('Select a valid holiday type.', 400);
  }
  if (data.is_nationwide !== undefined && typeof data.is_nationwide !== 'boolean') {
    throw createError('Nationwide must be true or false.', 400);
  }
  if (data.description != null && typeof data.description !== 'string') {
    throw createError('Description must be text or null.', 400);
  }
  return {
    holiday_date: date,
    holiday_name: name,
    holiday_type: data.holiday_type,
    is_nationwide: data.is_nationwide === undefined ? true : data.is_nationwide,
    description: typeof data.description === 'string' ? data.description.trim() || null : null,
  };
}

function validateSuspensionInput(data) {
  const date = parseIsoDate(data.suspension_date, 'Suspension date');
  if (!date) throw createError('Suspension date is required.', 400);
  if (!SUSPENSION_TYPES.includes(data.suspension_type)) {
    throw createError('Select a valid suspension type.', 400);
  }
  const reason = typeof data.reason === 'string' ? data.reason.trim() : '';
  if (!reason) throw createError('Reason is required.', 400);
  const areas = typeof data.affected_areas === 'string' ? data.affected_areas.trim() : '';
  if (!areas) throw createError('Affected areas are required.', 400);
  return {
    suspension_date: date,
    suspension_type: data.suspension_type,
    reason,
    affected_areas: areas,
  };
}

// How many calendar years (current + following) are kept generated.
const GENERATED_YEARS_AHEAD = 2;

// "Current year" is the Philippine calendar year, regardless of server timezone.
function manilaYear(now = new Date()) {
  return parseInt(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric' }).format(now), 10);
}

function createHolidayService(pool) {
  async function audit(query, params) {
    try {
      await pool.query(query, params);
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }
  }

  async function listHolidays(filters = {}) {
    const { type, date_from, date_to } = filters;
    // A holiday only belongs to its own year: without an explicit year or date
    // range the list defaults to the current year instead of every year.
    const year = filters.year || (date_from || date_to ? null : manilaYear());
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

  async function createHoliday(data = {}, performedBy) {
    const { holiday_date, holiday_name, holiday_type, is_nationwide, description } = validateHolidayInput(data);

    const result = await pool.query(
      `INSERT INTO holidays
         (holiday_date, holiday_name, holiday_type, is_nationwide, description, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [holiday_date, holiday_name, holiday_type, is_nationwide, description, performedBy]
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

  async function createSuspension(data = {}, performedBy) {
    const { suspension_date, suspension_type, reason, affected_areas } = validateSuspensionInput(data);

    const result = await pool.query(
      `INSERT INTO work_suspensions
         (suspension_date, suspension_type, reason, affected_areas, announced_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [suspension_date, suspension_type, reason, affected_areas, performedBy]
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

  async function updateHoliday(id, data = {}, performedBy) {
    // Get old values before update
    const oldResult = await pool.query('SELECT * FROM holidays WHERE id = $1 AND archived_at IS NULL', [id]);
    if (oldResult.rows.length === 0) return null;
    const oldHoliday = oldResult.rows[0];
    const validated = validateHolidayInput({ ...oldHoliday, ...data });

    const result = await pool.query(
      `UPDATE holidays
       SET holiday_date  = $2,
           holiday_name  = $3,
           holiday_type  = $4,
           is_nationwide = $5,
           description   = $6
       WHERE id = $1
       RETURNING *`,
      [
        id, validated.holiday_date, validated.holiday_name, validated.holiday_type,
        validated.is_nationwide,
        data.description === undefined ? (oldHoliday.description ?? null) : validated.description,
      ]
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

  // Generates the rule-based Philippine holidays for the current year and the
  // next GENERATED_YEARS_AHEAD years. Idempotent: a holiday is skipped when its
  // calendar_key or name already exists in that year (including archived or
  // edited rows) or its date is taken, so HR changes are never overwritten.
  async function ensureCalendar(now = new Date()) {
    const startYear = manilaYear(now);
    const years = Array.from({ length: GENERATED_YEARS_AHEAD + 1 }, (_, i) => startYear + i);
    let inserted = 0;

    for (const year of years) {
      for (const holiday of philippineHolidays(year)) {
        const result = await pool.query(
          `INSERT INTO holidays
             (holiday_date, holiday_name, holiday_type, is_nationwide, description, calendar_key, is_auto_generated)
           SELECT $1::date, $2::text, $3::text, TRUE, $4::text, $5::text, TRUE
           WHERE NOT EXISTS (
             SELECT 1 FROM holidays
             WHERE EXTRACT(YEAR FROM holiday_date) = $6::int
               AND (calendar_key = $5::text OR LOWER(holiday_name) = LOWER($2::text))
           )
           ON CONFLICT (holiday_date) DO NOTHING`,
          [holiday.date, holiday.name, holiday.type, 'Auto-generated Philippine holiday calendar.', holiday.key, year]
        );
        inserted += result.rowCount || 0;
      }
    }

    if (inserted > 0) {
      await audit(
        `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [null, 'HOLIDAY_CALENDAR_GENERATED', 'holiday', null,
          JSON.stringify({ years, holidays_added: inserted }), 'SYSTEM']
      );
    }
    return { years, inserted };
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
    ensureCalendar,
  };
}

function createError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createHolidayService };
