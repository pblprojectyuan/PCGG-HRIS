function createEmployeeDeploymentService(pool, resolveDeployment) {
  async function update(input = {}) {
    const { emp_id } = input;
    if (!emp_id) throw createError('emp_id is required.');
    if (!input.deployed_division_id && !input.deployed_department_id) {
      throw createError('A deployed division or department is required.');
    }

    const deployment = await resolveDeployment(input, pool);
    const { rows } = await pool.query(`
      UPDATE employees SET
        deployed_department_id = $2,
        deployed_division_id   = $3,
        deployed_sub_unit_id   = $4,
        department = (SELECT name FROM departments WHERE id = $2 AND archived_at IS NULL),
        updated_at             = NOW()
      WHERE emp_id = $1
      RETURNING emp_id, first_name, last_name, deployed_department_id,
                deployed_division_id, deployed_sub_unit_id, is_detached_deployment
    `, [emp_id, deployment.department_id, deployment.division_id, deployment.sub_unit_id || null]);

    if (!rows.length) return null;
    return { message: 'Deployment updated.', employee: rows[0] };
  }

  return { update };
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createEmployeeDeploymentService };
