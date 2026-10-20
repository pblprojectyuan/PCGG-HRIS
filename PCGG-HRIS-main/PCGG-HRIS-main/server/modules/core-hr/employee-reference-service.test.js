const { createEmployeeReferenceService } = require('./employee-reference-service');

describe('Core HR employee reference service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createEmployeeReferenceService(pool);
  });

  describe('getStepIncrementReport', () => {
    test('returns audit rows with date filters applied', async () => {
      pool.query.mockResolvedValue({ rows: [{ id: 1 }] });

      await expect(service.getStepIncrementReport({ from: '2026-01-01', to: '2026-02-01' })).resolves.toEqual([{ id: 1 }]);
      expect(pool.query.mock.calls[0][0]).toContain('at.created_at >= $1');
      expect(pool.query.mock.calls[0][0]).toContain("at.created_at <= $2::date + interval '1 day'");
      expect(pool.query.mock.calls[0][1]).toEqual(['2026-01-01', '2026-02-01']);
    });

    test('falls back to a current-step snapshot when the audit query fails', async () => {
      pool.query
        .mockRejectedValueOnce(new Error('no audit'))
        .mockResolvedValueOnce({
          rows: [
            { emp_id: 'E1', first_name: 'A', last_name: 'B', department: 'D', step: 2, position_title: 'P', grade: 5, monthly_salary: '1000.5' },
            { emp_id: 'E2', step: 1, monthly_salary: null },
          ],
        });

      const rows = await service.getStepIncrementReport({});

      expect(rows[0]).toMatchObject({ emp_id: 'E1', current_step: 2, monthly_salary: 1000.5, note: expect.stringContaining('snapshot') });
      expect(rows[1].monthly_salary).toBeNull();
    });
  });

  describe('getNextIdentifiers', () => {
    test('finds the lowest unused number, uses the latest year and next biometric id', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ emp_id: 'PCGG-2023-001' }, { emp_id: 'PCGG-2023-003' }, { emp_id: 'PCGG-2024-004' }] })
        .mockResolvedValueOnce({ rows: [{ next_bio: '105' }] });

      await expect(service.getNextIdentifiers()).resolves.toEqual({ emp_id: 'PCGG-2024-002', biometric_id: 105 });
    });

    test('starts at 001 in the current year when none exist', async () => {
      pool.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ next_bio: 101 }] });

      const result = await service.getNextIdentifiers();

      expect(result.emp_id).toBe(`PCGG-${new Date().getFullYear()}-001`);
      expect(result.biometric_id).toBe(101);
    });
  });

  test('deduplicates and sorts PDS suggestions case-insensitively', async () => {
    pool.query.mockResolvedValue({
      rows: [
        { field: 'skills', value: 'Java' },
        { field: 'skills', value: ' java ' },
        { field: 'skills', value: 'Excel' },
        { field: 'skills', value: '  ' },
        { field: 'memberships', value: 'Union' },
      ],
    });

    await expect(service.getPdsSuggestions()).resolves.toEqual({
      skills: ['Excel', 'Java'],
      non_academic_distinctions: [],
      memberships: ['Union'],
    });
  });

  test('reads the stored PDS, or undefined for an unknown employee', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ pds: { a: 1 } }] }).mockResolvedValueOnce({ rows: [] });

    await expect(service.getStoredPds('E1')).resolves.toEqual({ a: 1 });
    await expect(service.getStoredPds('E2')).resolves.toBeUndefined();
  });
});
