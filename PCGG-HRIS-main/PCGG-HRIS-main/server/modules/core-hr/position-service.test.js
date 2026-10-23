const { createPositionService } = require('./position-service');

describe('Core HR position service (read-only)', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createPositionService(pool);
  });

  test('lists positions applying department, active and salary grade filters', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1 }] });

    await expect(service.list({ department: 'IT', active: 'false', salary_grade: '12' })).resolves.toEqual([{ id: 1 }]);

    expect(pool.query.mock.calls[0][0]).toContain('p.department = $1');
    expect(pool.query.mock.calls[0][0]).toContain('p.is_active = $2');
    expect(pool.query.mock.calls[0][0]).toContain('sg.grade = $3');
    expect(pool.query.mock.calls[0][1]).toEqual(['IT', false, 12]);
  });

  test('exposes only read operations', () => {
    expect(Object.keys(service)).toEqual(['list']);
  });
});
