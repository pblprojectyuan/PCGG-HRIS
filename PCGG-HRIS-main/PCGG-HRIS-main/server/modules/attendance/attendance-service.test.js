const { createAttendanceService } = require('./attendance-service');

function makeWfh() {
  return {
    WFH_SOURCE: 'Web WFH (Friday)',
    assertCanClockIn: jest.fn(),
    assertCanClockOut: jest.fn(),
    getManilaTimeString: jest.fn(),
    getCurrentShift: jest.fn(),
    determineStatus: jest.fn(),
    getTodayAttendance: jest.fn(),
    getWfhTodayStatus: jest.fn(),
  };
}

describe('attendance service', () => {
  let pool;
  let client;
  let wfh;
  let service;

  beforeEach(() => {
    client = { query: jest.fn(), release: jest.fn() };
    pool = { query: jest.fn(), connect: jest.fn().mockResolvedValue(client) };
    wfh = makeWfh();
    service = createAttendanceService(pool, wfh);
  });

  test('lists a regular employee only their own attendance with requested filters', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1, emp_id: 'EMP-1' }] });

    const result = await service.listAttendance(
      { emp_id: 'EMP-1', role: 'Regular Employee' },
      { emp_id: 'EMP-1', month: '2026-10', date: '2026-10-02' }
    );

    expect(result).toEqual([{ id: 1, emp_id: 'EMP-1' }]);
    expect(pool.query.mock.calls[0][0]).toContain('a.emp_id = $1');
    expect(pool.query.mock.calls[0][0]).toContain("a.date >= $3::date AND a.date < ($3::date + INTERVAL '1 month')");
    expect(pool.query.mock.calls[0][0]).not.toMatch(/TO_CHAR\(a\.date/);
    expect(pool.query.mock.calls[0][0]).toContain('a.date = $4');
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1', 'EMP-1', '2026-10-01', '2026-10-02']);
  });

  test.each([5000, 5001])('bounds open-ended attendance at 5000 rows (%i)', async count => {
    const rows = Array.from({ length: count }, () => ({ id: 1 }));
    pool.query.mockResolvedValue({ rows });
    const result = service.listAttendance({ emp_id: 'HR-1', role: 'HR Administrator' });
    if (count === 5000) await expect(result).resolves.toBe(rows);
    else await expect(result).rejects.toMatchObject({ status: 413, code: 'RESOURCE_LIMIT' });
    expect(pool.query.mock.calls[0][0]).toMatch(/LIMIT 5001$/);
  });

  test.each([
    [{ month: '2026-10' }],
    [{ from: '2026-10-01', to: '2026-10-31' }],
    [{ date: '2026-10-02' }],
  ])('allows 20000 rows for a date-bounded window %j', async filters => {
    const rows = Array.from({ length: 20001 }, () => ({ id: 1 }));
    pool.query.mockResolvedValue({ rows });
    await expect(service.listAttendance({ emp_id: 'HR-1', role: 'HR Administrator' }, filters))
      .rejects.toMatchObject({ status: 413, code: 'RESOURCE_LIMIT' });
    expect(pool.query.mock.calls[0][0]).toMatch(/LIMIT 20001$/);

    pool.query.mockResolvedValue({ rows: rows.slice(0, 20000) });
    await expect(service.listAttendance({ emp_id: 'HR-1', role: 'HR Administrator' }, filters))
      .resolves.toHaveLength(20000);
  });

  test('filters an inclusive from/to window with range predicates', async () => {
    pool.query.mockResolvedValue({ rows: [] });
    await service.listAttendance({ emp_id: 'HR-1', role: 'HR Administrator' }, { from: '2026-10-01', to: '2026-10-15' });
    expect(pool.query.mock.calls[0][0]).toContain('a.date BETWEEN $1::date AND $2::date');
    expect(pool.query.mock.calls[0][1]).toEqual(['2026-10-01', '2026-10-15']);
  });

  test.each([
    [{ month: '2026-13' }, 'month must be YYYY-MM.'],
    [{ month: "2026-10' OR 1=1 --" }, 'month must be YYYY-MM.'],
    [{ date: '02/10/2026' }, 'date must be YYYY-MM-DD.'],
    [{ from: '2026-10-01' }, 'from and to must be supplied together.'],
    [{ from: '2026-10-15', to: '2026-10-01' }, 'from must not be after to.'],
    [{ from: '2026-10-01', to: '2026-11-01' }, 'from/to may span at most 31 days.'],
  ])('rejects invalid filters %j', async (filters, message) => {
    await expect(service.listAttendance({ emp_id: 'HR-1', role: 'HR Administrator' }, filters))
      .rejects.toMatchObject({ status: 400, code: 'VALIDATION_FAILED', message });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('lists attendance months through index-backed month probes, scoped by role', async () => {
    pool.query.mockResolvedValue({ rows: [{ month: '2026-10' }, { month: '2026-09' }] });

    const months = await service.listMonths({ emp_id: 'EMP-1', role: 'Regular Employee' });

    expect(months).toEqual(['2026-10', '2026-09']);
    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toContain('generate_series(bounds.first_month, bounds.last_day');
    expect(sql).toContain('WHERE a.emp_id = $1');
    expect(sql).toContain('a.date >= m::date');
    expect(sql).toMatch(/ORDER BY m DESC$/);
    expect(params).toEqual(['EMP-1']);
  });

  test('scopes attendance months for supervisors and rejects foreign employee filters', async () => {
    pool.query.mockResolvedValue({ rows: [] });
    await service.listMonths({ emp_id: 'SUP-1', role: 'Department Supervisor', department: 'Finance' });
    expect(pool.query.mock.calls[0][0]).toContain('e.department = $1');
    expect(pool.query.mock.calls[0][1]).toEqual(['Finance']);

    await expect(service.listMonths({ emp_id: 'EMP-1', role: 'Regular Employee' }, { emp_id: 'EMP-2' }))
      .rejects.toMatchObject({ status: 403 });
  });

  test('rejects a regular employee requesting another employee record', async () => {
    await expect(service.listAttendance(
      { emp_id: 'EMP-1', role: 'Regular Employee' },
      { emp_id: 'EMP-2' }
    )).rejects.toMatchObject({ status: 403, message: 'Access denied.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('scopes department supervisors to their department', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await service.listAttendance(
      { emp_id: 'SUP-1', role: 'Department Supervisor', department: 'Finance' },
      { month: '2026-10' }
    );

    expect(pool.query.mock.calls[0][0]).toContain('e.department = $1');
    expect(pool.query.mock.calls[0][1]).toEqual(['Finance', '2026-10-01']);
  });

  test('clocks in through the WFH policy and persists/audits the record', async () => {
    const now = new Date('2026-10-02T00:10:00.000Z');
    wfh.assertCanClockIn.mockResolvedValue({ date: '2026-10-02' });
    wfh.getManilaTimeString.mockReturnValue('08:10');
    wfh.getCurrentShift.mockResolvedValue({ shift_type: 'REGULAR', time_in: '08:00' });
    wfh.determineStatus.mockReturnValue('Present');
    wfh.getTodayAttendance.mockResolvedValue(null);
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 5, emp_id: 'EMP-1' }] })
      .mockResolvedValueOnce({ rows: [] });
    wfh.getWfhTodayStatus.mockResolvedValue({ date: '2026-10-02', canClockOut: true });

    const result = await service.clockIn('EMP-1', now);

    expect(wfh.assertCanClockIn).toHaveBeenCalledWith('EMP-1', now);
    expect(pool.query.mock.calls[0][0]).toContain('INSERT INTO attendance');
    expect(pool.query.mock.calls[0][1].slice(1)).toEqual([
      'EMP-1', '2026-10-02', '08:10', 'Present', 'Web WFH (Friday)',
    ]);
    expect(pool.query.mock.calls[1][0]).toContain('INSERT INTO audit_trail');
    expect(result).toEqual({ date: '2026-10-02', canClockOut: true, record: { id: 5, emp_id: 'EMP-1' } });
  });

  test('clocks out the policy-approved WFH record', async () => {
    const now = new Date('2026-10-02T09:00:00.000Z');
    wfh.assertCanClockOut.mockResolvedValue({ date: '2026-10-02', record: { id: 5 } });
    wfh.getManilaTimeString.mockReturnValue('17:00');
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 5, time_out: '17:00' }] })
      .mockResolvedValueOnce({ rows: [] });
    wfh.getWfhTodayStatus.mockResolvedValue({ date: '2026-10-02', canClockOut: false });

    const result = await service.clockOut('EMP-1', now);

    expect(pool.query.mock.calls[0][1]).toEqual(['17:00', 5]);
    expect(result.record).toEqual({ id: 5, time_out: '17:00' });
  });

  test('creates a manual record with the legacy source default and audit', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 8, emp_id: 'EMP-1', source: 'ZKTeco Biometrics' }] })
      .mockResolvedValueOnce({ rows: [] });

    const record = await service.createAttendance({
      emp_id: 'EMP-1', date: '2026-10-02', time_in: '08:00', time_out: '17:00', status: 'Present',
    }, 'HR-1');

    expect(pool.query.mock.calls[0][1].slice(1)).toEqual([
      'EMP-1', '2026-10-02', '08:00', '17:00', 'Present', 'ZKTeco Biometrics',
    ]);
    expect(pool.query.mock.calls[1][1][5]).toBe('HR-1');
    expect(record.id).toBe(8);
  });

  test('bulk archives attendance and corrections in one transaction', async () => {
    client.query.mockImplementation((sql) => {
      if (/SELECT id FROM attendance/.test(sql)) return Promise.resolve({ rows: [{ id: 2 }, { id: 3 }] });
      if (/UPDATE dtr_corrections SET archived_at/.test(sql)) return Promise.resolve({ rowCount: 1 });
      if (/UPDATE attendance SET archived_at/.test(sql)) return Promise.resolve({ rowCount: 2 });
      return Promise.resolve({ rowCount: 1, rows: [] });
    });

    const result = await service.bulkArchive({ month: '2026-10' }, 'HR-1');

    expect(client.query.mock.calls[0][0]).toBe('BEGIN');
    expect(client.query.mock.calls[1][0]).toContain("date >= $1::date AND date < ($1::date + INTERVAL '1 month')");
    expect(client.query.mock.calls[1][1]).toEqual(['2026-10-01']);
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE dtr_corrections SET archived_at'),
      [[2, 3], 'HR-1']
    );
    expect(client.query).toHaveBeenCalledWith('COMMIT');
    expect(result).toEqual({ archived: 2, dtr_corrections_archived: 1, date: undefined, month: '2026-10' });
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('bulk archive validates month/date before opening a transaction', async () => {
    await expect(service.bulkArchive({ month: '10-2026' }, 'HR-1')).rejects.toMatchObject({ status: 400 });
    await expect(service.bulkArchive({ date: '2026/10/01' }, 'HR-1')).rejects.toMatchObject({ status: 400 });
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test('single archive rolls back and returns null when record is missing', async () => {
    client.query.mockImplementation((sql) => {
      if (/UPDATE dtr_corrections SET archived_at/.test(sql)) return Promise.resolve({ rowCount: 0 });
      if (/UPDATE attendance SET archived_at/.test(sql)) return Promise.resolve({ rowCount: 0, rows: [] });
      return Promise.resolve({ rowCount: 1, rows: [] });
    });

    const result = await service.archiveAttendance('404', 'HR-1');

    expect(result).toBeNull();
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
