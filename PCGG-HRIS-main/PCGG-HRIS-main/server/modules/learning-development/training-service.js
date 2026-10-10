const TRAINING_VIEW_ALL_ROLES = ['Super Administrator', 'HR Administrator', 'Payroll Officer'];
const TRAINING_MANAGE_ROLES = ['Super Administrator', 'HR Administrator'];

function createTrainingService(pool) {
  async function audit(queryable, values) {
    try {
      await queryable.query(values.sql, values.params);
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }
  }

  async function listRecords(user, filters = {}) {
    let query = 'SELECT * FROM training_records WHERE 1=1';
    const params = [];
    let paramCount = 0;
    const isPrivileged = TRAINING_VIEW_ALL_ROLES.includes(user.role);

    if (!isPrivileged) {
      paramCount++;
      query += ` AND emp_id = $${paramCount}`;
      params.push(user.emp_id);
    } else if (filters.emp_id) {
      paramCount++;
      query += ` AND emp_id = $${paramCount}`;
      params.push(filters.emp_id);
    }

    if (filters.status) {
      paramCount++;
      query += ` AND status = $${paramCount}`;
      params.push(filters.status);
    }

    query += ' ORDER BY date_completed DESC';
    const result = await pool.query(query, params);
    return result.rows;
  }

  async function createRecord(user, data = {}) {
    const { training_id, emp_id, title, provider, type, date_completed, hours, certificate_no, status } = data;
    const isHR = TRAINING_MANAGE_ROLES.includes(user.role);
    if (!isHR && emp_id && emp_id !== user.emp_id) throw createError('Access denied.', 403);
    const targetEmpId = isHR ? emp_id : user.emp_id;

    const result = await pool.query(
      `INSERT INTO training_records (training_id, emp_id, title, provider, type, date_completed, hours, certificate_no, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [training_id, targetEmpId, title, provider, type, date_completed, hours, certificate_no, status || 'Pending']
    );

    // Audit logging
    await audit(pool, {
      sql: `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      params: [
        targetEmpId,
        'TRAINING_CREATED',
        'training_record',
        training_id,
        JSON.stringify({ title, provider, type, hours }),
        user.emp_id,
      ],
    });

    return result.rows[0];
  }

  async function updateRecord(user, trainingId, data = {}) {
    // Get old values before update
    const oldRecord = await pool.query(
      'SELECT * FROM training_records WHERE training_id = $1',
      [trainingId]
    );
    if (oldRecord.rows.length === 0) return null;

    const record = oldRecord.rows[0];
    const isHR = TRAINING_MANAGE_ROLES.includes(user.role);

    // IDOR prevention: non-HR users can only update their own records
    if (!isHR && record.emp_id !== user.emp_id) throw createError('Access denied.', 403);

    // Non-HR users cannot set status to Verified or Rejected — only HR can verify
    const hrOnlyStatuses = ['Verified', 'Rejected'];
    if (!isHR && data.status && hrOnlyStatuses.includes(data.status)) {
      throw createError('Only HR can verify or reject training records.', 403);
    }

    const result = await pool.query(
      `UPDATE training_records SET
        title = COALESCE($2, title),
        provider = COALESCE($3, provider),
        type = COALESCE($4, type),
        date_completed = COALESCE($5, date_completed),
        hours = COALESCE($6, hours),
        certificate_no = COALESCE($7, certificate_no),
        status = COALESCE($8, status)
       WHERE training_id = $1
       RETURNING *`,
      [trainingId, data.title, data.provider, data.type, data.date_completed, data.hours, data.certificate_no, data.status]
    );

    const updated = result.rows[0];
    const oldValue = {
      title: record.title,
      provider: record.provider,
      type: record.type,
      status: record.status,
      hours: record.hours,
    };
    const newValue = {
      title: updated.title,
      provider: updated.provider,
      type: updated.type,
      status: updated.status,
      hours: updated.hours,
    };

    // Audit logging
    await audit(pool, {
      sql: `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      params: [
        updated.emp_id,
        'TRAINING_UPDATED',
        'training_record',
        trainingId,
        JSON.stringify(oldValue),
        JSON.stringify(newValue),
        user.emp_id,
      ],
    });

    return updated;
  }

  async function listPromotionRequirements() {
    const result = await pool.query(`
      SELECT
        pr.*,
        fp.id as from_position_id,
        fp.title as from_position_title,
        fp.department as from_position_department,
        fsg.grade as from_grade,
        fsg.step as from_step,
        fsg.monthly_salary as from_salary,
        tp.id as to_position_id,
        tp.title as to_position_title,
        tp.department as to_position_department,
        tsg.grade as to_grade,
        tsg.step as to_step,
        tsg.monthly_salary as to_salary,
        (tsg.monthly_salary - fsg.monthly_salary) as salary_increase
      FROM promotion_requirements pr
      LEFT JOIN positions fp ON pr.from_position_id = fp.id
      LEFT JOIN salary_grades fsg ON fp.salary_grade_id = fsg.id
      LEFT JOIN positions tp ON pr.to_position_id = tp.id
      LEFT JOIN salary_grades tsg ON tp.salary_grade_id = tsg.id
      ORDER BY pr.created_at DESC
    `);
    return result.rows;
  }

  async function createPromotionRequirement(data = {}) {
    const {
      req_id, target_position, from_position, min_years_service, min_training_hours,
      required_certifications, min_performance_rating, education, eligibility,
    } = data;
    const result = await pool.query(
      `INSERT INTO promotion_requirements (req_id, target_position, from_position, min_years_service, min_training_hours, required_certifications, min_performance_rating, education, eligibility)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [req_id, target_position, from_position, min_years_service, min_training_hours,
        JSON.stringify(required_certifications), min_performance_rating, education, eligibility]
    );
    return result.rows[0];
  }

  return { listRecords, createRecord, updateRecord, listPromotionRequirements, createPromotionRequirement };
}

function createError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createTrainingService, TRAINING_VIEW_ALL_ROLES, TRAINING_MANAGE_ROLES };
