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

  test('listCases without filters only hides archived cases', async () => {
    pool.query.mockResolvedValue({ rows: [] });
    await service.listCases();
    expect(pool.query.mock.calls[0][0]).toContain('WHERE ac.archived_at IS NULL');
    expect(pool.query.mock.calls[0][1]).toEqual([]);
  });

  test('deleting a case archives it (records retention); nothing is hard-deleted', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ id: 7 }] });
    await service.deleteCase({ emp_id: 'HR-1' }, 7);
    const [sql, params] = pool.query.mock.calls[1];
    expect(sql).toContain('UPDATE administrative_cases SET archived_at = NOW()');
    expect(sql).not.toMatch(/DELETE FROM/);
    expect(params).toEqual([7, 'HR-1']);
  });

  test('case reads and writes exclude the reporter and named employees of linked reports', async () => {
    pool.query.mockResolvedValue({ rows: [] });
    await service.listCases({}, user);
    await expect(service.getCase(7, user)).rejects.toMatchObject({ status: 404 });
    await expect(service.updateCase(user, 7, {})).rejects.toMatchObject({ status: 404 });
    await expect(service.deleteCase(user, 7)).rejects.toMatchObject({ status: 404 });
    // The archive UPDATE runs only after the restriction check above it passed.
    for (const [sql, params] of pool.query.mock.calls.filter(([sql]) => !sql.includes('SET archived_at'))) {
      expect(sql).toContain('ir.filed_by');
      expect(sql).toContain('ANY(ir.subject_emp_ids)');
      expect(params).toContain('HR-1');
    }
  });

  test('getCase returns the case or a 404', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }] });
    expect(await service.getCase(1)).toEqual({ id: 1 });

    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.getCase(2)).rejects.toMatchObject({ status: 404, message: 'Administrative case not found.' });
  });

  const validCase = {
    emp_id: 'E',
    case_type: 'AWOL',
    severity: 'Minor',
    description: 'Absent without leave',
    status: 'Under Investigation',
  };
  const manilaDate = (offsetDays) => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000));

  test('createCase reuses an existing case type id, generates the case number and audits', async () => {
    const today = manilaDate(0);
    pool.query
      .mockResolvedValueOnce({ rows: [{ emp_id: 'E' }] })
      .mockResolvedValueOnce({ rows: [{ id: 3, name: 'AWOL' }] })
      .mockResolvedValueOnce({ rows: [{ case_number: 'CASE-2025-0001' }] })
      .mockResolvedValueOnce({ rows: [{ id: 7, case_number: 'CASE-2025-0001', emp_id: 'E', case_type: 'AWOL', severity: 'Minor', status: 'Under Investigation' }] })
      .mockResolvedValueOnce({ rows: [] });

    const created = await service.createCase(user, { ...validCase, case_type: '  awol ', filed_date: today });

    expect(created.id).toBe(7);
    expect(pool.query.mock.calls[1][1]).toEqual(['awol']);
    expect(pool.query.mock.calls[3][1]).toEqual(['CASE-2025-0001', 'E', 'AWOL', 3, 'Minor', today, null, 'Absent without leave', 'Under Investigation', null, null, null, null, '[]']);
    expect(pool.query.mock.calls[4][1][1]).toBe('CASE_CREATED');
    expect(pool.query.mock.calls[4][1][5]).toBe('HR-1');
  });

  test('createCase adds a case type that is not in the database yet', async () => {
    const future = manilaDate(5);
    pool.query
      .mockResolvedValueOnce({ rows: [{ emp_id: 'E' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 9, name: 'Tardiness Abuse' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ case_number: 'CASE-2025-0002' }] })
      .mockResolvedValueOnce({ rows: [{ id: 8 }] })
      .mockResolvedValueOnce({ rows: [] });

    await service.createCase(user, { ...validCase, case_type: 'Tardiness   Abuse', filed_date: future });

    expect(pool.query.mock.calls[2][0]).toContain('INSERT INTO administrative_case_types');
    expect(pool.query.mock.calls[2][1]).toEqual(['Tardiness Abuse', 'HR-1']);
    expect(pool.query.mock.calls[3][1][1]).toBe('CASE_TYPE_CREATED');
    expect(pool.query.mock.calls[5][1].slice(2, 4)).toEqual(['Tardiness Abuse', 9]);
  });

  test('createCase falls back to the existing type when a concurrent insert wins', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ emp_id: 'E' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 4, name: 'AWOL' }] })
      .mockResolvedValueOnce({ rows: [{ case_number: 'C' }] })
      .mockResolvedValueOnce({ rows: [{ id: 1 }] })
      .mockResolvedValueOnce({ rows: [] });

    await service.createCase(user, { ...validCase, filed_date: manilaDate(0) });

    expect(pool.query.mock.calls[5][1][3]).toBe(4);
  });

  test('createCase numbers from the highest issued case number, not a row count', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ emp_id: 'E' }] })
      .mockResolvedValueOnce({ rows: [{ id: 3, name: 'AWOL' }] })
      .mockResolvedValueOnce({ rows: [{ case_number: 'CASE-2026-0004' }] })
      .mockResolvedValueOnce({ rows: [{ id: 1 }] })
      .mockResolvedValueOnce({ rows: [] });

    await service.createCase(user, { ...validCase, filed_date: manilaDate(0) });

    const [sql, params] = pool.query.mock.calls[2];
    expect(sql).toContain('MAX(substring(case_number');
    expect(sql).not.toContain('COUNT(*)');
    expect(params).toEqual([manilaDate(0).slice(0, 4)]);
  });

  test('createCase retries with a fresh number after a case-number collision', async () => {
    const collision = Object.assign(new Error('duplicate'), {
      code: '23505',
      constraint: 'administrative_cases_case_number_key',
    });
    pool.query
      .mockResolvedValueOnce({ rows: [{ emp_id: 'E' }] })
      .mockResolvedValueOnce({ rows: [{ id: 3, name: 'AWOL' }] })
      .mockResolvedValueOnce({ rows: [{ case_number: 'CASE-2026-0002' }] })
      .mockRejectedValueOnce(collision)
      .mockResolvedValueOnce({ rows: [{ case_number: 'CASE-2026-0005' }] })
      .mockResolvedValueOnce({ rows: [{ id: 9, case_number: 'CASE-2026-0005' }] })
      .mockResolvedValueOnce({ rows: [] });

    const created = await service.createCase(user, { ...validCase, filed_date: manilaDate(0) });

    expect(created.case_number).toBe('CASE-2026-0005');
    expect(pool.query.mock.calls[5][1][0]).toBe('CASE-2026-0005');
  });

  test('createCase does not retry unrelated database errors', async () => {
    const failure = Object.assign(new Error('boom'), { code: '23503', constraint: 'other' });
    pool.query
      .mockResolvedValueOnce({ rows: [{ emp_id: 'E' }] })
      .mockResolvedValueOnce({ rows: [{ id: 3, name: 'AWOL' }] })
      .mockResolvedValueOnce({ rows: [{ case_number: 'CASE-2026-0002' }] })
      .mockRejectedValueOnce(failure);

    await expect(service.createCase(user, { ...validCase, filed_date: manilaDate(0) })).rejects.toBe(failure);
    expect(pool.query).toHaveBeenCalledTimes(4);
  });

  test.each([
    ['employee missing', { emp_id: '' }, /Employee must be selected/],
    ['case type missing', { case_type: '   ' }, /Case type is required/],
    ['case type too long', { case_type: 'x'.repeat(101) }, /100 characters or fewer/],
    ['severity missing', { severity: '' }, /Severity must be one of/],
    ['severity not in list', { severity: 'Critical' }, /Severity must be one of/],
    ['description missing', { description: '' }, /Description is required/],
    ['description whitespace only', { description: '   ' }, /Description is required/],
    ['status missing', { status: undefined }, /Status must be one of/],
    ['status not in list', { status: 'Open' }, /Status must be one of/],
    ['filed date missing', { filed_date: '' }, /Filed date is required/],
    ['filed date malformed', { filed_date: '2026-02-30' }, /Filed date must be a valid date/],
    ['filed date in the past', { filed_date: manilaDate(-1) }, /Filed date cannot be in the past/],
  ])('createCase rejects %s', async (_label, override, message) => {
    await expect(service.createCase(user, { ...validCase, filed_date: manilaDate(0), ...override }))
      .rejects.toMatchObject({ status: 400, message: expect.stringMatching(message) });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('createCase rejects an unknown employee before saving anything', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.createCase(user, { ...validCase, filed_date: manilaDate(0) }))
      .rejects.toMatchObject({ status: 400, message: 'Selected employee was not found.' });
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('listCaseTypes returns the known types', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, name: 'AWOL' }] });
    expect(await service.listCaseTypes()).toEqual([{ id: 1, name: 'AWOL' }]);
  });

  test('updateCase requires resolution details when resolving', async () => {
    await expect(service.updateCase(user, 1, { status: 'Resolved' })).rejects.toMatchObject({
      status: 400,
      message: 'Resolution text and date are required when status is Resolved.',
    });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('updateCase rejects invalid severity, status or blank description', async () => {
    await expect(service.updateCase(user, 1, { severity: 'Critical' })).rejects.toMatchObject({ status: 400 });
    await expect(service.updateCase(user, 1, { status: 'Open' })).rejects.toMatchObject({ status: 400 });
    await expect(service.updateCase(user, 1, { description: ' ' })).rejects.toMatchObject({ message: 'Description is required.' });
    await expect(service.updateCase(user, 1, { case_type: ' ' })).rejects.toMatchObject({ message: 'Case type is required.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('updateCase re-links case_type_id when the type changes', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, status: 'Under Investigation' }] })
      .mockResolvedValueOnce({ rows: [{ id: 5, name: 'Misconduct' }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, status: 'Under Investigation', severity: 'Minor' }] })
      .mockResolvedValueOnce({ rows: [] });

    await service.updateCase(user, 1, { case_type: 'misconduct' });

    const params = pool.query.mock.calls[2][1];
    expect(params[1]).toBe('Misconduct');
    expect(params[13]).toBe(5);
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
    pool.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
    await expect(service.deleteCase(user, 1)).rejects.toMatchObject({ status: 404 });

    pool.query.mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 1, case_number: 'C' }] }).mockResolvedValueOnce({ rows: [] });
    await service.deleteCase(user, 1);
    expect(pool.query.mock.calls[4][1][1]).toBe('CASE_DELETED');
  });
});
