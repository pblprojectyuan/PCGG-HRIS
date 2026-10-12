function createShiftTemplateService(pool) {
  async function list({ active_only } = {}) {
    let query = `
      SELECT *
      FROM shift_templates
      WHERE archived_at IS NULL
    `;

    if (active_only === 'true' || active_only === '1') {
      query += ' AND is_active = true';
    }

    query += ' ORDER BY shift_name ASC';

    const result = await pool.query(query, []);
    return result.rows;
  }

  async function create(input, performedBy) {
    const {
      shift_name,
      shift_code,
      time_in,
      time_out,
      break_duration,
      is_active,
      shift_type,
      flexi_window_start,
      required_hours,
    } = input;

    if (!shift_name) throw createError('shift_name is required.');
    if (!shift_code) throw createError('shift_code is required.');
    if (!time_in) throw createError('time_in is required.');
    if (!time_out) throw createError('time_out is required.');

    const resolvedType = shift_type === 'FLEXI' ? 'FLEXI' : 'FIXED';

    // For FIXED shifts, validate time_out > time_in
    if (resolvedType === 'FIXED' && time_out <= time_in) {
      throw createError('time_out must be after time_in.');
    }

    const result = await pool.query(
      `INSERT INTO shift_templates
         (shift_name, shift_code, time_in, time_out, break_duration, is_active,
          shift_type, flexi_window_start, required_hours)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        shift_name,
        shift_code,
        time_in,
        time_out,
        break_duration !== undefined ? break_duration : 60,
        is_active !== undefined ? is_active : true,
        resolvedType,
        flexi_window_start || null,
        required_hours !== undefined ? required_hours : 8,
      ]
    );

    const template = result.rows[0];

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          null,
          'SHIFT_TEMPLATE_CREATED',
          'shift_template',
          template.id.toString(),
          JSON.stringify({
            shift_name: template.shift_name,
            shift_code: template.shift_code,
            time_in: template.time_in,
            time_out: template.time_out,
          }),
          performedBy,
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    return template;
  }

  async function update(id, input, performedBy) {
    const {
      shift_name,
      shift_code,
      time_in,
      time_out,
      break_duration,
      is_active,
      shift_type,
      flexi_window_start,
      required_hours,
    } = input;

    // For FIXED shifts, validate time_out > time_in if both are provided
    const resolvedType = shift_type !== undefined
      ? (shift_type === 'FLEXI' ? 'FLEXI' : 'FIXED')
      : undefined;

    if (resolvedType === 'FIXED' && time_in !== undefined && time_out !== undefined) {
      if (time_out <= time_in) throw createError('time_out must be after time_in.');
    }

    const oldResult = await pool.query(
      'SELECT * FROM shift_templates WHERE id = $1 AND archived_at IS NULL',
      [id]
    );
    if (oldResult.rows.length === 0) return null;

    const oldTemplate = oldResult.rows[0];

    // If only one of time_in/time_out is provided, validate against the existing value
    // Only applies to FIXED shifts
    const effectiveType = resolvedType || oldTemplate.shift_type || 'FIXED';
    const effectiveTimeIn = time_in !== undefined ? time_in : oldTemplate.time_in;
    const effectiveTimeOut = time_out !== undefined ? time_out : oldTemplate.time_out;

    if (effectiveType === 'FIXED' && effectiveTimeOut <= effectiveTimeIn) {
      throw createError('time_out must be after time_in.');
    }

    const result = await pool.query(
      `UPDATE shift_templates
       SET shift_name          = COALESCE($2, shift_name),
           shift_code          = COALESCE($3, shift_code),
           time_in             = COALESCE($4, time_in),
           time_out            = COALESCE($5, time_out),
           break_duration      = COALESCE($6, break_duration),
           is_active           = COALESCE($7, is_active),
           shift_type          = COALESCE($8, shift_type),
           flexi_window_start  = COALESCE($9, flexi_window_start),
           required_hours      = COALESCE($10, required_hours),
           updated_at          = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        shift_name,
        shift_code,
        time_in,
        time_out,
        break_duration,
        is_active,
        resolvedType,
        flexi_window_start !== undefined ? flexi_window_start : undefined,
        required_hours,
      ]
    );

    const updatedTemplate = result.rows[0];

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          null,
          'SHIFT_TEMPLATE_UPDATED',
          'shift_template',
          updatedTemplate.id.toString(),
          JSON.stringify({
            shift_name: oldTemplate.shift_name,
            shift_code: oldTemplate.shift_code,
            time_in: oldTemplate.time_in,
            time_out: oldTemplate.time_out,
            is_active: oldTemplate.is_active,
          }),
          JSON.stringify({
            shift_name: updatedTemplate.shift_name,
            shift_code: updatedTemplate.shift_code,
            time_in: updatedTemplate.time_in,
            time_out: updatedTemplate.time_out,
            is_active: updatedTemplate.is_active,
          }),
          performedBy,
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    return updatedTemplate;
  }

  // Records are archived, never hard-deleted (AGENTS.md §5). Referencing
  // shift-change requests are archived too — they are stale once the
  // requested shift is gone, but still records.
  async function archive(id, performedBy) {
    // Check for existing employee assignments
    const assignmentCheck = await pool.query(
      'SELECT COUNT(*) AS count FROM employee_shifts WHERE shift_id = $1 AND archived_at IS NULL',
      [id]
    );

    if (parseInt(assignmentCheck.rows[0].count) > 0) {
      throw createError('Cannot archive shift template with existing employee assignments.');
    }

    // Check for shift change requests referencing this template
    const changeReqCheck = await pool.query(
      'SELECT COUNT(*) AS count FROM shift_change_requests WHERE requested_shift_id = $1 AND archived_at IS NULL',
      [id]
    );

    if (parseInt(changeReqCheck.rows[0].count) > 0) {
      // Archive the shift change requests that reference this template
      // (they are stale — the requested shift no longer exists)
      await pool.query(
        `UPDATE shift_change_requests SET archived_at = NOW(), archived_by = $2
         WHERE requested_shift_id = $1 AND archived_at IS NULL`,
        [id, performedBy]
      );
    }

    const result = await pool.query(
      `UPDATE shift_templates SET archived_at = NOW(), archived_by = $2
       WHERE id = $1 AND archived_at IS NULL RETURNING *`,
      [id, performedBy]
    );
    if (result.rows.length === 0) return null;

    const deletedTemplate = result.rows[0];

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          null,
          'SHIFT_TEMPLATE_ARCHIVED',
          'shift_template',
          deletedTemplate.id.toString(),
          JSON.stringify({
            shift_name: deletedTemplate.shift_name,
            shift_code: deletedTemplate.shift_code,
          }),
          performedBy,
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    return { message: 'Shift template archived successfully.' };
  }

  return { list, create, update, archive };
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createShiftTemplateService };
