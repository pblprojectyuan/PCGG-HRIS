function createPlantillaService(pool) {
  async function validate(item, db = pool) {
    const fail = message => { throw createError(message, 400); };
    if (!item.item_number?.trim() || !item.position_title?.trim()) fail('Item number and position title are required.');
    if (!Number.isInteger(Number(item.salary_grade)) || Number(item.salary_grade) < 1 || Number(item.salary_grade) > 33) fail('Salary grade must be an integer between 1 and 33.');
    if (!['PERMANENT', 'CO-TERMINUS', 'CONTRACTUAL', 'CASUAL'].includes(item.appointment_status)) fail('Invalid appointment status.');
    for (const key of ['plantilla_department_id', 'plantilla_division_id', 'plantilla_sub_unit_id']) {
      if (item[key] != null && (!Number.isSafeInteger(Number(item[key])) || Number(item[key]) <= 0)) fail('Invalid organization id.');
    }
    const dept = await db.query('SELECT id FROM departments WHERE id=$1 AND is_active AND archived_at IS NULL', [item.plantilla_department_id]);
    if (!dept.rows.length) fail('Select an active department.');
    if (item.plantilla_division_id != null) {
      const div = await db.query('SELECT id FROM divisions WHERE id=$1 AND department_id=$2 AND is_active AND archived_at IS NULL', [item.plantilla_division_id, item.plantilla_department_id]);
      if (!div.rows.length) fail('Division does not belong to the selected department.');
    }
    if (item.plantilla_sub_unit_id != null) {
      const sub = await db.query('SELECT id FROM sub_units WHERE id=$1 AND department_id=$2 AND division_id IS NOT DISTINCT FROM $3::integer AND is_active', [item.plantilla_sub_unit_id, item.plantilla_department_id, item.plantilla_division_id ?? null]);
      if (!sub.rows.length) fail('Sub unit does not belong to the selected office.');
    }
  }

  async function create(input) {
    const {
      item_number, item_code, position_title, salary_grade,
      appointment_status, plantilla_department_id, plantilla_division_id,
      plantilla_sub_unit_id,
    } = input;
    if (!item_number || !position_title) throw createError('item_number and position_title are required.');
    await validate({ ...input, appointment_status: appointment_status || 'PERMANENT' });
    const sg = Number(salary_grade);
    if (isNaN(sg) || sg < 1 || sg > 33) throw createError('salary_grade must be between 1 and 33.');
    if (!plantilla_department_id) throw createError('plantilla_department_id is required.');

    try {
      const { rows } = await pool.query(`
      INSERT INTO plantilla_positions
        (item_number, item_code, position_title, salary_grade, appointment_status,
         plantilla_department_id, plantilla_division_id, plantilla_sub_unit_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *
    `, [item_number, item_code || null, position_title, sg,
        appointment_status || 'PERMANENT', plantilla_department_id,
        plantilla_division_id || null, plantilla_sub_unit_id || null]);
      return rows[0];
    } catch (error) {
      if (error.code === '23505') {
        throw createError(error.constraint === 'uq_plantilla_item_code'
          ? 'A plantilla item with that item code already exists.'
          : 'An uncoded plantilla item with that item number already exists.', 409);
      }
      throw error;
    }
  }

  async function update(id, input) {
    if (input.occupancy_status !== undefined) {
      throw createError('Occupancy is derived from employee assignments. Use assign or vacate.');
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const current = await client.query('SELECT * FROM plantilla_positions WHERE id=$1 AND archived_at IS NULL FOR UPDATE', [id]);
      if (!current.rows.length) {
        await client.query('ROLLBACK');
        return null;
      }
      const fields = ['item_number', 'item_code', 'position_title', 'salary_grade', 'appointment_status', 'plantilla_department_id', 'plantilla_division_id', 'plantilla_sub_unit_id', 'is_active'];
      const item = { ...current.rows[0] };
      for (const field of fields) if (input[field] !== undefined) item[field] = input[field];
      await validate(item, client);
      const { rows } = await client.query(`UPDATE plantilla_positions SET ${fields.map((f, i) => `${f}=$${i + 1}`).join(', ')}, updated_at=NOW() WHERE id=$10 RETURNING *`, [...fields.map(f => item[f]), id]);
      await client.query('COMMIT');
      return rows[0];
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Plantilla update rollback error:', rollbackError.message);
      }
      if (!err.status) {
        err.status = err.code === '23505' ? 409 : ['23503', '23514', '22P02'].includes(err.code) ? 400 : 500;
        err.log = err.status === 500;
      }
      if (err.code === '23505') {
        err.message = err.constraint === 'uq_plantilla_item_code'
          ? 'A plantilla item with that item code already exists.'
          : 'An uncoded plantilla item with that item number already exists.';
      }
      throw err;
    } finally {
      client.release();
    }
  }

  // Records are archived, never hard-deleted (AGENTS.md §5).
  async function archive(id, performedBy) {
    const { rows } = await pool.query(
      'SELECT id, item_number, occupancy_status FROM plantilla_positions WHERE id = $1 AND archived_at IS NULL',
      [id]);
    const item = rows[0];
    if (!item) return null;
    if (item.occupancy_status === 'FILLED') {
      throw createError(`Plantilla item ${item.item_number} is FILLED. Vacate it before archiving.`, 409);
    }
    await pool.query(
      'UPDATE plantilla_positions SET archived_at = NOW(), archived_by = $2 WHERE id = $1',
      [id, performedBy]);
    return { message: `Plantilla item ${item.item_number} archived.` };
  }

  async function assign(id, empId) {
    if (!empId) throw createError('emp_id is required.');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const { rows: items } = await client.query(
        'SELECT * FROM plantilla_positions WHERE id = $1 AND archived_at IS NULL FOR UPDATE', [id]);
      const item = items[0];
      if (!item || !item.is_active) {
        throw createError('Active plantilla item not found.', 404);
      }
      if (item.occupancy_status === 'FILLED') {
        throw createError('This plantilla item is already filled.', 409);
      }

      const { rows: employees } = await client.query(
        'SELECT emp_id, plantilla_id, status FROM employees WHERE emp_id = $1 FOR UPDATE', [empId]);
      if (!employees.length) {
        throw createError('Employee not found.', 404);
      }
      if (String(employees[0].status).toUpperCase() === 'INACTIVE') {
        throw createError('Reactivate the employee before assigning a plantilla item.', 409);
      }
      if (employees[0].plantilla_id) {
        throw createError('Employee already occupies a plantilla item. Vacate it first.', 409);
      }

      await client.query(`
        UPDATE employees SET
          plantilla_id           = $1,
          official_department_id = $2,
          official_division_id   = $3,
          -- Default deployment to the official office when none is set yet
          deployed_department_id = COALESCE(deployed_department_id, $2),
          deployed_division_id   = CASE WHEN deployed_department_id IS NULL THEN $3 ELSE deployed_division_id END,
          updated_at             = NOW()
        WHERE emp_id = $4
      `, [item.id, item.plantilla_department_id, item.plantilla_division_id, empId]);
      await client.query(
        `UPDATE plantilla_positions SET occupancy_status = 'FILLED', updated_at = NOW() WHERE id = $1`,
        [item.id]);

      await client.query('COMMIT');
      return { message: 'Employee assigned to plantilla item.', plantilla_id: item.id, emp_id: empId };
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Plantilla assignment rollback error:', rollbackError.message);
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async function vacate(id) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        'UPDATE employees SET plantilla_id = NULL, official_department_id = NULL, official_division_id = NULL, updated_at = NOW() WHERE plantilla_id = $1 RETURNING emp_id',
        [id]);
      await client.query(
        `UPDATE plantilla_positions SET occupancy_status = 'VACANT', updated_at = NOW() WHERE id = $1 AND archived_at IS NULL`,
        [id]);
      await client.query('COMMIT');
      return { message: 'Plantilla item vacated.', vacated_emp_id: rows[0]?.emp_id || null };
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Plantilla vacate rollback error:', rollbackError.message);
      }
      throw err;
    } finally {
      client.release();
    }
  }

  return { validate, create, update, archive, assign, vacate };
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createPlantillaService };
