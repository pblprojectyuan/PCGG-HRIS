const { createPlantillaService } = require('./plantilla-service');

function makeService({ queryImpl, clientQueryImpl } = {}) {
  const client = { query: jest.fn() };
  client.query.mockImplementation(clientQueryImpl || (() => Promise.resolve({ rows: [], rowCount: 1 })));
  client.release = jest.fn();
  const pool = {
    query: jest.fn().mockImplementation(queryImpl || (() => Promise.resolve({ rows: [{ id: 1 }], rowCount: 1 }))),
    connect: jest.fn().mockResolvedValue(client),
  };
  return { service: createPlantillaService(pool), pool, client };
}

const validItem = {
  item_number: '10-001',
  item_code: 'ITEM-1',
  position_title: 'Analyst',
  salary_grade: 10,
  appointment_status: 'PERMANENT',
  plantilla_department_id: 2,
  plantilla_division_id: 3,
  plantilla_sub_unit_id: 4,
};

describe('Core HR plantilla service', () => {
  test('reports a duplicate item code rather than blaming a repeated printed item number', async () => {
    const { service } = makeService({ queryImpl: sql => {
      if (/INSERT INTO plantilla_positions/.test(sql)) {
        return Promise.reject(Object.assign(new Error('duplicate'), { code: '23505', constraint: 'uq_plantilla_item_code' }));
      }
      return Promise.resolve({ rows: [{ id: 1 }] });
    } });
    await expect(service.create(validItem)).rejects.toMatchObject({
      status: 409, message: 'A plantilla item with that item code already exists.',
    });
  });
  test('validates required item fields and grade range', async () => {
    const { service, pool } = makeService();

    await expect(service.create({ ...validItem, item_number: '' }))
      .rejects.toMatchObject({ status: 400, message: 'item_number and position_title are required.' });
    await expect(service.create({ ...validItem, salary_grade: 34 }))
      .rejects.toMatchObject({ status: 400, message: 'Salary grade must be an integer between 1 and 33.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('validates active department, division parent and sub-unit parent', async () => {
    const { service } = makeService({ queryImpl: () => Promise.resolve({ rows: [] }) });

    await expect(service.create(validItem)).rejects.toMatchObject({
      status: 400, message: 'Select an active department.',
    });

    const divisionMismatch = makeService({ queryImpl: (sql) => {
      if (/FROM departments/.test(sql)) return Promise.resolve({ rows: [{ id: 2 }] });
      return Promise.resolve({ rows: [] });
    } });
    await expect(divisionMismatch.service.create(validItem)).rejects.toMatchObject({
      status: 400, message: 'Division does not belong to the selected department.',
    });

    const subUnitMismatch = makeService({ queryImpl: (sql) => {
      if (/FROM departments/.test(sql) || /FROM divisions/.test(sql)) return Promise.resolve({ rows: [{ id: 2 }] });
      return Promise.resolve({ rows: [] });
    } });
    await expect(subUnitMismatch.service.create(validItem)).rejects.toMatchObject({
      status: 400, message: 'Sub unit does not belong to the selected office.',
    });
  });

  test('creates a validated plantilla item', async () => {
    const created = { id: 7, ...validItem };
    const { service, pool } = makeService({ queryImpl: (sql) => {
      if (/INSERT INTO plantilla_positions/.test(sql)) return Promise.resolve({ rows: [created] });
      return Promise.resolve({ rows: [{ id: 1 }] });
    } });

    const result = await service.create(validItem);

    expect(result).toEqual(created);
    const insert = pool.query.mock.calls.find(([sql]) => /INSERT INTO plantilla_positions/.test(sql));
    expect(insert[1]).toEqual(['10-001', 'ITEM-1', 'Analyst', 10, 'PERMANENT', 2, 3, 4]);
  });

  test('updates a locked item and commits only after validation', async () => {
    const oldItem = { id: 7, ...validItem };
    const newItem = { ...oldItem, position_title: 'Senior Analyst' };
    const { service, client } = makeService({
      clientQueryImpl: (sql) => {
        if (/SELECT \* FROM plantilla_positions/.test(sql)) return Promise.resolve({ rows: [oldItem] });
        if (/UPDATE plantilla_positions/.test(sql)) return Promise.resolve({ rows: [newItem] });
        if (/FROM departments/.test(sql) || /FROM divisions/.test(sql) || /FROM sub_units/.test(sql)) {
          return Promise.resolve({ rows: [{ id: 1 }] });
        }
        return Promise.resolve({ rows: [], rowCount: 1 });
      },
    });

    const result = await service.update('7', { position_title: 'Senior Analyst' });

    expect(result.position_title).toBe('Senior Analyst');
    expect(client.query.mock.calls[0][0]).toBe('BEGIN');
    expect(client.query.mock.calls.some(([sql]) => /FOR UPDATE/.test(sql))).toBe(true);
    expect(client.query.mock.calls.at(-1)[0]).toBe('COMMIT');
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('rejects client attempts to change derived occupancy', async () => {
    const { service, pool } = makeService();

    await expect(service.update('7', { occupancy_status: 'VACANT' }))
      .rejects.toMatchObject({ status: 400, message: 'Occupancy is derived from employee assignments. Use assign or vacate.' });
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test('returns null for an item missing during update and rolls back', async () => {
    const { service, client } = makeService({
      clientQueryImpl: sql => sql === 'SELECT * FROM plantilla_positions WHERE id=$1 FOR UPDATE'
        ? Promise.resolve({ rows: [] })
        : Promise.resolve({ rows: [], rowCount: 1 }),
    });

    await expect(service.update('404', {})).resolves.toBeNull();
    expect(client.query.mock.calls.map(([sql]) => sql)).toEqual([
      'BEGIN', 'SELECT * FROM plantilla_positions WHERE id=$1 AND archived_at IS NULL FOR UPDATE', 'ROLLBACK',
    ]);
  });

  test('archives a vacant item and refuses to archive a filled item', async () => {
    const filled = makeService({ queryImpl: () => Promise.resolve({ rows: [{
      id: 7, item_number: '10-001', occupancy_status: 'FILLED',
    }] }) });
    await expect(filled.service.archive('7')).rejects.toMatchObject({ status: 409 });
    expect(filled.pool.query).toHaveBeenCalledTimes(1);

    const vacant = makeService({ queryImpl: sql => /SELECT id, item_number/.test(sql)
      ? Promise.resolve({ rows: [{ id: 7, item_number: '10-001', occupancy_status: 'VACANT' }] })
      : Promise.resolve({ rows: [] }) });
    await expect(vacant.service.archive('7')).resolves.toEqual({ message: 'Plantilla item 10-001 archived.' });
    expect(vacant.pool.query.mock.calls.some(([sql]) => /UPDATE plantilla_positions SET archived_at/.test(sql))).toBe(true);
  });

  test('assigns an active item to an eligible employee atomically', async () => {
    const { service, client } = makeService({
      clientQueryImpl: sql => {
        if (/SELECT \* FROM plantilla_positions/.test(sql)) {
          return Promise.resolve({ rows: [{
            id: 7, is_active: true, occupancy_status: 'VACANT',
            plantilla_department_id: 2, plantilla_division_id: 3,
          }] });
        }
        if (/SELECT emp_id, plantilla_id, status FROM employees/.test(sql)) {
          return Promise.resolve({ rows: [{ emp_id: 'EMP-1', plantilla_id: null, status: 'Active' }] });
        }
        return Promise.resolve({ rows: [], rowCount: 1 });
      },
    });

    const result = await service.assign('7', 'EMP-1');

    expect(result).toEqual({ message: 'Employee assigned to plantilla item.', plantilla_id: 7, emp_id: 'EMP-1' });
    expect(client.query.mock.calls.some(([sql]) => /UPDATE employees SET/.test(sql))).toBe(true);
    expect(client.query.mock.calls.at(-1)[0]).toBe('COMMIT');
  });

  test('rejects assignment when the employee is inactive and rolls back', async () => {
    const { service, client } = makeService({
      clientQueryImpl: sql => {
        if (/SELECT \* FROM plantilla_positions/.test(sql)) {
          return Promise.resolve({ rows: [{ id: 7, is_active: true, occupancy_status: 'VACANT' }] });
        }
        if (/SELECT emp_id, plantilla_id, status FROM employees/.test(sql)) {
          return Promise.resolve({ rows: [{ emp_id: 'EMP-1', plantilla_id: null, status: 'Inactive' }] });
        }
        return Promise.resolve({ rows: [], rowCount: 1 });
      },
    });

    await expect(service.assign('7', 'EMP-1')).rejects.toMatchObject({
      status: 409, message: 'Reactivate the employee before assigning a plantilla item.',
    });
    expect(client.query.mock.calls.filter(([sql]) => sql === 'ROLLBACK')).toHaveLength(1);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('vacates employee official assignment and returns the previous occupant', async () => {
    const { service, client } = makeService({
      clientQueryImpl: sql => /UPDATE employees SET plantilla_id = NULL/.test(sql)
        ? Promise.resolve({ rows: [{ emp_id: 'EMP-1' }] })
        : Promise.resolve({ rows: [], rowCount: 1 }),
    });

    await expect(service.vacate('7')).resolves.toEqual({ message: 'Plantilla item vacated.', vacated_emp_id: 'EMP-1' });
    expect(client.query.mock.calls.some(([sql]) => /occupancy_status = 'VACANT'/.test(sql))).toBe(true);
    expect(client.query.mock.calls.at(-1)[0]).toBe('COMMIT');
  });
});
