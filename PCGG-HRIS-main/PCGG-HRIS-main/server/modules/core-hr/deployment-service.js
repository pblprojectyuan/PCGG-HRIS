// Validates a deployment target (department / division / optional sub unit)
// and derives any missing parent ids. Returns { department_id,
// division_id, sub_unit_id } or throws an Error with a `.status`.
async function resolveDeployment({ deployed_department_id, deployed_division_id, deployed_sub_unit_id }, db) {
  const toId = value => {
    if (value === '' || value == null) return null;
    const id = Number(value);
    if (!Number.isSafeInteger(id) || id <= 0) throw Object.assign(new Error('Invalid organization id.'), { status: 400 });
    return id;
  };
  let deptId = toId(deployed_department_id);
  let divId = toId(deployed_division_id);
  const subId = toId(deployed_sub_unit_id);
  if (deptId) {
    const { rows } = await db.query('SELECT id FROM departments WHERE id = $1 AND is_active AND archived_at IS NULL', [deptId]);
    if (!rows.length) throw Object.assign(new Error('Department does not exist or is inactive.'), { status: 400 });
  }

  if (divId) {
    const { rows: dv } = await db.query(
      'SELECT id, department_id FROM divisions WHERE id = $1 AND is_active AND archived_at IS NULL', [divId]);
    if (!dv.length) {
      const e = new Error('Deployed division does not exist.'); e.status = 400; throw e;
    }
    if (deptId && Number(deptId) !== dv[0].department_id) {
      const e = new Error('Deployed division does not belong to the given department.'); e.status = 400; throw e;
    }
    deptId = dv[0].department_id;
  }

  if (subId) {
    const { rows: sc } = await db.query(
      'SELECT id, department_id, division_id FROM sub_units WHERE id = $1 AND is_active', [subId]);
    if (!sc.length) {
      const e = new Error('Deployed sub unit does not exist.'); e.status = 400; throw e;
    }
    const s = sc[0];
    const parentOk = s.division_id
      ? Number(divId) === s.division_id
      : !divId && Number(deptId) === s.department_id;
    if (!parentOk) {
      const e = new Error('Sub unit does not belong to the chosen division/department.'); e.status = 400; throw e;
    }
    if (s.division_id) divId = s.division_id;
    deptId = s.department_id;
  }

  return { department_id: deptId, division_id: divId, sub_unit_id: subId };
}

module.exports = { resolveDeployment };
