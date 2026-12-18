const XLSX = require('xlsx');
const {
  parseDate,
  parseTime,
  determineStatus,
  normalizeName,
  parseBiometricId,
  createEmployeeMatcher,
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
        matched_by_biometric_id: 1,
        matched_by_name: 1,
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

describe('employee matching', () => {
  const employees = [
    { emp_id: 'EMP-1', first_name: 'Ada', last_name: 'Lovelace', biometric_id: 15 },
    { emp_id: 'EMP-2', first_name: 'John', last_name: 'Dela Cruz', biometric_id: null },
    { emp_id: 'EMP-3', first_name: 'Alex', last_name: 'One', biometric_id: 21 },
    { emp_id: 'EMP-4', first_name: 'Alex', last_name: 'Two', biometric_id: 22 },
    { emp_id: 'EMP-5', first_name: 'José', last_name: 'Ñuñez', biometric_id: 30 },
    { emp_id: 'EMP-6', first_name: 'Dup', last_name: 'One', biometric_id: 40 },
    { emp_id: 'EMP-7', first_name: 'Dup', last_name: 'Two', biometric_id: 40 },
    { emp_id: 'EMP-8', first_name: 'Sam', last_name: 'Same', biometric_id: null },
    { emp_id: 'EMP-9', first_name: 'Sam', last_name: 'Same', biometric_id: null },
  ];
  const resolve = createEmployeeMatcher(employees);

  describe('normalizers', () => {
    test('names ignore case, accents, punctuation and spacing', () => {
      expect(normalizeName('  Dela   Cruz,  JOHN ')).toBe('dela cruz john');
      expect(normalizeName('José Ñuñez')).toBe('jose nunez');
      expect(normalizeName(null)).toBe('');
    });

    test.each([[15, 15], ['15', 15], [' 015 ', 15], ['15.0', 15], [0, 0]])('biometric ID %p is %p', (input, expected) => {
      expect(parseBiometricId(input)).toBe(expected);
    });

    test.each(['', 'abc', '1.5', '-3', '12a', null, undefined])('%p is not a biometric ID', input => {
      expect(parseBiometricId(input)).toBeNull();
    });
  });

  describe('imported with only a biometric ID', () => {
    test('finds the identical biometric ID, whatever form the sheet stores it in', () => {
      for (const deviceId of ['15', '015', '15.0', ' 15 ']) {
        expect(resolve({ deviceId, name: '' })).toEqual({ empId: 'EMP-1', matchedBy: 'biometric_id' });
      }
    });

    test('an ID that is not in the system is reported, not guessed', () => {
      expect(resolve({ deviceId: '99', name: '' }).error).toBe(
        'No employee match for Biometric ID 99 — set the Biometric ID in the Employee Profile'
      );
    });

    test('a biometric ID shared by two employees is never guessed', () => {
      expect(resolve({ deviceId: '40', name: '' }).error).toContain('Biometric ID 40 is assigned to more than one employee (EMP-6, EMP-7)');
      expect(resolve({ deviceId: '40', name: 'Dup One' }).error).toContain('assigned to more than one employee');
    });

    test('a value that is not a whole number is rejected', () => {
      expect(resolve({ deviceId: 'ABC-1', name: '' }).error).toBe('Biometric ID "ABC-1" is not a whole number — no name was given to match by instead');
    });
  });

  describe('imported with the name', () => {
    test('finds the full name in either order, ignoring case, accents and punctuation', () => {
      for (const name of ['Ada Lovelace', 'ada  LOVELACE', 'Lovelace, Ada', 'lovelace ada']) {
        expect(resolve({ deviceId: '', name })).toEqual({ empId: 'EMP-1', matchedBy: 'name' });
      }
      expect(resolve({ deviceId: '', name: 'Jose Nunez' })).toEqual({ empId: 'EMP-5', matchedBy: 'name' });
      expect(resolve({ deviceId: '', name: 'Dela Cruz, John' })).toEqual({ empId: 'EMP-2', matchedBy: 'name' });
    });

    test('a first name alone matches only when exactly one employee has it', () => {
      expect(resolve({ deviceId: '', name: 'Ada' })).toEqual({ empId: 'EMP-1', matchedBy: 'name' });
      expect(resolve({ deviceId: '', name: 'Alex' }).error).toBe(
        'Name "Alex" matches more than one employee (EMP-3, EMP-4) — use the Biometric ID instead'
      );
    });

    test('two employees with the same full name are ambiguous, not last-one-wins', () => {
      expect(resolve({ deviceId: '', name: 'Sam Same' }).error).toContain('(EMP-8, EMP-9)');
    });

    test('a different surname is not a match', () => {
      expect(resolve({ deviceId: '', name: 'Ada Byron' }).error).toBe(
        'No employee match for name "Ada Byron" — check the spelling or set the employee\'s Biometric ID'
      );
    });
  });

  describe('imported with both', () => {
    test('the biometric ID wins over the device name', () => {
      expect(resolve({ deviceId: '15', name: 'Some Nickname' })).toEqual({ empId: 'EMP-1', matchedBy: 'biometric_id' });
    });

    test('an ID that is not in the system falls back to a unique name match', () => {
      expect(resolve({ deviceId: '99', name: 'John Dela Cruz' })).toEqual({ empId: 'EMP-2', matchedBy: 'name' });
    });

    test('an unknown ID with an ambiguous name is reported with the candidates', () => {
      expect(resolve({ deviceId: '99', name: 'Alex' }).error).toBe(
        'Biometric ID 99 was not found and name "Alex" matches more than one employee (EMP-3, EMP-4) — use the Biometric ID instead'
      );
    });

    test('neither matching is reported once', () => {
      expect(resolve({ deviceId: '99', name: 'Nobody Here' }).error).toBe(
        'No employee match for Biometric ID 99 or name "Nobody Here" — set the Biometric ID in the Employee Profile'
      );
    });
  });
});

describe('biometric import row validation', () => {
  const header = ['Employee ID', 'First Name', 'Date', 'Weekday', 'Timetable', 'Clock In', 'Clock Out'];
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    pool.query.mockImplementation(sql => {
      if (/FROM employees/.test(sql)) {
        return Promise.resolve({ rows: [
          { emp_id: 'EMP-1', first_name: 'Ada', last_name: 'Lovelace', biometric_id: 15 },
          { emp_id: 'EMP-2', first_name: 'John', last_name: 'Foo', biometric_id: null },
        ] });
      }
      if (/SELECT id FROM attendance/.test(sql)) return Promise.resolve({ rows: [] });
      return Promise.resolve({ rows: [], rowCount: 1 });
    });
    service = createBiometricImportService(pool, XLSX, { today: () => '2026-10-10' });
  });

  const run = rows => service.importRows([header, ...rows], 'HR-1', 'file.xlsx');
  const attendanceInserts = () => pool.query.mock.calls.filter(([sql]) => /INSERT INTO attendance/.test(sql)).map(([, params]) => params.slice(1, 6));

  test('imports ID-only and name-only rows and counts how each matched', async () => {
    const result = await run([
      ['015', '', '02/10/2026', 'Fri', '', '08:30:00', '17:00:00'],
      ['', 'Foo, John', '02/10/2026', 'Fri', '', '08:00:00', '17:00:00'],
    ]);
    expect(result.summary).toMatchObject({ inserted: 2, matched_by_biometric_id: 1, matched_by_name: 1, skipped: 0 });
    expect(attendanceInserts().map(row => row[0])).toEqual(['EMP-1', 'EMP-2']);
  });

  test('skips unmatched rows with a reason and still imports the rest', async () => {
    const result = await run([
      ['15', 'Ada', '02/10/2026', 'Fri', '', '08:30:00', '17:00:00'],
      ['77', '', '02/10/2026', 'Fri', '', '08:30:00', '17:00:00'],
      ['', 'Nobody', '02/10/2026', 'Fri', '', '08:30:00', '17:00:00'],
    ]);
    expect(result.summary).toMatchObject({ inserted: 1, skipped: 2, unmapped: ['Device ID: 77', 'Nobody'] });
    expect(result.skipped.map(item => item.reason)).toEqual([
      'No employee match for Biometric ID 77 — set the Biometric ID in the Employee Profile',
      'No employee match for name "Nobody" — check the spelling or set the employee\'s Biometric ID',
    ]);
  });

  test.each([
    [['15', '', '02/10/2026', 'Fri', '', '8.30', '17:00:00'], 'Unreadable clock-in time: 8.30'],
    [['15', '', '02/10/2026', 'Fri', '', '08:30:00', 'five pm'], 'Unreadable clock-out time: five pm'],
    [['15', '', '02/10/2026', 'Fri', '', '', '17:00:00'], 'Clock-out without a clock-in'],
    [['15', '', '02/10/2026', 'Fri', '', '17:00:00', '08:30:00'], 'Clock-out 08:30 is before clock-in 17:00'],
    [['15', '', '11/10/2026', 'Sun', '', '08:30:00', '17:00:00'], 'Date 2026-10-11 is in the future'],
  ])('skips %j', async (row, reason) => {
    pool.query.mockImplementation(sql => Promise.resolve(/FROM employees/.test(sql)
      ? { rows: [{ emp_id: 'EMP-1', first_name: 'Ada', last_name: 'Lovelace', biometric_id: 15 }] }
      : { rows: [], rowCount: 1 }));
    const good = ['15', '', '01/10/2026', 'Thu', '', '08:30:00', '17:00:00'];
    const result = await run([good, row]);
    expect(result.skipped).toEqual([{ row: 3, reason }]);
    expect(result.summary.inserted).toBe(1);
  });

  test('a clock-in with no clock-out yet is still imported; a day with neither is Absent', async () => {
    await run([
      ['15', '', '02/10/2026', 'Fri', '', '08:30:00', ''],
      ['', 'John Foo', '02/10/2026', 'Fri', '', '', ''],
    ]);
    expect(attendanceInserts()).toEqual([
      ['EMP-1', '2026-10-02', '08:30', null, 'Present'],
      ['EMP-2', '2026-10-02', null, null, 'Absent'],
    ]);
  });
});
