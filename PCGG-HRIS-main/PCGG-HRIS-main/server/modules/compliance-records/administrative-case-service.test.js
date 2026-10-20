const { createAdministrativeCaseService } = require('./administrative-case-service');

const user = { emp_id: 'HR-1', role: 'HR Administrator' };

describe('compliance-records administrative case service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createAdministrativeCaseService(pool);
  });

  test('listCases builds every filter in order', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1 }] });

    const rows = await service.listCases({ emp_id: 'E', status: 'Open', severity: 'Major', date_from: '2024-01-01', date_to: '2024-12-31' });

    expect(rows).toEqual([{ id: 1 }]);
    expect(pool.query.mock.calls[0][1]).toEqual(['E', 'Open', 'Major', '2024-01-01', '2024-12-31']);
    expect(pool.query.mock.calls[0][0]).toContain('ac.filed_date <= $5');
  });

  test('listCases without filters has no WHERE clause', async () => {
    pool.query.mockResolvedValue({ rows: [] });
    await service.listCases();
    expect(pool.query.mock.calls[0][0]).not.toContain('WHERE');
  });

  test('getCase returns the case or a 404', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }] });
    expect(await service.getCase(1)).toEqual({ id: 1 });

    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.getCase(2)).rejects.toMatchObject({ status: 404, message: 'Administrative case not found.' });
  });

  test('createCase generates the case number, applies defaults and audits', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ case_number: 'CASE-2025-0001' }] })
      .mockResolvedValueOnce({ rows: [{ id: 7, case_number: 'CASE-2025-0001', emp_id: 'E', case_type: 'AWOL', severity: 'Minor', status: 'Under Investigation' }] })
      .mockResolvedValueOnce({ rows: [] });

    const created = await service.createCase(user, { emp_id: 'E', case_type: 'AWOL', filed_date: '2025-01-01' });

    expect(created.id).toBe(7);
    expect(pool.query.mock.calls[1][1]).toEqual(['CASE-2025-0001', 'E', 'AWOL', 'Minor', '2025-01-01', null, null, 'Under Investigation', null, null, null, null, '[]']);
    expect(pool.query.mock.calls[2][1][1]).toBe('CASE_CREATED');
    expect(pool.query.mock.calls[2][1][5]).toBe('HR-1');
  });

  test('updateCase requires resolution details when resolving', async () => {
    await expect(service.updateCase(user, 1, { status: 'Resolved' })).rejects.toMatchObject({
      status: 400,
      message: 'Resolution text and date are required when status is Resolved.',
    });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('updateCase returns 404 for unknown cases', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.updateCase(user, 1, {})).rejects.toMatchObject({ status: 404 });
  });

  test('updateCase updates, serialises documents and audits status change', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, status: 'Under Investigation' }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, case_number: 'C', emp_id: 'E', status: 'Resolved', severity: 'Minor' }] })
      .mockResolvedValueOnce({ rows: [] });

    const updated = await service.updateCase(user, 1, { status: 'Resolved', resolution: 'r', resolution_date: '2025-02-01', documents: [{ n: 1 }] });

    expect(updated.status).toBe('Resolved');
    expect(pool.query.mock.calls[1][1][11]).toBe('[{"n":1}]');
    expect(JSON.parse(pool.query.mock.calls[2][1][4])).toMatchObject({ old_status: 'Under Investigation', new_status: 'Resolved' });
  });

  test('deleteCase returns 404 or audits the deletion', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.deleteCase(user, 1)).rejects.toMatchObject({ status: 404 });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, case_number: 'C' }] }).mockResolvedValueOnce({ rows: [] });
    await service.deleteCase(user, 1);
    expect(pool.query.mock.calls[2][1][1]).toBe('CASE_DELETED');
  });
});
