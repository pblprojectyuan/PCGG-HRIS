const { createTrainingService } = require('./training-service');

describe('learning and development overview service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createTrainingService(pool);
  });

  test('reads entries from the employee PDS learning_development section', async () => {
    pool.query.mockResolvedValue({ rows: [{ emp_id: 'EMP-1', title: 'Safety', hours: 8 }] });

    const result = await service.listRecords({ emp_id: 'HR-1', role: 'HR Administrator' }, {});

    expect(result).toEqual([{ emp_id: 'EMP-1', title: 'Safety', hours: 8 }]);
    const sql = pool.query.mock.calls[0][0];
    expect(sql).toContain("e.pds->'learning_development'");
    expect(sql).not.toContain('training_records');
    expect(pool.query.mock.calls[0][1]).toEqual([]);
  });

  test('scopes non-privileged users to their own entries regardless of the emp_id filter', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await service.listRecords({ emp_id: 'EMP-1', role: 'Regular Employee' }, { emp_id: 'EMP-2' });

    expect(pool.query.mock.calls[0][0]).toContain('e.emp_id = $1');
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1']);
  });

  test('lets payroll view roles filter by employee ID', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await service.listRecords({ emp_id: 'PAY-1', role: 'Payroll Officer' }, { emp_id: 'EMP-2' });

    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-2']);
  });

  test('is read-only', () => {
    expect(Object.keys(service)).toEqual(['listRecords']);
  });

  test('rejects result sets above the safety ceiling', async () => {
    pool.query.mockResolvedValue({ rows: new Array(5001).fill({}) });

    await expect(service.listRecords({ emp_id: 'HR-1', role: 'HR Administrator' }, {}))
      .rejects.toMatchObject({ status: 413 });
  });
});
