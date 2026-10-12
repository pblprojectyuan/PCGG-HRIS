const XLSX = require('xlsx');
const {
  parseDate,
  parseTime,
  determineStatus,
  createBiometricImportService,
} = require('./biometric-import-service');

describe('biometric import parsers', () => {
  test('parses supported date formats and Excel serial dates', () => {
    expect(parseDate('02/10/2026', XLSX)).toBe('2026-10-02');
    expect(parseDate('2026-10-02', XLSX)).toBe('2026-10-02');
    expect(parseDate(46297, XLSX)).toBe('2026-10-02');
    expect(parseDate('invalid', XLSX)).toBeNull();
  });

  test('parses clock strings and Excel fractional-day times', () => {
    expect(parseTime('8:05:59')).toBe('08:05');
    expect(parseTime(0.5)).toBe('12:00');
    expect(parseTime('invalid')).toBeNull();
    expect(parseTime('')).toBeNull();
  });

  test('uses the existing ten o’clock flexi cutoff', () => {
    expect(determineStatus(null)).toBe('Absent');
    expect(determineStatus('10:00')).toBe('Present');
    expect(determineStatus('10:01')).toBe('Late');
  });
});

describe('biometric import service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createBiometricImportService(pool, XLSX);
  });

  test('imports rows using biometric ID first and full-name fallback', async () => {
    pool.query.mockImplementation((sql) => {
      if (/FROM employees/.test(sql)) {
        return Promise.resolve({ rows: [
          { emp_id: 'EMP-1', first_name: 'Ada', last_name: 'Lovelace', biometric_id: 15 },
          { emp_id: 'EMP-2', first_name: 'John', last_name: 'Foo', biometric_id: null },
        ] });
      }
      if (/SELECT id FROM attendance/.test(sql)) return Promise.resolve({ rows: [] });
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    const rows = [
      ['Employee ID', 'First Name', 'Date', 'Weekday', 'Timetable', 'Clock In', 'Clock Out'],
      ['15', 'Different Name', '02/10/2026', 'Friday', 'Regular', '08:30:00', '17:00:00'],
      ['', 'John Foo', '02/10/2026', 'Friday', 'Regular', '10:05:00', '17:00:00'],
    ];

    const result = await service.importRows(rows, 'HR-1', 'attendance.xls');

    expect(result).toEqual({
      success: true,
      summary: {
        total_rows: 2,
        parsed: 2,
        inserted: 2,
        duplicates: 0,
        skipped: 0,
        errors: 0,
        unmapped: [],
      },
      skipped: [],
      errors: [],
    });
    const attendanceInserts = pool.query.mock.calls.filter(([sql]) => /INSERT INTO attendance/.test(sql));
    expect(attendanceInserts.map(([, params]) => params.slice(1))).toEqual([
      ['EMP-1', '2026-10-02', '08:30', '17:00', 'Present', 'ZKTeco Biometrics (Imported)'],
      ['EMP-2', '2026-10-02', '10:05', '17:00', 'Late', 'ZKTeco Biometrics (Imported)'],
    ]);
    expect(pool.query.mock.calls.at(-1)[1][1]).toBe('BIOMETRIC_IMPORT');
  });

  test('counts existing employee-day rows as duplicates', async () => {
    pool.query.mockImplementation((sql) => {
      if (/FROM employees/.test(sql)) {
        return Promise.resolve({ rows: [
          { emp_id: 'EMP-1', first_name: 'Ada', last_name: 'Lovelace', biometric_id: 15 },
        ] });
      }
      if (/SELECT id FROM attendance/.test(sql)) return Promise.resolve({ rows: [{ id: 20 }] });
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    const result = await service.importRows([
      ['Employee ID', 'First Name', 'Date', 'Weekday', 'Timetable', 'Clock In', 'Clock Out'],
      ['15', 'Ada', '02/10/2026', 'Friday', 'Regular', '08:30:00', '17:00:00'],
    ], 'HR-1', 'attendance.xls');

    expect(result.summary.duplicates).toBe(1);
    expect(result.summary.inserted).toBe(0);
    expect(pool.query.mock.calls.some(([sql]) => /INSERT INTO attendance/.test(sql))).toBe(false);
  });

  test('returns 400 payload with skipped and unmapped rows when nothing matches', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(service.importRows([
      ['Employee ID', 'First Name', 'Date', 'Weekday', 'Timetable', 'Clock In', 'Clock Out'],
      ['99', 'Unknown Person', '02/10/2026', 'Friday', 'Regular', '08:30:00', '17:00:00'],
      ['', '', '02/10/2026', 'Friday', 'Regular', '', ''],
    ], 'HR-1', 'attendance.xls')).rejects.toMatchObject({
      status: 400,
      payload: {
        error: 'No valid attendance rows could be parsed.',
        unmapped: ['Unknown Person (device ID: 99)'],
        skipped: expect.arrayContaining([
          expect.objectContaining({ reason: expect.stringContaining('No employee match') }),
          expect.objectContaining({ reason: 'No employee identifier' }),
        ]),
      },
    });
  });

  test('does not use ambiguous first-name matching', async () => {
    pool.query.mockResolvedValue({ rows: [
      { emp_id: 'EMP-1', first_name: 'Alex', last_name: 'One', biometric_id: null },
      { emp_id: 'EMP-2', first_name: 'Alex', last_name: 'Two', biometric_id: null },
    ] });

    await expect(service.importRows([
      ['Employee ID', 'First Name', 'Date', 'Weekday', 'Timetable', 'Clock In', 'Clock Out'],
      ['99', 'Alex', '02/10/2026', 'Friday', 'Regular', '08:30:00', '17:00:00'],
    ], 'HR-1', 'attendance.xls')).rejects.toMatchObject({ status: 400 });
  });

  test('returns a 400 error for a workbook without data rows', async () => {
    await expect(service.importRows([['Employee ID', 'Date']], 'HR-1', 'empty.xls'))
      .rejects.toMatchObject({
        status: 400,
        payload: { error: 'File appears to be empty or has no data rows.' },
      });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('parses a file buffer and builds the compatible XLSX template', async () => {
    pool.query.mockImplementation((sql) => {
      if (/FROM employees/.test(sql)) {
        return Promise.resolve({ rows: [
          { emp_id: 'EMP-1', first_name: 'Juan', last_name: 'Test', biometric_id: 1 },
        ] });
      }
      if (/SELECT id FROM attendance/.test(sql)) return Promise.resolve({ rows: [] });
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['Employee ID', 'First Name', 'Date', 'Weekday', 'Timetable', 'Clock In', 'Clock Out'],
      ['1', 'Juan', '02/10/2026', 'Friday', 'Regular', '08:30:00', '17:00:00'],
    ]), 'Attendance');
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });

    const result = await service.importBuffer(buffer, 'HR-1', 'attendance.xlsx');
    expect(result.summary.inserted).toBe(1);

    const template = XLSX.read(service.createTemplateBuffer(), { type: 'buffer' });
    expect(template.SheetNames).toContain('Attendance');
    expect(XLSX.utils.sheet_to_json(template.Sheets.Attendance, { header: 1 })[0][0]).toBe('Employee ID');
  });
});
