const { parseAttendanceCsv, createAttendanceCsvService } = require('./attendance-csv-service');

const header = 'emp_id,date,time_in,time_out,status,remarks\n';

test('parses attendance and absent rows including quoted remarks', () => {
  const rows = parseAttendanceCsv(header +
    'E1,2026-10-01,08:00,17:00,Present,"Office, onsite"\n' +
    'E2,2026-10-01,,,Absent,');
  expect(rows).toEqual([
    { emp_id: 'E1', date: '2026-10-01', time_in: '08:00', time_out: '17:00', status: 'Present', remarks: 'Office, onsite' },
    { emp_id: 'E2', date: '2026-10-01', time_in: null, time_out: null, status: 'Absent', remarks: '' },
  ]);
});

test.each([
  'E1,2026-02-30,,,Absent,',
  'E1,2026-10-01,08:00,,Present,',
  'E1,2026-10-01,08:00,17:00,Absent,',
  'E1,2026-10-01,08:00,08:00:00,Present,',
  'E1,2026-10-01,,,Absent,\nE1,2026-10-01,,,Absent,',
])('rejects invalid or duplicate attendance rows', row => {
  expect(() => parseAttendanceCsv(header + row)).toThrow();
});

test('rolls back the entire import if a date already has attendance', async () => {
  const client = { query: jest.fn(), release: jest.fn() };
  client.query.mockImplementation(sql => {
    if (/JOIN attendance/.test(sql)) return Promise.resolve({ rows: [{ emp_id: 'E1', date: '2026-10-01' }] });
    return Promise.resolve({ rows: [] });
  });
  const service = createAttendanceCsvService({ connect: jest.fn().mockResolvedValue(client) });
  await expect(service.importCsv(header + 'E1,2026-10-01,,,Absent,', 'HR-1'))
    .rejects.toThrow('Attendance already exists');
  expect(client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
  expect(client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(false);
  expect(client.release).toHaveBeenCalled();
});

test('imports attendance and absence records atomically into the payroll attendance table', async () => {
  const client = { query: jest.fn().mockResolvedValue({ rows: [] }), release: jest.fn() };
  const service = createAttendanceCsvService({ connect: jest.fn().mockResolvedValue(client) });
  await expect(service.importCsv(header +
    'E1,2026-10-01,08:00,17:00,Present,Onsite\nE1,2026-10-02,,,Absent,', 'HR-1'))
    .resolves.toEqual({ imported: 2 });
  const insert = client.query.mock.calls.find(([sql]) => sql.includes('INSERT INTO attendance'));
  expect(JSON.parse(insert[1][0])).toEqual([
    expect.objectContaining({ emp_id: 'E1', date: '2026-10-01', status: 'Present', time_in: '08:00', time_out: '17:00', remarks: 'Onsite' }),
    expect.objectContaining({ emp_id: 'E1', date: '2026-10-02', status: 'Absent', time_in: null, time_out: null }),
  ]);
  expect(client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(true);
});
