const { parseAttendanceCsv, createAttendanceCsvService } = require('./attendance-csv-service');

const header = 'emp_id,date,time_in,time_out\n';
const legacyHeader = 'emp_id,date,time_in,time_out,status,remarks\n';

test('derives present, late, and absent status from clock times', () => {
  const rows = parseAttendanceCsv(header +
    'E1,2026-10-01,08:00,17:00\n' +
    'E2,2026-10-01,,\n' +
    'E3,2026-10-01,10:01,17:00');
  expect(rows).toEqual([
    { emp_id: 'E1', date: '2026-10-01', time_in: '08:00', time_out: '17:00', status: 'Present', remarks: '' },
    { emp_id: 'E2', date: '2026-10-01', time_in: null, time_out: null, status: 'Absent', remarks: '' },
    { emp_id: 'E3', date: '2026-10-01', time_in: '10:01', time_out: '17:00', status: 'Late', remarks: '' },
  ]);
});

test('ignores a supplied legacy status and derives it from clock-in time', () => {
  const rows = parseAttendanceCsv(legacyHeader +
    'E1,2026-10-01,10:01,17:00,, "Office, onsite"');
  expect(rows).toEqual([
    { emp_id: 'E1', date: '2026-10-01', time_in: '10:01', time_out: '17:00', status: 'Late', remarks: 'Office, onsite' },
  ]);
});

test.each([
  'E1,2026-02-30,,',
  'E1,2026-10-01,08:00,',
  'E1,2026-10-01,08:00,08:00:00',
  'E1,2026-10-01,,17:00',
  'E1,2026-10-01,,\nE1,2026-10-01,,',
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
  await expect(service.importCsv(header + 'E1,2026-10-01,,', 'HR-1'))
    .rejects.toThrow('Attendance already exists');
  expect(client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
  expect(client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(false);
  expect(client.release).toHaveBeenCalled();
});

test('imports attendance and absence records atomically into the payroll attendance table', async () => {
  const client = { query: jest.fn().mockResolvedValue({ rows: [] }), release: jest.fn() };
  const service = createAttendanceCsvService({ connect: jest.fn().mockResolvedValue(client) });
  await expect(service.importCsv(header +
    'E1,2026-10-01,08:00,17:00\nE1,2026-10-02,,', 'HR-1'))
    .resolves.toEqual({ imported: 2 });
  const insert = client.query.mock.calls.find(([sql]) => sql.includes('INSERT INTO attendance'));
  expect(JSON.parse(insert[1][0])).toEqual([
    expect.objectContaining({ emp_id: 'E1', date: '2026-10-01', status: 'Present', time_in: '08:00', time_out: '17:00', remarks: '' }),
    expect.objectContaining({ emp_id: 'E1', date: '2026-10-02', status: 'Absent', time_in: null, time_out: null }),
  ]);
  expect(client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(true);
});
