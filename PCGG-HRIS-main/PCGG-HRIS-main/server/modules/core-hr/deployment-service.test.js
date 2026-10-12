const { resolveDeployment } = require('./deployment-service');

describe('Core HR deployment resolver', () => {
  test('validates a department/division/sub-unit chain', async () => {
    const db = { query: jest.fn()
      .mockResolvedValueOnce({ rows: [{ id: 1 }] })
      .mockResolvedValueOnce({ rows: [{ id: 2, department_id: 1 }] })
      .mockResolvedValueOnce({ rows: [{ id: 3, department_id: 1, division_id: 2 }] }) };

    const result = await resolveDeployment({
      deployed_department_id: '1', deployed_division_id: '2', deployed_sub_unit_id: '3',
    }, db);

    expect(result).toEqual({ department_id: 1, division_id: 2, sub_unit_id: 3 });
    expect(db.query).toHaveBeenCalledTimes(3);
  });

  test('accepts an active department-level sub-unit when its parent department is selected', async () => {
    const db = { query: jest.fn()
      .mockResolvedValueOnce({ rows: [{ id: 1 }] })
      .mockResolvedValueOnce({ rows: [{ id: 3, department_id: 1, division_id: null }] }) };

    const result = await resolveDeployment({ deployed_department_id: '1', deployed_sub_unit_id: '3' }, db);

    expect(result).toEqual({ department_id: 1, division_id: null, sub_unit_id: 3 });
  });

  test('rejects invalid IDs and mismatched hierarchy', async () => {
    await expect(resolveDeployment({ deployed_department_id: '0' }, { query: jest.fn() }))
      .rejects.toMatchObject({ status: 400, message: 'Invalid organization id.' });

    const db = { query: jest.fn()
      .mockResolvedValueOnce({ rows: [{ id: 1 }] })
      .mockResolvedValueOnce({ rows: [{ id: 2, department_id: 4 }] }) };
    await expect(resolveDeployment({ deployed_department_id: 1, deployed_division_id: 2 }, db))
      .rejects.toMatchObject({ status: 400, message: 'Deployed division does not belong to the given department.' });
  });
});
