const { createEmploymentHistoryService } = require('./employment-history-service');

describe('Core HR employment history service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createEmploymentHistoryService(pool);
  });

  test('HR can list any employee history', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1 }] });

    const rows = await service.listByEmployee({ role: 'HR Administrator', emp_id: 'HR-1' }, 'EMP-1');

    expect(rows).toEqual([{ id: 1 }]);
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1']);
  });

  test('employees can list their own history', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(service.listByEmployee({ role: 'Employee', emp_id: 'EMP-1' }, 'EMP-1')).resolves.toEqual([]);
  });

  test('employees cannot read another employee history', async () => {
    await expect(service.listByEmployee({ role: 'Employee', emp_id: 'EMP-1' }, 'EMP-2'))
      .rejects.toMatchObject({ status: 403, message: 'Access denied.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('creates an entry serialising JSON values and recording the author', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 9 }] });

    const row = await service.create({ emp_id: 'HR-1' }, {
      emp_id: 'EMP-1',
      change_type: 'Promotion',
      old_value: { a: 1 },
      new_value: { b: 2 },
      effective_date: '2026-01-01',
      notes: 'n',
    });

    expect(row).toEqual({ id: 9 });
    expect(pool.query.mock.calls[0][1]).toEqual([
      'EMP-1', 'Promotion', '{"a":1}', '{"b":2}', '2026-01-01', 'n', 'HR-1',
    ]);
  });

  test('defaults optional fields on create', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 9 }] });

    await service.create({ emp_id: 'HR-1' }, { emp_id: 'EMP-1', change_type: 'Note', new_value: 'x' });

    const params = pool.query.mock.calls[0][1];
    expect(params[2]).toBeNull();
    expect(params[3]).toBe('"x"');
    expect(params[4]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(params[5]).toBeNull();
  });
});
