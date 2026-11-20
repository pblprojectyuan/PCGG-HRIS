const { createEmployeeReferenceService } = require('./employee-reference-service');

describe('Core HR employee reference service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createEmployeeReferenceService(pool);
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
