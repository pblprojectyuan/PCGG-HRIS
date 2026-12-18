const { randomUUID } = require('crypto');
const rules = require('./leave-rules');

// Legacy rows predate leave_code; map their stored label back to a rule type.
const CODE_BY_LABEL = new Map(rules.LEAVE_TYPES.map(type => [type.label, type.code]));
const COMMUTATION = ['Not Requested', 'Requested'];
const MAX_ATTACHMENTS = 20;
const MANILA_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
});

function createError(message, status, extra = {}) {
  return Object.assign(new Error(message), { status, ...extra });
}

function round3(value) {
  return Math.round(Number(value) * 1000) / 1000;
}

function leaveCodeOf(row) {
  return row.leave_code || CODE_BY_LABEL.get(row.leave_type) || null;
}

/**
 * Leave applications (CS Form No. 6, Revised 2020): filing, supporting
 * documents, HR certification/approval with VL/SL deduction, cancellation and
 * the approved-leave feed used by payroll.
 *
 * @param {object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {{ hr: string[], viewAll: string[] }} deps.roles  role sets from the identity registry
 * @param {() => Date} [deps.now]
 */
function createLeaveApplicationService({ pool, roles, now = () => new Date() }) {
  const HR = new Set(roles.hr);
  const VIEW_ALL = new Set(roles.viewAll);
  const today = () => MANILA_DATE.format(now());

  async function transaction(work) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Leave application rollback error:', rollbackError.message);
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async function audit(client, row, action, details, user) {
    await client.query('SAVEPOINT leave_audit');
    try {
      await client.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, 'leave_application', $3, $4, $5, NOW())`,
        [row.emp_id, action, row.leave_id, JSON.stringify(details), user.emp_id]
      );
    } catch (auditError) {
      await client.query('ROLLBACK TO SAVEPOINT leave_audit');
      console.error('Error logging audit trail:', auditError);
    }
  }

  async function lockEmployee(client, empId) {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('leave|' || $1))", [empId]);
  }

  async function loadEmployee(db, empId) {
    const { rows } = await db.query(
      `SELECT e.emp_id, e.first_name, e.last_name, e.department, e.position,
              COALESCE(sg.monthly_salary, NULLIF(e.salary, 0)) AS salary,
              u.role AS employee_role, pds.middle_name, pds.sex
       FROM employees e
       LEFT JOIN salary_grades sg ON sg.id = e.salary_grade_id
       LEFT JOIN users u ON u.emp_id = e.emp_id
       LEFT JOIN LATERAL (
         SELECT data->'personal'->>'middle_name' AS middle_name, data->'personal'->>'sex' AS sex FROM pds_records
         WHERE emp_id = e.emp_id ORDER BY imported_at DESC NULLS LAST LIMIT 1
       ) pds ON TRUE
       WHERE e.emp_id = $1`,
      [empId]
    );
    if (!rows.length) throw createError('Employee not found.', 404);
    return rows[0];
  }

  async function loadBalances(db, empId, lock = false) {
    const { rows } = await db.query(
      `SELECT vacation_leave, sick_leave FROM leave_balances WHERE emp_id = $1${lock ? ' FOR UPDATE' : ''}`,
      [empId]
    );
    return {
      exists: rows.length > 0,
      VL: round3(rows[0]?.vacation_leave || 0),
      SL: round3(rows[0]?.sick_leave || 0),
    };
  }

  async function holidaysBetween(db, start, end) {
    if (!start || !end) return new Set();
    const { rows } = await db.query(
      `SELECT holiday_date::text AS date FROM holidays
       WHERE archived_at IS NULL AND holiday_date BETWEEN $1::date AND $2::date`,
      [start, end]
    );
    return new Set(rows.map(row => row.date));
  }

  async function usedThisYear(db, empId, type, year, excludeId = null) {
    if (!type?.yearlyCap || !year) return 0;
    const { rows } = await db.query(
      `SELECT COALESCE(SUM(days), 0) AS used FROM leave_requests
       WHERE emp_id = $1 AND (leave_code = $2 OR (leave_code IS NULL AND leave_type = $3))
         AND status IN ('Pending', 'Approved') AND archived_at IS NULL
         AND start_date >= make_date($4, 1, 1) AND start_date < make_date($4 + 1, 1, 1)
         AND ($5::int IS NULL OR id <> $5)`,
      [empId, type.code, type.label, Number(year), excludeId]
    );
    return Number(rows[0].used) || 0;
  }

  function resolveTarget(user, requested) {
    const empId = requested || user.emp_id;
    if (empId !== user.emp_id && !HR.has(user.role)) {
      throw createError('Only HR may file leave for another employee.', 403);
    }
    return empId;
  }

  async function evaluate(db, user, body = {}) {
    const empId = resolveTarget(user, body.emp_id);
    const type = rules.getLeaveType(body.leave_code);
    const filingDate = today();
    const start = rules.isDateString(body.start_date) ? body.start_date : null;
    const end = rules.isDateString(body.end_date) ? body.end_date : null;
    // Sequential: `db` may be a single transaction client.
    const employee = await loadEmployee(db, empId);
    const balances = await loadBalances(db, empId);
    const holidays = await holidaysBetween(db, start, end);
    const used = await usedThisYear(db, empId, type, start ? start.slice(0, 4) : null);
    const evaluation = rules.evaluateApplication({
      leaveCode: body.leave_code,
      details: body.details,
      startDate: body.start_date || undefined,
      endDate: body.end_date || undefined,
      filingDate,
      holidays,
      usedThisYear: used,
      balances,
      sex: employee.sex,
    });
    return { empId, employee, balances, evaluation, filingDate, used };
  }

  // Conflicts that only the database can show, reported in the dry run so the form blocks them
  // before submitting. fileApplication repeats these checks inside its transaction.
  async function conflictsFor(empId, evaluation, body) {
    const errors = [];
    const flags = [];
    const type = evaluation.type;
    if (!type) return { errors, flags };
    if (type.unit === 'none') {
      const pending = await pool.query(
        `SELECT leave_id FROM leave_requests
         WHERE emp_id = $1 AND leave_code IN ('MONETIZATION', 'TERMINAL') AND status = 'Pending'
           AND archived_at IS NULL LIMIT 1`,
        [empId]
      );
      if (pending.rows.length) {
        errors.push(`Application ${pending.rows[0].leave_id} for monetization/terminal leave is still pending.`);
      }
      return { errors, flags };
    }
    if (rules.isDateString(body.start_date) && rules.isDateString(body.end_date) && body.end_date >= body.start_date) {
      const overlap = await pool.query(
        `SELECT leave_id FROM leave_requests
         WHERE emp_id = $1 AND status IN ('Pending', 'Approved') AND archived_at IS NULL
           AND start_date <= $3::date AND end_date >= $2::date
         LIMIT 1`,
        [empId, body.start_date, body.end_date]
      );
      if (overlap.rows.length) errors.push(`These dates overlap leave application ${overlap.rows[0].leave_id}.`);
      if (evaluation.workingDates.length) {
        const worked = await pool.query(
          `SELECT date::text AS date FROM attendance
           WHERE emp_id = $1 AND archived_at IS NULL AND time_in IS NOT NULL
             AND date = ANY($2::date[]) ORDER BY date LIMIT 5`,
          [empId, evaluation.workingDates]
        );
        if (worked.rows.length) {
          flags.push({
            code: 'ATTENDANCE_ON_LEAVE_DATES',
            message: `Attendance is already recorded on ${worked.rows.map(item => item.date).join(', ')}. HR cannot approve the leave until the DTR or these dates are corrected.`,
          });
        }
      }
    }
    return { errors, flags };
  }

  async function validate(user, body) {
    const { empId, balances, evaluation, filingDate, used } = await evaluate(pool, user, body);
    const conflicts = await conflictsFor(empId, evaluation, body);
    return {
      emp_id: empId,
      filing_date: filingDate,
      days: evaluation.days,
      working_days: evaluation.workingDates.length,
      calendar_days: evaluation.calendarDays,
      days_with_pay: evaluation.withPay,
      days_without_pay: evaluation.withoutPay,
      used_this_year: used,
      balances: { vacation_leave: balances.VL, sick_leave: balances.SL },
      errors: [...evaluation.errors, ...conflicts.errors],
      flags: [...evaluation.flags, ...conflicts.flags],
      documents: evaluation.documents,
    };
  }

  function canReview(user, row) {
    if (row.status !== 'Pending' || !HR.has(user.role)) return false;
    if (row.emp_id === user.emp_id || (row.filed_by && row.filed_by === user.emp_id)) return false;
    // A Super Administrator's own leave needs an HR Administrator (FR-08).
    if (row.filed_by_role === 'Super Administrator' || row.employee_role === 'Super Administrator') {
      return user.role === 'HR Administrator';
    }
    return true;
  }

  function isOwnerOrFiler(user, row) {
    return row.emp_id === user.emp_id || (row.filed_by && row.filed_by === user.emp_id);
  }

  function decorate(user, row) {
    const attachments = Array.isArray(row.attachments) ? row.attachments : [];
    const attachedKinds = new Set(attachments.map(item => item.kind));
    const required = Array.isArray(row.required_documents) ? row.required_documents : [];
    return {
      ...row,
      leave_code: leaveCodeOf(row),
      days: row.days === null || row.days === undefined ? null : Number(row.days),
      salary_at_filing: row.salary_at_filing === null ? null : Number(row.salary_at_filing),
      attachments: attachments.map(({ stored_name: _stored, ...item }) => item),
      missing_documents: row.status === 'Pending'
        ? required.filter(item => item.required && !attachedKinds.has(item.kind)) : [],
      can_review: canReview(user, row),
      can_upload: row.status === 'Pending' && (isOwnerOrFiler(user, row) || HR.has(user.role)),
      can_cancel: (row.status === 'Pending' && (isOwnerOrFiler(user, row) || HR.has(user.role)))
        || (row.status === 'Approved' && HR.has(user.role) && row.emp_id !== user.emp_id),
      can_view_documents: row.emp_id === user.emp_id || HR.has(user.role),
    };
  }

  const SELECT_APPLICATION = `
    SELECT lr.id, lr.leave_id, lr.emp_id, lr.office_department, lr.position_at_filing, lr.salary_at_filing,
           lr.leave_type, lr.leave_code, lr.leave_details, lr.start_date::text AS start_date,
           lr.end_date::text AS end_date, lr.days, lr.reason, lr.commutation, lr.status,
           lr.date_filed::text AS date_filed, lr.approved_by, lr.approved_date::text AS approved_date,
           lr.hr_action, lr.working_dates, lr.attachments, lr.filing_flags, lr.required_documents,
           lr.filed_by, lr.filed_by_role, lr.review_remarks, lr.cancelled_at, lr.cancelled_by,
           lr.cancel_reason, lr.created_at,
           e.first_name, e.last_name, e.department,
           e.first_name || ' ' || e.last_name AS employee_name,
           pds.middle_name, u.role AS employee_role,
           a.first_name || ' ' || a.last_name AS approver_name
    FROM leave_requests lr
    JOIN employees e ON e.emp_id = lr.emp_id
    LEFT JOIN users u ON u.emp_id = lr.emp_id
    LEFT JOIN employees a ON a.emp_id = lr.approved_by
    LEFT JOIN LATERAL (
      SELECT data->'personal'->>'middle_name' AS middle_name FROM pds_records
      WHERE emp_id = lr.emp_id ORDER BY imported_at DESC NULLS LAST LIMIT 1
    ) pds ON TRUE`;

  async function findApplication(db, id, lock = false) {
    if (!/^\d+$/.test(String(id))) throw createError('Leave application not found.', 404);
    if (lock) {
      const locked = await db.query(
        'SELECT id FROM leave_requests WHERE id = $1 AND archived_at IS NULL FOR UPDATE', [id]);
      if (!locked.rows.length) throw createError('Leave application not found.', 404);
    }
    const { rows } = await db.query(`${SELECT_APPLICATION} WHERE lr.id = $1 AND lr.archived_at IS NULL`, [id]);
    if (!rows.length) throw createError('Leave application not found.', 404);
    return rows[0];
  }

  function assertCanView(user, row) {
    if (row.emp_id === user.emp_id || (row.filed_by && row.filed_by === user.emp_id) || VIEW_ALL.has(user.role)) return;
    if (user.role === 'Department Supervisor' && user.department && row.department === user.department) return;
    throw createError('Leave application not found.', 404);
  }

  async function listApplications(user, filters = {}) {
    const params = [];
    const where = ['lr.archived_at IS NULL'];
    if (!VIEW_ALL.has(user.role)) {
      params.push(user.emp_id);
      const own = `(lr.emp_id = $${params.length} OR lr.filed_by = $${params.length})`;
      if (user.role === 'Department Supervisor' && user.department) {
        params.push(user.department);
        where.push(`(${own} OR e.department = $${params.length})`);
      } else {
        where.push(own);
      }
    }
    if (filters.status) {
      if (!['Pending', 'Approved', 'Rejected', 'Cancelled'].includes(filters.status)) {
        throw createError('Invalid status filter.', 400);
      }
      params.push(filters.status);
      where.push(`lr.status = $${params.length}`);
    }
    if (filters.emp_id) {
      if (typeof filters.emp_id !== 'string' || filters.emp_id.length > 20) throw createError('Invalid employee filter.', 400);
      params.push(filters.emp_id);
      where.push(`lr.emp_id = $${params.length}`);
    }
    if (filters.year) {
      if (!/^\d{4}$/.test(String(filters.year))) throw createError('Year must be a four-digit year.', 400);
      params.push(Number(filters.year));
      where.push(`EXTRACT(YEAR FROM COALESCE(lr.start_date, lr.date_filed, lr.created_at::date)) = $${params.length}`);
    }
    const { rows } = await pool.query(
      `${SELECT_APPLICATION} WHERE ${where.join(' AND ')} ORDER BY lr.created_at DESC, lr.id DESC`,
      params
    );
    return rows.map(row => decorate(user, row));
  }

  async function getApplication(user, id) {
    const row = await findApplication(pool, id);
    assertCanView(user, row);
    return decorate(user, row);
  }

  // files: [{ kind, filename, originalname, size, mimetype }] uploaded with the application.
  async function fileApplication(user, body = {}, files = []) {
    if (body.commutation !== undefined && !COMMUTATION.includes(body.commutation)) {
      throw createError('Commutation must be "Requested" or "Not Requested".', 400);
    }
    if (body.reason !== undefined && body.reason !== null &&
        (typeof body.reason !== 'string' || body.reason.length > 1000)) {
      throw createError('Remarks must be text of at most 1000 characters.', 400);
    }
    return transaction(async client => {
      const target = resolveTarget(user, body.emp_id);
      await lockEmployee(client, target);
      const { empId, employee, evaluation, filingDate } = await evaluate(client, user, body);
      if (evaluation.errors.length) {
        throw createError(evaluation.errors[0], 400, { errors: evaluation.errors });
      }
      const type = evaluation.type;
      if (type.unit === 'none') {
        const pending = await client.query(
          `SELECT leave_id FROM leave_requests
           WHERE emp_id = $1 AND leave_code IN ('MONETIZATION', 'TERMINAL') AND status = 'Pending'
             AND archived_at IS NULL LIMIT 1`,
          [empId]
        );
        if (pending.rows.length) {
          throw createError(`Application ${pending.rows[0].leave_id} for monetization/terminal leave is still pending.`, 409);
        }
      } else {
        const overlap = await client.query(
          `SELECT leave_id FROM leave_requests
           WHERE emp_id = $1 AND status IN ('Pending', 'Approved') AND archived_at IS NULL
             AND start_date <= $3::date AND end_date >= $2::date
           LIMIT 1`,
          [empId, body.start_date, body.end_date]
        );
        if (overlap.rows.length) {
          throw createError(`These dates overlap leave application ${overlap.rows[0].leave_id}.`, 409);
        }
      }

      // A leave that needs supporting documents cannot be submitted without them.
      const allowedKinds = new Set([...evaluation.documents.map(item => item.kind), 'other']);
      for (const file of files) {
        if (!allowedKinds.has(file.kind)) {
          throw createError(`"${file.kind}" is not a document this type of leave accepts.`, 400);
        }
      }
      if (files.length > MAX_ATTACHMENTS) throw createError(`At most ${MAX_ATTACHMENTS} documents can be attached.`, 400);
      const attachedKinds = new Set(files.map(file => file.kind));
      const missing = evaluation.documents.filter(item => item.required && !attachedKinds.has(item.kind));
      if (missing.length) {
        throw createError(`Attach the required documents: ${missing.map(item => item.label).join('; ')}.`, 400,
          { missing_documents: missing });
      }
      const attachments = files.map(file => ({
        id: randomUUID(),
        kind: file.kind,
        stored_name: file.filename,
        original_name: String(file.originalname || 'document').slice(0, 200),
        size: file.size,
        mime: file.mimetype,
        uploaded_by: user.emp_id,
        uploaded_at: now().toISOString(),
      }));

      const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36).padStart(2, '0')}`;
      const leaveId = `LV${empId.split('-').pop().slice(-6)}${suffix}`.toUpperCase().slice(0, 20);
      const { rows } = await client.query(
        `INSERT INTO leave_requests
           (leave_id, emp_id, office_department, position_at_filing, salary_at_filing, leave_type, leave_code,
            leave_details, start_date, end_date, days, reason, commutation, status, date_filed,
            working_dates, filing_flags, required_documents, attachments, filed_by, filed_by_role, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'Pending', $14,
                 $15, $16, $17, $20::jsonb, $18, $19, NOW(), NOW())
         RETURNING id`,
        [
          leaveId, empId, employee.department, employee.position, employee.salary,
          type.label, type.code, JSON.stringify(evaluation.details),
          body.start_date || null, body.end_date || null, evaluation.days,
          (body.reason || '').trim() || null, body.commutation || 'Not Requested', filingDate,
          JSON.stringify(evaluation.workingDates), JSON.stringify(evaluation.flags),
          JSON.stringify(evaluation.documents), user.emp_id, user.role, JSON.stringify(attachments),
        ]
      );
      const row = await findApplication(client, rows[0].id);
      await audit(client, row, 'LEAVE_APPLICATION_FILED', {
        leave_code: type.code, start_date: row.start_date, end_date: row.end_date, days: evaluation.days,
        flags: evaluation.flags.map(flag => flag.code),
        documents: attachments.map(item => item.kind),
      }, user);
      return decorate(user, row);
    });
  }

  async function attachDocument(user, id, file, kind) {
    if (!file) throw createError('Choose a file to upload.', 400);
    return transaction(async client => {
      const row = await findApplication(client, id, true);
      if (!(isOwnerOrFiler(user, row) || HR.has(user.role))) throw createError('Leave application not found.', 404);
      if (row.status !== 'Pending') throw createError('Documents can only be added while the application is pending.', 409);
      const allowedKinds = new Set([...(row.required_documents || []).map(item => item.kind), 'other']);
      if (typeof kind !== 'string' || !allowedKinds.has(kind)) throw createError('Choose which requirement this document satisfies.', 400);
      const attachments = Array.isArray(row.attachments) ? row.attachments : [];
      if (attachments.length >= MAX_ATTACHMENTS) throw createError(`At most ${MAX_ATTACHMENTS} documents can be attached.`, 409);
      const attachment = {
        id: randomUUID(),
        kind,
        stored_name: file.filename,
        original_name: String(file.originalname || 'document').slice(0, 200),
        size: file.size,
        mime: file.mimetype,
        uploaded_by: user.emp_id,
        uploaded_at: now().toISOString(),
      };
      await client.query(
        'UPDATE leave_requests SET attachments = $2, updated_at = NOW() WHERE id = $1',
        [row.id, JSON.stringify([...attachments, attachment])]
      );
      await audit(client, row, 'LEAVE_DOCUMENT_ATTACHED', { kind, original_name: attachment.original_name }, user);
      return decorate(user, await findApplication(client, row.id));
    });
  }

  async function getDocument(user, id, documentId) {
    const row = await findApplication(pool, id);
    // Medical and family documents: the employee concerned and HR only.
    if (row.emp_id !== user.emp_id && !HR.has(user.role)) throw createError('Leave application not found.', 404);
    const attachment = (row.attachments || []).find(item => item.id === documentId);
    if (!attachment) throw createError('Document not found.', 404);
    return attachment;
  }

  async function reviewApplication(user, id, body = {}) {
    if (!HR.has(user.role)) throw createError('Only HR may act on leave applications.', 403);
    const { decision } = body;
    if (!['Approved', 'Rejected'].includes(decision)) throw createError('Decision must be Approved or Rejected.', 400);
    const remarks = typeof body.remarks === 'string' ? body.remarks.trim() : '';
    const disapprovalReason = typeof body.disapproval_reason === 'string' ? body.disapproval_reason.trim() : '';
    if (remarks.length > 1000 || disapprovalReason.length > 500) throw createError('Remarks are too long.', 400);
    if (decision === 'Rejected' && !disapprovalReason) throw createError('State the reason for disapproval (7.D).', 400);

    return transaction(async client => {
      const row = await findApplication(client, id, true);
      if (row.status !== 'Pending') throw createError('This leave application has already been acted on.', 409);
      if (!canReview(user, row)) throw createError('You cannot act on this leave application.', 403);
      await lockEmployee(client, row.emp_id);
      const balances = await loadBalances(client, row.emp_id, true);
      const asOf = today();
      const type = rules.getLeaveType(leaveCodeOf(row)) || rules.getLeaveType('OTHERS');

      if (decision === 'Rejected') {
        const hrAction = {
          recommendation: 'For disapproval', disapproval_reason: disapprovalReason, as_of_date: asOf,
          vl_earned: balances.VL, vl_less: 0, vl_balance: balances.VL,
          sl_earned: balances.SL, sl_less: 0, sl_balance: balances.SL,
          approved_days_with_pay: 0, approved_days_without_pay: 0, approved_days_others: 0,
          approved_days_others_specify: '', with_pay_dates: [], without_pay_dates: [],
          reviewed_by: user.emp_id, reviewed_at: now().toISOString(),
        };
        await client.query(
          `UPDATE leave_requests SET status = 'Rejected', approved_by = $2, approved_date = $3::date,
             hr_action = $4, review_remarks = $5, updated_at = NOW() WHERE id = $1`,
          [row.id, user.emp_id, asOf, JSON.stringify(hrAction), remarks || null]
        );
        await audit(client, row, 'LEAVE_APPLICATION_REJECTED', { disapproval_reason: disapprovalReason }, user);
        return decorate(user, await findApplication(client, row.id));
      }

      const missing = decorate(user, row).missing_documents;
      if (missing.length) {
        throw createError(`Attach the required documents first: ${missing.map(item => item.label).join('; ')}.`, 409,
          { missing_documents: missing });
      }

      let workingDates = [];
      let days = Number(row.days) || 0;
      if (type.unit !== 'none') {
        const holidays = await holidaysBetween(client, row.start_date, row.end_date);
        workingDates = rules.countDays(row.start_date, row.end_date, holidays).workingDates;
        if (type.unit === 'working') days = workingDates.length;
        const worked = await client.query(
          `SELECT date::text AS date FROM attendance
           WHERE emp_id = $1 AND archived_at IS NULL AND time_in IS NOT NULL
             AND date = ANY($2::date[]) ORDER BY date LIMIT 5`,
          [row.emp_id, workingDates]
        );
        if (worked.rows.length) {
          throw createError(`The employee has attendance on leave dates (${worked.rows.map(item => item.date).join(', ')}). Correct the DTR or the application first.`, 409);
        }
      }

      let withPay;
      const deductions = { VL: 0, SL: 0 };
      if (type.code === 'MONETIZATION') {
        const vl = Number(row.leave_details?.vl_days) || 0;
        const sl = Number(row.leave_details?.sl_days) || 0;
        if (vl > balances.VL || sl > balances.SL) throw createError('Available credits are now lower than the days to monetize.', 409);
        deductions.VL = vl;
        deductions.SL = sl;
        withPay = vl + sl;
      } else if (type.code === 'TERMINAL') {
        deductions.VL = balances.VL;
        deductions.SL = balances.SL;
        withPay = round3(balances.VL + balances.SL);
        days = withPay;
      } else {
        const maximum = rules.maxWithPay(type, days, balances);
        withPay = rules.defaultPaySplit(type, days, balances).withPay;
        if (body.days_with_pay !== undefined && body.days_with_pay !== null && body.days_with_pay !== '') {
          const requested = Number(body.days_with_pay);
          if (type.unit !== 'working') throw createError(`${type.label} is approved in full with pay.`, 400);
          if (!Number.isInteger(requested) || requested < 0 || requested > maximum) {
            throw createError(`Days with pay must be a whole number from 0 to ${maximum}.`, 400);
          }
          withPay = requested;
        }
        if (type.credit) deductions[type.credit] = withPay;
      }
      const withoutPay = type.unit === 'none' ? 0 : Math.max(0, days - withPay);
      const { withPayDates, withoutPayDates } = type.unit === 'none'
        ? { withPayDates: [], withoutPayDates: [] }
        : rules.payDates(type, workingDates, withPay);

      const after = { VL: round3(balances.VL - deductions.VL), SL: round3(balances.SL - deductions.SL) };
      if (deductions.VL || deductions.SL) {
        await client.query(
          `INSERT INTO leave_balances (emp_id, vacation_leave, sick_leave, updated_at)
           VALUES ($1, $2, $3, NOW())
           ON CONFLICT (emp_id) DO UPDATE SET vacation_leave = EXCLUDED.vacation_leave,
             sick_leave = EXCLUDED.sick_leave, updated_at = NOW()`,
          [row.emp_id, after.VL, after.SL]
        );
        for (const credit of ['VL', 'SL']) {
          if (!deductions[credit]) continue;
          await client.query(
            `INSERT INTO leave_credit_ledger
               (emp_id, leave_request_id, credit_type, change_days, balance_before, balance_after, reason, performed_by)
             VALUES ($1, $2, $3, $4, $5, $6, 'APPLICATION_APPROVED', $7)`,
            [row.emp_id, row.id, credit, -deductions[credit], balances[credit], after[credit], user.emp_id]
          );
        }
      }

      const othersSpecify = typeof body.others_specify === 'string' ? body.others_specify.trim().slice(0, 200) : '';
      const hrAction = {
        recommendation: 'For approval', disapproval_reason: '', as_of_date: asOf,
        vl_earned: balances.VL, vl_less: deductions.VL, vl_balance: after.VL,
        sl_earned: balances.SL, sl_less: deductions.SL, sl_balance: after.SL,
        approved_days_with_pay: withPay, approved_days_without_pay: withoutPay,
        approved_days_others: 0, approved_days_others_specify: othersSpecify,
        with_pay_dates: withPayDates, without_pay_dates: withoutPayDates,
        reviewed_by: user.emp_id, reviewed_at: now().toISOString(),
      };
      await client.query(
        `UPDATE leave_requests SET status = 'Approved', approved_by = $2, approved_date = $3::date,
           hr_action = $4, review_remarks = $5, days = $6, working_dates = $7, updated_at = NOW()
         WHERE id = $1`,
        [row.id, user.emp_id, asOf, JSON.stringify(hrAction), remarks || null, days, JSON.stringify(workingDates)]
      );
      await audit(client, row, 'LEAVE_APPLICATION_APPROVED', {
        days, days_with_pay: withPay, days_without_pay: withoutPay, deductions, balances_after: after,
      }, user);
      return decorate(user, await findApplication(client, row.id));
    });
  }

  async function cancelApplication(user, id, body = {}) {
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (reason.length > 500) throw createError('Reason is too long.', 400);
    return transaction(async client => {
      const row = await findApplication(client, id, true);
      const restored = { VL: 0, SL: 0 };
      if (row.status === 'Pending') {
        if (!(isOwnerOrFiler(user, row) || HR.has(user.role))) throw createError('Leave application not found.', 404);
      } else if (row.status === 'Approved') {
        if (!HR.has(user.role)) throw createError('Only HR can cancel an approved leave.', 403);
        if (row.emp_id === user.emp_id) throw createError('Another HR officer must cancel your approved leave.', 403);
        if (!reason) throw createError('State why the approved leave is cancelled.', 400);
        await lockEmployee(client, row.emp_id);
        const ledger = await client.query(
          `SELECT credit_type, SUM(change_days) AS change FROM leave_credit_ledger
           WHERE leave_request_id = $1 GROUP BY credit_type`,
          [row.id]
        );
        const balances = await loadBalances(client, row.emp_id, true);
        for (const entry of ledger.rows) restored[entry.credit_type] = round3(-Number(entry.change));
        if (restored.VL || restored.SL) {
          const after = { VL: round3(balances.VL + restored.VL), SL: round3(balances.SL + restored.SL) };
          await client.query(
            `INSERT INTO leave_balances (emp_id, vacation_leave, sick_leave, updated_at)
             VALUES ($1, $2, $3, NOW())
             ON CONFLICT (emp_id) DO UPDATE SET vacation_leave = EXCLUDED.vacation_leave,
               sick_leave = EXCLUDED.sick_leave, updated_at = NOW()`,
            [row.emp_id, after.VL, after.SL]
          );
          for (const credit of ['VL', 'SL']) {
            if (!restored[credit]) continue;
            await client.query(
              `INSERT INTO leave_credit_ledger
                 (emp_id, leave_request_id, credit_type, change_days, balance_before, balance_after, reason, performed_by)
               VALUES ($1, $2, $3, $4, $5, $6, 'APPLICATION_CANCELLED', $7)`,
              [row.emp_id, row.id, credit, restored[credit], balances[credit], after[credit], user.emp_id]
            );
          }
        }
      } else {
        throw createError('Only pending or approved leave can be cancelled.', 409);
      }
      await client.query(
        `UPDATE leave_requests SET status = 'Cancelled', cancelled_at = NOW(), cancelled_by = $2,
           cancel_reason = $3, updated_at = NOW() WHERE id = $1`,
        [row.id, user.emp_id, reason || null]
      );
      await audit(client, row, 'LEAVE_APPLICATION_CANCELLED', { previous_status: row.status, reason, restored }, user);
      return decorate(user, await findApplication(client, row.id));
    });
  }

  async function getSummary(user, query = {}) {
    const empId = query.emp_id || user.emp_id;
    if (empId !== user.emp_id && !VIEW_ALL.has(user.role)) {
      const employee = await loadEmployee(pool, empId);
      if (!(user.role === 'Department Supervisor' && user.department && employee.department === user.department)) {
        throw createError('Employee not found.', 404);
      }
    }
    const year = query.year === undefined ? Number(today().slice(0, 4)) : Number(query.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) throw createError('Year must be a four-digit year.', 400);
    const balances = await loadBalances(pool, empId);
    const { rows } = await pool.query(
      `SELECT COALESCE(leave_code, '') AS leave_code, leave_type, status, SUM(days) AS days
       FROM leave_requests
       WHERE emp_id = $1 AND archived_at IS NULL AND status IN ('Pending', 'Approved')
         AND start_date >= make_date($2, 1, 1) AND start_date < make_date($2 + 1, 1, 1)
       GROUP BY 1, 2, 3`,
      [empId, year]
    );
    const usage = rules.LEAVE_TYPES.filter(type => type.yearlyCap).map(type => {
      const matching = rows.filter(row => row.leave_code === type.code || (!row.leave_code && row.leave_type === type.label));
      const sum = status => matching.filter(row => row.status === status).reduce((total, row) => total + Number(row.days), 0);
      return { code: type.code, label: type.label, cap: type.yearlyCap, approved: sum('Approved'), pending: sum('Pending') };
    });
    const forcedTaken = rows
      .filter(row => row.status === 'Approved' && ['VL', 'FL'].includes(leaveCodeOf(row)))
      .reduce((total, row) => total + Number(row.days), 0);
    // Leave without pay approved for the year: HRIS applications (HR's 7.C split) plus approved HRDD records.
    const lwop = await pool.query(
      `SELECT
         COALESCE((SELECT SUM(NULLIF(hr_action->>'approved_days_without_pay', '')::numeric)
                     FROM leave_requests
                    WHERE emp_id = $1 AND status = 'Approved' AND archived_at IS NULL
                      AND start_date >= make_date($2, 1, 1) AND start_date < make_date($2 + 1, 1, 1)), 0) AS hris_days,
         COALESCE((SELECT SUM(days_without_pay)
                     FROM external_leave_records
                    WHERE emp_id = $1 AND status = 'Approved'
                      AND start_date >= make_date($2, 1, 1) AND start_date < make_date($2 + 1, 1, 1)), 0) AS external_days`,
      [empId, year]
    );
    const hrisLwop = Number(lwop.rows[0]?.hris_days) || 0;
    const externalLwop = Number(lwop.rows[0]?.external_days) || 0;

    // Compensatory time off is owned by HRDD and only displayed here (hours; 8 hours = 1 day).
    let cto = null;
    try {
      const ctoResult = await pool.query('SELECT balance_hours, updated_at FROM cto_balances WHERE emp_id = $1', [empId]);
      if (ctoResult.rows[0]) {
        const hours = Number(ctoResult.rows[0].balance_hours) || 0;
        cto = { balance_hours: hours, balance_days: round3(hours / 8), updated_at: ctoResult.rows[0].updated_at, source: 'HRDD' };
      }
    } catch (error) {
      if (error.code !== '42P01') throw error; // table not created on this database yet
    }

    return {
      emp_id: empId,
      year,
      balances: { vacation_leave: balances.VL, sick_leave: balances.SL },
      usage,
      forced_leave: { required: 5, taken: Math.min(5, forcedTaken), remaining: Math.max(0, 5 - forcedTaken) },
      lwop: { year, days: round3(hrisLwop + externalLwop), hris_days: round3(hrisLwop), external_days: round3(externalLwop) },
      cto,
    };
  }

  /**
   * Credit history: one row per VL/SL balance change (approval deductions, cancellation
   * restores), newest first. Same visibility as the summary: own history for everyone,
   * others' for viewers of all, or a Department Supervisor for their own department.
   */
  async function listLedger(user, query = {}) {
    const empId = query.emp_id || user.emp_id;
    if (typeof empId !== 'string' || empId.length > 20) throw createError('Invalid employee filter.', 400);
    if (empId !== user.emp_id && !VIEW_ALL.has(user.role)) {
      const employee = await loadEmployee(pool, empId);
      if (!(user.role === 'Department Supervisor' && user.department && employee.department === user.department)) {
        throw createError('Employee not found.', 404);
      }
    }
    const page = query.page === undefined ? 1 : Number(query.page);
    const perPage = query.per_page === undefined ? 25 : Number(query.per_page);
    if (!Number.isInteger(page) || page < 1) throw createError('page must be a positive whole number.', 400);
    if (!Number.isInteger(perPage) || perPage < 1 || perPage > 200) throw createError('per_page must be from 1 to 200.', 400);
    const params = [empId];
    let creditFilter = '';
    if (query.credit_type !== undefined && query.credit_type !== '') {
      if (!['VL', 'SL'].includes(query.credit_type)) throw createError('credit_type must be VL or SL.', 400);
      params.push(query.credit_type);
      creditFilter = ` AND l.credit_type = $${params.length}`;
    }
    const counted = await pool.query(
      `SELECT COUNT(*) AS total FROM leave_credit_ledger l WHERE l.emp_id = $1${creditFilter}`,
      params
    );
    const total = Number(counted.rows[0]?.total) || 0;
    const { rows } = await pool.query(
      `SELECT l.id, l.credit_type, l.change_days, l.balance_before, l.balance_after, l.reason, l.created_at,
              lr.leave_id, lr.leave_type
         FROM leave_credit_ledger l
         LEFT JOIN leave_requests lr ON lr.id = l.leave_request_id
        WHERE l.emp_id = $1${creditFilter}
        ORDER BY l.created_at DESC, l.id DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, perPage, (page - 1) * perPage]
    );
    return {
      data: rows.map(row => ({
        id: row.id,
        credit_type: row.credit_type,
        change_days: Number(row.change_days),
        balance_before: Number(row.balance_before),
        balance_after: Number(row.balance_after),
        reason: row.reason,
        leave_id: row.leave_id || null,
        leave_type: row.leave_type || null,
        created_at: row.created_at,
      })),
      page,
      per_page: perPage,
      total,
      total_pages: Math.max(1, Math.ceil(total / perPage)),
    };
  }

  /** Approved, dated leave in the shape payroll's LWOP calculation reads. */
  async function listPayrollRecords(query = {}) {
    const params = [];
    const where = ["status = 'Approved'", 'archived_at IS NULL', 'start_date IS NOT NULL'];
    for (const [key, sql] of [['from', 'end_date >= $N::date'], ['to', 'start_date <= $N::date']]) {
      if (query[key] === undefined) continue;
      if (!rules.isDateString(query[key])) throw createError(`${key} must be a YYYY-MM-DD date.`, 400);
      params.push(query[key]);
      where.push(sql.replace('$N', `$${params.length}`));
    }
    const { rows } = await pool.query(
      `SELECT emp_id, leave_id, leave_type, start_date::text AS start_date, end_date::text AS end_date, hr_action
       FROM leave_requests WHERE ${where.join(' AND ')} ORDER BY start_date DESC`,
      params
    );
    return rows.map(row => {
      const action = row.hr_action || {};
      return {
        emp_id: row.emp_id,
        leave_id: row.leave_id,
        leave_type: row.leave_type,
        start_date: row.start_date,
        end_date: row.end_date,
        status: 'Approved',
        source: 'HRIS',
        hr_action: {
          approved_days_with_pay: Number(action.approved_days_with_pay) || 0,
          approved_days_without_pay: Number(action.approved_days_without_pay) || 0,
          ...(Array.isArray(action.with_pay_dates) ? { with_pay_dates: action.with_pay_dates } : {}),
          ...(Array.isArray(action.without_pay_dates) ? { without_pay_dates: action.without_pay_dates } : {}),
        },
      };
    });
  }

  return {
    policy: rules.publicPolicy,
    validate,
    listApplications,
    getApplication,
    fileApplication,
    attachDocument,
    getDocument,
    reviewApplication,
    cancelApplication,
    getSummary,
    listLedger,
    listPayrollRecords,
  };
}

module.exports = { createLeaveApplicationService };
