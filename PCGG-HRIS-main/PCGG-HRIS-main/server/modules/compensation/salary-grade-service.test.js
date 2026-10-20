const { createSalaryGradeService } = require('./salary-grade-service');

describe('compensation salary grade service', () => {
  let pool;
  let service;
  const admin = { emp_id: 'HR-1', role: 'HR Administrator' };

  beforeEach(() => {
    pool = { query: jest.fn(), connect: jest.fn() };
    service = createSalaryGradeService(pool);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => jest.restoreAllMocks());

  const rows = [
    { id: 1, grade: 1, step: 1, monthly_salary: '10000' },
    { id: 2, grade: 1, step: 2, monthly_salary: '10500' },
    { id: 3, grade: 2, step: 1, monthly_salary: '11000' },
  ];

  test('caches the salary grade list after the first load', async () => {
    pool.query.mockResolvedValue({ rows });
    await service.listSalaryGrades();
    await service.listSalaryGrades();
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('listByGrade validates and filters from the cache', async () => {
    pool.query.mockResolvedValue({ rows });
    await expect(service.listByGrade('abc')).rejects.toMatchObject({ status: 400 });
    await expect(service.listByGrade('34')).rejects.toMatchObject({
      status: 400, message: 'Salary grade must be between 1 and 33. You entered: 34',
    });
    await expect(service.listByGrade('1')).resolves.toEqual([rows[0], rows[1]]);
  });

  test('getSalaryGrade finds by numeric id or throws 404', async () => {
    pool.query.mockResolvedValue({ rows });
    await expect(service.getSalaryGrade('3')).resolves.toEqual(rows[2]);
    await expect(service.getSalaryGrade('99')).rejects.toMatchObject({
      status: 404, message: 'Salary grade not found.',
    });
  });

  test('exportCsv returns a CSV with header', async () => {
    pool.query.mockResolvedValue({ rows: [{ grade: 1, step: 1, monthly_salary: '10000' }] });
    const csv = await service.exportCsv();
    expect(csv).toBe('grade,step,monthly_salary\n1,1,10000\n');
  });

  test.each([10000, 10001])('bounds salary exports at 10000 rows (%i)', async count => {
    pool.query.mockResolvedValue({
      rows: Array.from({ length: count }, () => ({ grade: 1, step: 1, monthly_salary: '10000' })),
    });
    const result = service.exportCsv();
    if (count === 10000) {
      const csv = await result;
      expect(csv.split('\n')).toHaveLength(10002);
      expect(csv.startsWith('grade,step,monthly_salary\n')).toBe(true);
    } else await expect(result).rejects.toMatchObject({ status: 413, code: 'RESOURCE_LIMIT' });
    expect(pool.query.mock.calls[0][0]).toMatch(/LIMIT 10001$/);
  });

  test('listPositionsByGrade binds the grade id', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 7 }] });
    await expect(service.listPositionsByGrade('4')).resolves.toEqual([{ id: 7 }]);
    expect(pool.query.mock.calls[0][1]).toEqual(['4']);
  });

  describe('updateSalary', () => {
    test.each([
      [undefined, 'Monthly salary is required. Please enter a salary amount.'],
      ['abc', 'Monthly salary must be a valid number. Please enter a numeric value (e.g., 25000.00).'],
    ])('validates salary %s', async (value, message) => {
      await expect(service.updateSalary(admin, 1, value)).rejects.toMatchObject({ status: 400, message });
      expect(pool.query).not.toHaveBeenCalled();
    });

    test('rejects non-positive salary', async () => {
      await expect(service.updateSalary(admin, 1, 0)).rejects.toMatchObject({ status: 400 });
    });

    test('404 when the grade is missing', async () => {
      pool.query.mockResolvedValueOnce({ rows: [] });
      await expect(service.updateSalary(admin, 1, 12000)).rejects.toMatchObject({ status: 404 });
    });

    test('updates, invalidates cache and audits old/new values', async () => {
      pool.query
        .mockResolvedValueOnce({ rows })
        .mockResolvedValueOnce({ rows: [{ id: 1, monthly_salary: '10000' }] })
        .mockResolvedValueOnce({ rows: [{ id: 1, monthly_salary: 12000 }] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows });
      await service.listSalaryGrades();

      const result = await service.updateSalary(admin, 1, '12000');

      expect(result).toEqual({ id: 1, monthly_salary: 12000 });
      expect(pool.query.mock.calls[2][1]).toEqual([1, 12000]);
      const audit = pool.query.mock.calls[3][1];
      expect(audit[1]).toBe('UPDATE_SALARY_GRADE');
      expect(audit[4]).toBe(JSON.stringify({ monthly_salary: 10000 }));
      expect(audit[5]).toBe(JSON.stringify({ monthly_salary: 12000 }));

      await service.listSalaryGrades();
      expect(pool.query).toHaveBeenCalledTimes(5);
    });
  });

  describe('deleteSalaryGrade', () => {
    test('blocks deletion when positions reference the grade', async () => {
      pool.query.mockResolvedValueOnce({
        rows: [{ count: '5', position_titles: ['A', 'B', 'C', 'D', 'E'] }],
      });
      await expect(service.deleteSalaryGrade(admin, 1)).rejects.toMatchObject({
        status: 400,
        message: expect.stringContaining('5 position(s) are currently assigned to it: A, B, C, and 2 more.'),
      });
    });

    test('404 when the grade does not exist', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ count: '0', position_titles: null }] })
        .mockResolvedValueOnce({ rows: [] });
      await expect(service.deleteSalaryGrade(admin, 1)).rejects.toMatchObject({ status: 404 });
    });

    test('deletes and audits', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ count: '0', position_titles: null }] })
        .mockResolvedValueOnce({ rows: [{ grade: 1, step: 1, monthly_salary: '10000' }] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] });

      await expect(service.deleteSalaryGrade(admin, 1))
        .resolves.toEqual({ message: 'Salary grade deleted successfully.' });
      expect(pool.query.mock.calls[2][0]).toBe('DELETE FROM salary_grades WHERE id = $1');
      expect(pool.query.mock.calls[3][1][1]).toBe('DELETE_SALARY_GRADE');
    });
  });

  describe('importCsv', () => {
    function mockClient(insertedFlags) {
      const client = { query: jest.fn(), release: jest.fn() };
      client.query.mockImplementation(async (sql) => {
        if (String(sql).includes('INSERT INTO salary_grades')) {
          return { rows: [{ inserted: insertedFlags.shift() }] };
        }
        return { rows: [] };
      });
      pool.connect.mockResolvedValue(client);
      return client;
    }

    test.each([1048576, 1048577])('guards raw file bytes before connecting (%i)', async bytes => {
      const prefix = 'grade,step,monthly_salary\n1,1,10000\n';
      const buffer = Buffer.from(prefix + '\n'.repeat(bytes - Buffer.byteLength(prefix)));
      if (bytes === 1048576) {
        mockClient([true]);
        await expect(service.importCsv(admin, buffer)).resolves.toEqual({
          success: true, imported: 1, updated: 0, errors: [],
        });
      } else {
        await expect(service.importCsv(admin, buffer)).rejects.toMatchObject({
          status: 413, code: 'RESOURCE_LIMIT',
        });
        expect(pool.connect).not.toHaveBeenCalled();
      }
    });

    test('guards UTF-8 bytes for direct string callers', async () => {
      await expect(service.importCsv(admin, 'é'.repeat(524289))).rejects.toMatchObject({
        status: 413, code: 'RESOURCE_LIMIT',
      });
      expect(pool.connect).not.toHaveBeenCalled();
    });

    describe.each(['ascii', 'unicode', 'multiline', 'escaped'])('%s raw CSV record bounds', kind => {
      test.each([16384, 16385])('counts raw record bytes including CSV syntax (%i)', async bytes => {
        const prefix = '1,1,10000,';
        let field;
        if (kind === 'unicode') {
          const length = bytes - prefix.length;
          field = 'é'.repeat(Math.floor(length / 2)) + 'x'.repeat(length % 2);
        } else if (kind === 'multiline') {
          field = `"a\n${'x'.repeat(bytes - prefix.length - 4)}"`;
        } else if (kind === 'escaped') {
          field = `"a""${'x'.repeat(bytes - prefix.length - 5)}"`;
        } else {
          field = 'x'.repeat(bytes - prefix.length);
        }
        const record = prefix + field;
        expect(Buffer.byteLength(record)).toBe(bytes);
        const buffer = Buffer.from(`grade,step,monthly_salary,note\r\n${record}\r\n`);
        if (bytes === 16384) {
          mockClient([true]);
          await expect(service.importCsv(admin, buffer)).resolves.toMatchObject({ imported: 1 });
        } else {
          await expect(service.importCsv(admin, buffer)).rejects.toMatchObject({
            status: 413, code: 'RESOURCE_LIMIT',
          });
          expect(pool.connect).not.toHaveBeenCalled();
        }
      });
    });

    test.each([16384, 16385])('also bounds header record bytes (%i)', async bytes => {
      const header = 'grade,step,monthly_salary,';
      const csv = header + 'x'.repeat(bytes - header.length) + '\n1,1,10000,note\n';
      if (bytes === 16384) {
        mockClient([true]);
        await expect(service.importCsv(admin, Buffer.from(csv))).resolves.toMatchObject({ imported: 1 });
      } else {
        await expect(service.importCsv(admin, Buffer.from(csv))).rejects.toMatchObject({
          status: 413, code: 'RESOURCE_LIMIT',
        });
        expect(pool.connect).not.toHaveBeenCalled();
      }
    });

    test.each([1000, 1001])('counts only data rows, not headers or blank lines (%i)', async count => {
      const buffer = Buffer.from('grade,step,monthly_salary\n\n' + '1,1,10000\n\n'.repeat(count));
      if (count === 1000) {
        mockClient(Array(count).fill(true));
        await expect(service.importCsv(admin, buffer)).resolves.toEqual({
          success: true, imported: 1000, updated: 0, errors: [],
        });
      } else {
        await expect(service.importCsv(admin, buffer)).rejects.toMatchObject({
          status: 413, code: 'RESOURCE_LIMIT',
        });
        expect(pool.connect).not.toHaveBeenCalled();
      }
    });

    test('rejects malformed CSV as a client error before connecting', async () => {
      await expect(service.importCsv(admin, Buffer.from('grade,step,monthly_salary\n"1,1,10000')))
        .rejects.toMatchObject({ status: 400, message: 'Invalid CSV file.' });
      expect(pool.connect).not.toHaveBeenCalled();
    });

    test('rejects the whole import with row errors', async () => {
      const csv = 'grade,step,monthly_salary\n1,1,\n40,1,100\n33,3,100\n';
      const err = await service.importCsv(admin, Buffer.from(csv)).catch(e => e);
      expect(err.status).toBe(400);
      expect(err.message).toBe('Import validation failed');
      expect(err.errors).toHaveLength(3);
      expect(err.errors[0]).toBe('Row 2: Missing required columns (grade, step, monthly_salary)');
      expect(pool.connect).not.toHaveBeenCalled();
    });

    test('imports and updates inside a transaction', async () => {
      const client = mockClient([true, false]);
      const csv = 'grade,step,monthly_salary\n1,1,10000\n1,2,10500\n';

      const result = await service.importCsv(admin, Buffer.from(csv));

      expect(result).toEqual({ success: true, imported: 1, updated: 1, errors: [] });
      const sqls = client.query.mock.calls.map(c => String(c[0]));
      expect(sqls[0]).toBe('BEGIN');
      expect(sqls[sqls.length - 1]).toBe('COMMIT');
      expect(client.release).toHaveBeenCalled();
    });

    test('rolls back and releases on failure', async () => {
      const client = { query: jest.fn(), release: jest.fn() };
      client.query.mockImplementation(async (sql) => {
        if (String(sql).includes('INSERT INTO salary_grades')) throw new Error('boom');
        return { rows: [] };
      });
      pool.connect.mockResolvedValue(client);

      await expect(service.importCsv(admin, Buffer.from('grade,step,monthly_salary\n1,1,10000\n')))
        .rejects.toThrow('boom');
      expect(client.query).toHaveBeenCalledWith('ROLLBACK');
      expect(client.release).toHaveBeenCalled();
    });
  });
});
