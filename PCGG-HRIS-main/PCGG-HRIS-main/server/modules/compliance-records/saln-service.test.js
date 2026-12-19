const { createSalnService } = require('./saln-service');

const hr = { emp_id: 'HR-1', role: 'Super Administrator' };
const employee = { emp_id: 'EMP-1', role: 'Regular Employee' };

describe('compliance-records SALN service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createSalnService(pool);
  });

  test('listRecords applies filters and scopes non-HR users to themselves', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1 }] });

    await service.listRecords(employee, { emp_id: 'EMP-2', year: '2024', status: 'Pending' });

    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-2', 2024, 'Pending', 'EMP-1']);
    expect(pool.query.mock.calls[0][0]).toContain('sr.emp_id = $4');
  });

  test('listRecords does not scope HR users (only archived records are hidden)', async () => {
    pool.query.mockResolvedValue({ rows: [] });
    await service.listRecords(hr, {});
    expect(pool.query.mock.calls[0][0]).toContain('WHERE sr.archived_at IS NULL');
    expect(pool.query.mock.calls[0][0]).not.toContain('sr.emp_id =');
  });

  test('deleting a SALN record archives it; nothing is hard-deleted', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 3 }] });
    await service.deleteRecord(hr, 3);
    expect(pool.query.mock.calls[0][0]).toContain('UPDATE saln_records SET archived_at = NOW()');
    expect(pool.query.mock.calls[0][0]).not.toMatch(/DELETE FROM/);
  });

  test('getComplianceReport validates the year', async () => {
    await expect(service.getComplianceReport('abc')).rejects.toMatchObject({ status: 400, message: 'Invalid year parameter.' });

    pool.query.mockResolvedValue({ rows: [{ emp_id: 'E' }] });
    expect(await service.getComplianceReport('2024')).toEqual([{ emp_id: 'E' }]);
    expect(pool.query.mock.calls[0][1]).toEqual([2024]);
  });

  test('getRecord returns 404 and 403 for foreign non-HR access', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.getRecord(hr, 1)).rejects.toMatchObject({ status: 404, message: 'SALN record not found.' });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-2' }] });
    await expect(service.getRecord(employee, 1)).rejects.toMatchObject({ status: 403, message: 'Insufficient permissions.' });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-1' }] });
    expect(await service.getRecord(employee, 1)).toMatchObject({ id: 1 });
  });

  test('createRecord validates input, permissions and employee existence', async () => {
    await expect(service.createRecord(hr, { year: 2024 })).rejects.toMatchObject({ status: 400, message: 'emp_id is required.' });
    await expect(service.createRecord(hr, { emp_id: 'E' })).rejects.toMatchObject({ status: 400, message: 'year is required.' });
    await expect(service.createRecord(employee, { emp_id: 'EMP-2', year: 2024 })).rejects.toMatchObject({ status: 403 });

    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.createRecord(hr, { emp_id: 'E', year: 2024 })).rejects.toMatchObject({ status: 400, message: 'Employee not found.' });
  });

  test('createRecord inserts with defaults and audits; duplicate maps to 409', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ emp_id: 'EMP-1' }] })
      .mockResolvedValueOnce({ rows: [{ id: 3, emp_id: 'EMP-1', year: 2024 }] })
      .mockResolvedValueOnce({ rows: [] });

    const saln = await service.createRecord(employee, { emp_id: 'EMP-1', year: 2024 });

    expect(saln.id).toBe(3);
    expect(pool.query.mock.calls[1][1]).toEqual(['EMP-1', 2024, null, '{}', '{}', null, '[]', '[]', '[]', null, null]);
    expect(pool.query.mock.calls[2][1][1]).toBe('SALN_CREATED');

    pool.query.mockReset();
    pool.query
      .mockResolvedValueOnce({ rows: [{ emp_id: 'EMP-1' }] })
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505' }));
    await expect(service.createRecord(employee, { emp_id: 'EMP-1', year: 2024 })).rejects.toMatchObject({
      status: 409,
      message: 'A SALN record for this employee and year already exists.',
    });
  });

  test('updateRecord blocks non-HR on locked records and HR-only statuses', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.updateRecord(hr, 1, {})).rejects.toMatchObject({ status: 404 });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-2', status: 'Pending' }] });
    await expect(service.updateRecord(employee, 1, {})).rejects.toMatchObject({ status: 403, message: 'Insufficient permissions.' });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-1', status: 'Approved' }] });
    await expect(service.updateRecord(employee, 1, {})).rejects.toMatchObject({
      status: 403,
      message: 'This SALN record is Approved and cannot be edited. Only HR can make changes at this stage.',
    });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-1', status: 'Pending' }] });
    await expect(service.updateRecord(employee, 1, { status: 'Approved' })).rejects.toMatchObject({
      status: 403,
      message: 'Insufficient permissions to set this status.',
    });
  });

  test('updateRecord lets HR review and records the audit entry', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-1', status: 'Submitted' }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-1', year: 2024, status: 'Approved' }] })
      .mockResolvedValueOnce({ rows: [] });

    const updated = await service.updateRecord(hr, 1, { status: 'Approved', assets: { a: 1 } });

    expect(updated.status).toBe('Approved');
    const params = pool.query.mock.calls[1][1];
    expect(params[2]).toBe('{"a":1}');
    expect(params[9]).toBe('Approved');
    expect(params[11]).toBe('HR-1');
    expect(JSON.parse(pool.query.mock.calls[2][1][4])).toMatchObject({ old_status: 'Submitted', new_status: 'Approved' });
  });

  test('deleteRecord returns 404 or audits the deletion', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.deleteRecord(hr, 1)).rejects.toMatchObject({ status: 404 });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'E', year: 2024 }] }).mockResolvedValueOnce({ rows: [] });
    await service.deleteRecord(hr, 1);
    expect(pool.query.mock.calls[2][1][1]).toBe('SALN_DELETED');
  });
});
