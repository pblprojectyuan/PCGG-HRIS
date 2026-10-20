const PROMOTION_MANAGE_ROLES = ['Super Administrator', 'HR Administrator'];
const PROMOTION_LIST_ROLES = ['Super Administrator', 'HR Administrator', 'Payroll Officer'];

const POSITION_WITH_GRADE_SQL =
  'SELECT p.*, sg.grade FROM positions p JOIN salary_grades sg ON p.salary_grade_id = sg.id WHERE p.id = $1';

function createPromotionService(pool) {
  async function audit(values) {
    try {
      await pool.query(
        `INSERT INTO audit_trail (action, entity_type, entity_id, performed_by, details)
         VALUES ($1, $2, $3, $4, $5)`,
        values
      );
    } catch (auditErr) {
      console.error('Audit trail error:', auditErr);
    }
  }

  function gradeHierarchyError(fromGrade, toGrade) {
    return createError(
      `The target position must have a higher salary grade than the source position. Source position is SG ${fromGrade}, but target position is SG ${toGrade}. Please select a target position with a higher salary grade.`,
      400
    );
  }

  function duplicateTrackError(fromTitle, toTitle) {
    return createError(
      `A promotion track from "${fromTitle}" to "${toTitle}" already exists. Each position pair can only have one promotion track.`,
      409
    );
  }

  async function listTracks() {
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

  async function getTrack(id) {
    const result = await pool.query(`
      SELECT 
        pr.*,
        fp.id as from_position_id,
        fp.title as from_position_title,
        fp.department as from_position_department,
        fp.education_requirement as from_education,
        fp.eligibility_requirement as from_eligibility,
        fsg.grade as from_grade,
        fsg.step as from_step,
        fsg.monthly_salary as from_salary,
        tp.id as to_position_id,
        tp.title as to_position_title,
        tp.department as to_position_department,
        tp.education_requirement as to_education,
        tp.eligibility_requirement as to_eligibility,
        tsg.grade as to_grade,
        tsg.step as to_step,
        tsg.monthly_salary as to_salary,
        (tsg.monthly_salary - fsg.monthly_salary) as salary_increase
      FROM promotion_requirements pr
      LEFT JOIN positions fp ON pr.from_position_id = fp.id
      LEFT JOIN salary_grades fsg ON fp.salary_grade_id = fsg.id
      LEFT JOIN positions tp ON pr.to_position_id = tp.id
      LEFT JOIN salary_grades tsg ON tp.salary_grade_id = tsg.id
      WHERE pr.id = $1
    `, [id]);
    return result.rows[0] || null;
  }

  async function createTrack(user, data = {}) {
    const {
      from_position_id,
      to_position_id,
      min_years_service,
      min_training_hours,
      required_certifications,
      min_performance_rating,
      education,
      eligibility,
    } = data;

    const fromPosCheck = await pool.query(POSITION_WITH_GRADE_SQL, [from_position_id]);
    if (fromPosCheck.rows.length === 0) {
      throw createError(`The selected source position (ID: ${from_position_id}) does not exist. Please select a valid position from the list.`, 400);
    }

    const toPosCheck = await pool.query(POSITION_WITH_GRADE_SQL, [to_position_id]);
    if (toPosCheck.rows.length === 0) {
      throw createError(`The selected target position (ID: ${to_position_id}) does not exist. Please select a valid position from the list.`, 400);
    }

    const fromGrade = fromPosCheck.rows[0].grade;
    const toGrade = toPosCheck.rows[0].grade;
    if (toGrade <= fromGrade) throw gradeHierarchyError(fromGrade, toGrade);

    const duplicateCheck = await pool.query(
      'SELECT id FROM promotion_requirements WHERE from_position_id = $1 AND to_position_id = $2',
      [from_position_id, to_position_id]
    );
    if (duplicateCheck.rows.length > 0) {
      throw duplicateTrackError(fromPosCheck.rows[0].title, toPosCheck.rows[0].title);
    }

    // Generate unique req_id (max 20 chars)
    const req_id = `REQ${Date.now().toString().slice(-10)}`;

    const result = await pool.query(`
      INSERT INTO promotion_requirements (
        req_id, from_position_id, to_position_id, min_years_service, 
        min_training_hours, required_certifications, min_performance_rating,
        education, eligibility
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *
    `, [
      req_id,
      from_position_id,
      to_position_id,
      min_years_service || null,
      min_training_hours || null,
      required_certifications ? JSON.stringify(required_certifications) : null,
      min_performance_rating || null,
      education || null,
      eligibility || null,
    ]);

    await audit([
      'CREATE_PROMOTION_TRACK',
      'promotion_track',
      result.rows[0].id,
      user.emp_id,
      JSON.stringify({
        from_position: fromPosCheck.rows[0].title,
        to_position: toPosCheck.rows[0].title,
      }),
    ]);

    return result.rows[0];
  }

  async function updateTrack(user, id, data = {}) {
    const {
      from_position_id,
      to_position_id,
      min_years_service,
      min_training_hours,
      required_certifications,
      min_performance_rating,
      education,
      eligibility,
    } = data;

    const existingTrack = await pool.query('SELECT * FROM promotion_requirements WHERE id = $1', [id]);
    if (existingTrack.rows.length === 0) {
      throw createError('The promotion track you are trying to update does not exist. It may have been deleted.', 404);
    }

    // If positions are being changed, validate them
    if (from_position_id || to_position_id) {
      const finalFromPosId = from_position_id || existingTrack.rows[0].from_position_id;
      const finalToPosId = to_position_id || existingTrack.rows[0].to_position_id;

      const fromPosCheck = await pool.query(POSITION_WITH_GRADE_SQL, [finalFromPosId]);
      const toPosCheck = await pool.query(POSITION_WITH_GRADE_SQL, [finalToPosId]);

      if (fromPosCheck.rows.length === 0 || toPosCheck.rows.length === 0) {
        throw createError('One or both of the selected positions do not exist. Please select valid positions from the list.', 400);
      }

      const fromGrade = fromPosCheck.rows[0].grade;
      const toGrade = toPosCheck.rows[0].grade;
      if (toGrade <= fromGrade) throw gradeHierarchyError(fromGrade, toGrade);

      const duplicateCheck = await pool.query(
        'SELECT id FROM promotion_requirements WHERE from_position_id = $1 AND to_position_id = $2 AND id != $3',
        [finalFromPosId, finalToPosId, id]
      );
      if (duplicateCheck.rows.length > 0) {
        throw duplicateTrackError(fromPosCheck.rows[0].title, toPosCheck.rows[0].title);
      }
    }

    const result = await pool.query(`
      UPDATE promotion_requirements 
      SET from_position_id = COALESCE($2, from_position_id),
          to_position_id = COALESCE($3, to_position_id),
          min_years_service = COALESCE($4, min_years_service),
          min_training_hours = COALESCE($5, min_training_hours),
          required_certifications = COALESCE($6, required_certifications),
          min_performance_rating = COALESCE($7, min_performance_rating),
          education = COALESCE($8, education),
          eligibility = COALESCE($9, eligibility)
      WHERE id = $1
      RETURNING *
    `, [
      id,
      from_position_id,
      to_position_id,
      min_years_service,
      min_training_hours,
      required_certifications ? JSON.stringify(required_certifications) : null,
      min_performance_rating,
      education,
      eligibility,
    ]);

    await audit([
      'UPDATE_PROMOTION_TRACK',
      'promotion_track',
      id,
      user.emp_id,
      JSON.stringify({ updated_fields: Object.keys(data) }),
    ]);

    return result.rows[0];
  }

  // Hard delete retained unchanged from the original route (out of scope to convert to archive).
  async function removeTrack(user, id) {
    const trackCheck = await pool.query('SELECT * FROM promotion_requirements WHERE id = $1', [id]);
    if (trackCheck.rows.length === 0) {
      throw createError('The promotion track you are trying to delete does not exist. It may have already been deleted.', 404);
    }

    await pool.query('DELETE FROM promotion_requirements WHERE id = $1', [id]);

    await audit([
      'DELETE_PROMOTION_TRACK',
      'promotion_track',
      id,
      user.emp_id,
      JSON.stringify({ deleted_track_id: id }),
    ]);
  }

  async function listFromPosition(positionId) {
    const result = await pool.query(`
      SELECT 
        pr.*,
        tp.id as to_position_id,
        tp.title as to_position_title,
        tp.department as to_position_department,
        tsg.grade as to_grade,
        tsg.step as to_step,
        tsg.monthly_salary as to_salary,
        fp.title as from_position_title,
        fsg.monthly_salary as from_salary,
        (tsg.monthly_salary - fsg.monthly_salary) as salary_increase
      FROM promotion_requirements pr
      JOIN positions fp ON pr.from_position_id = fp.id
      JOIN salary_grades fsg ON fp.salary_grade_id = fsg.id
      JOIN positions tp ON pr.to_position_id = tp.id
      JOIN salary_grades tsg ON tp.salary_grade_id = tsg.id
      WHERE pr.from_position_id = $1
      ORDER BY tsg.grade ASC, tp.title ASC
    `, [positionId]);
    return result.rows;
  }

  return { listTracks, getTrack, createTrack, updateTrack, removeTrack, listFromPosition };
}

function createError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createPromotionService, PROMOTION_MANAGE_ROLES, PROMOTION_LIST_ROLES };
