const { createPayrollRecordService } = require('./payroll-record-service');

const taxIntegration = process.env.PAYROLL_TAX_DB_TEST === '1' ? describe : describe.skip;
taxIntegration('payroll tax deduction edits in PostgreSQL', () => {
  let client, service;
  beforeAll(async () => {
    const path = require('path');
    const { Client } = require('pg');
    require('dotenv').config({ path: path.join(__dirname, '..', '..', '..', '.env'), quiet: true });
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString || !['localhost', '127.0.0.1', '::1'].includes(new URL(connectionString).hostname)) {
      throw new Error('Tax deduction integration tests require a local PostgreSQL database.');
    }
    client = new Client({ connectionString });
    await client.connect();
    await client.query(`
      CREATE TEMP TABLE payroll_records (
        payroll_id text, emp_id text, deductions jsonb, net_pay numeric(12,2),
        adjusted_net_pay numeric(12,2), status text, is_archived boolean, updated_at timestamptz
      );
      CREATE TEMP TABLE audit_trail (
        emp_id text, action text, entity_type text, entity_id text,
        old_value jsonb, new_value jsonb, performed_by text, created_at timestamptz
      );
      INSERT INTO payroll_records VALUES
        ('DRAFT', 'TEST', '{"tax_distribution": 150.25, "tax": 10}', 1000, 1100, 'Draft', false, NOW()),
        ('EMPTY', 'TEST', '{}', 1000, NULL, 'Draft', false, NOW()),
        ('RELEASED', 'TEST', '{"tax_distribution": 20}', 1000, 1100, 'Released', false, NOW()),
        ('ARCHIVED', 'TEST', '{}', 1000, NULL, 'Released', true, NOW()),
        ('OTHER', 'TEST', '{}', 1000, NULL, 'Pending', false, NOW());
    `);
    service = createPayrollRecordService({
      connect: async () => ({ query: client.query.bind(client), release: () => {} }),
    });
  });
  afterAll(async () => { if (client) await client.end(); });

  test('updates only the requested deduction, both net values, and audit atomically', async () => {
    const result = await service.updateTaxDistribution('DRAFT', { amount: '200.00', expected_amount: '150.25' }, 'HR-TEST');
    expect(result.deductions).toEqual({ tax_distribution: 200, tax: 10 });
    expect(result.net_pay).toBe('950.25');
    expect(result.adjusted_net_pay).toBe('1050.25');
    const audit = await client.query("SELECT old_value, new_value FROM audit_trail WHERE entity_id = 'DRAFT'");
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0].old_value.tax_distribution).toBe(150.25);
    expect(audit.rows[0].new_value.net_pay).toBe('950.25');
  });

  test('allows adding a missing deduction without inventing adjusted pay', async () => {
    const result = await service.updateTaxDistribution('EMPTY', { amount: '25.50', expected_amount: null }, 'HR-TEST');
    expect(result.deductions.tax_distribution).toBe(25.5);
    expect(result.net_pay).toBe('974.50');
    expect(result.adjusted_net_pay).toBeNull();
  });

  test('updates released payroll and audits its status and both net amounts', async () => {
    const result = await service.updateTaxDistribution('RELEASED', { amount: '35.50', expected_amount: '20' }, 'HR-TEST');
    expect(result.status).toBe('Released');
    expect(result.deductions.tax_distribution).toBe(35.5);
    expect(result.net_pay).toBe('984.50');
    expect(result.adjusted_net_pay).toBe('1084.50');
    const audit = await client.query("SELECT old_value, new_value FROM audit_trail WHERE entity_id = 'RELEASED'");
    expect(audit.rows[0].old_value).toMatchObject({ status: 'Released', tax_distribution: 20, net_pay: '1000.00' });
    expect(audit.rows[0].new_value).toMatchObject({ status: 'Released', tax_distribution: '35.50', net_pay: '984.50' });
  });

  test('rejects archived, unsupported, stale, and invalid edits without an audit entry', async () => {
    await expect(service.updateTaxDistribution('ARCHIVED', { amount: '1', expected_amount: null }, 'HR-TEST')).rejects.toMatchObject({ status: 409 });
    await expect(service.updateTaxDistribution('OTHER', { amount: '1', expected_amount: null }, 'HR-TEST')).rejects.toMatchObject({ status: 409 });
    await expect(service.updateTaxDistribution('EMPTY', { amount: '1', expected_amount: null }, 'HR-TEST')).rejects.toMatchObject({ status: 409 });
    await expect(service.updateTaxDistribution('EMPTY', { amount: '-1', expected_amount: '25.5' }, 'HR-TEST')).rejects.toMatchObject({ status: 400 });
    const audit = await client.query("SELECT count(*)::int AS count FROM audit_trail WHERE entity_id IN ('ARCHIVED', 'OTHER')");
    expect(audit.rows[0].count).toBe(0);
  });

  test('rolls back the payroll edit if the audit entry cannot be saved', async () => {
    await client.query("ALTER TABLE audit_trail ADD CONSTRAINT test_audit_failure CHECK (performed_by <> 'FAIL')");
    await expect(service.updateTaxDistribution('EMPTY', { amount: '50', expected_amount: '25.5' }, 'FAIL')).rejects.toThrow();
    const result = await client.query("SELECT deductions, net_pay FROM payroll_records WHERE payroll_id = 'EMPTY'");
    expect(result.rows[0].deductions.tax_distribution).toBe(25.5);
    expect(result.rows[0].net_pay).toBe('974.50');
  });
});

const ownIntegration = process.env.PAYROLL_OWN_DB_TEST === '1' ? describe : describe.skip;
ownIntegration('personal payslips in PostgreSQL', () => {
  let client, service;
  beforeAll(async () => {
    const path = require('path');
    const { Client } = require('pg');
    require('dotenv').config({ path: path.join(__dirname, '..', '..', '..', '.env'), quiet: true });
    const connectionString = process.env.DATABASE_URL;
    const ssl = process.env.DATABASE_SSL === 'true' || /[?&]sslmode=require/i.test(connectionString || '');
    client = new Client({ connectionString, ssl: ssl ? { rejectUnauthorized: process.env.DATABASE_SSL_INSECURE !== 'true' } : false });
    await client.connect();
    await client.query(`
      CREATE TEMP TABLE payroll_records (
        payroll_id text, emp_id text, period_start date, period_end date,
        net_pay numeric, adjusted_net_pay numeric, is_archived boolean, status text
      );
      INSERT INTO payroll_records VALUES
        ('OWN-CURRENT', 'SELF', '2026-01-01', '2026-01-15', 100, NULL, false, 'Released'),
        ('OWN-ARCHIVED', 'SELF', '2025-12-01', '2025-12-15', 90, NULL, true, 'Released'),
        ('OWN-DRAFT', 'SELF', '2026-02-01', '2026-02-15', 110, NULL, false, 'Draft'),
        ('OTHER', 'OTHER', '2026-01-01', '2026-01-15', 200, NULL, false, 'Released');
    `);
    service = createPayrollRecordService(client);
  });
  afterAll(async () => { if (client) await client.end(); });
  test.each(['Regular Employee', 'Department Supervisor', 'Finance / Auditor', 'Super Administrator'])(
    '%s receives only their own released current and archived records', async role => {
      const rows = await service.listOwnPayslips({ emp_id: 'SELF', role });
      expect(rows.map(row => row.payroll_id)).toEqual(['OWN-CURRENT', 'OWN-ARCHIVED']);
    }
  );
});

describe('payroll record service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createPayrollRecordService(pool);
  });

  describe.each(['active', 'archived'])('%s payroll bounds', kind => {
    test.each([5000, 5001])('allows 5000 rows and rejects the sentinel (%i)', async count => {
      const rows = Array.from({ length: count }, () => ({ payroll_id: 'P1' }));
      pool.query.mockResolvedValue({ rows });
      const result = kind === 'active'
        ? service.listActive({ emp_id: 'HR-1', role: 'HR Administrator' })
        : service.listArchived({});
      if (count === 5000) await expect(result).resolves.toBe(rows);
      else await expect(result).rejects.toMatchObject({ status: 413, code: 'RESOURCE_LIMIT' });
      expect(pool.query.mock.calls[0][0]).toMatch(/LIMIT 5001$/);
    });
  });

  test('scopes active payroll records to a regular employee', async () => {
    pool.query.mockResolvedValue({ rows: [{ payroll_id: 'PAY-1', emp_id: 'EMP-1' }] });

    const result = await service.listActive(
      { emp_id: 'EMP-1', role: 'Regular Employee' },
      { emp_id: 'EMP-2', status: 'Released' }
    );

    expect(result).toEqual([{ payroll_id: 'PAY-1', emp_id: 'EMP-1' }]);
    expect(pool.query.mock.calls[0][0]).toContain('emp_id = $1');
    expect(pool.query.mock.calls[0][0]).toContain('status = $2');
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1', 'Released']);
  });

  test('scopes department supervisor payroll list to department', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await service.listActive(
      { emp_id: 'SUP-1', role: 'Department Supervisor' },
      { status: 'Draft' }
    );

    expect(pool.query.mock.calls[0][0]).toContain('e.department = (SELECT department FROM employees WHERE emp_id = $1)');
    expect(pool.query.mock.calls[0][0]).toContain('pr.status = $2');
    expect(pool.query.mock.calls[0][1]).toEqual(['SUP-1', 'Draft']);
  });

  test.each(['Regular Employee', 'Department Supervisor', 'Finance / Auditor', 'Payroll Officer', 'HR Administrator', 'Super Administrator'])(
    'limits %s personal payslips to their own released records', async role => {
      pool.query.mockResolvedValue({ rows: [] });
      await service.listOwnPayslips({ emp_id: 'EMP-SELF', role });
      const [sql, params] = pool.query.mock.calls[0];
      expect(sql).toContain("emp_id = $1 AND status = 'Released'");
      expect(sql).toContain('LIMIT 5001');
      expect(params).toEqual(['EMP-SELF']);
    }
  );

  describe('summary', () => {
    const totalsRow = { draft_count: 3, released_count: 9600, released_net_total: '123456789.50' };
    const recentRows = [{ payroll_id: 'PAY-9', emp_id: 'EMP-1', net_pay: '25000.00', status: 'Released' }];

    beforeEach(() => {
      pool.query.mockImplementation(sql => Promise.resolve(
        /COUNT\(\*\)/.test(sql) ? { rows: [totalsRow] } : { rows: recentRows }
      ));
    });

    test('aggregates in SQL for view-all roles without materialising rows', async () => {
      const result = await service.summary({ emp_id: 'PAY-OFF', role: 'Payroll Officer' });

      expect(result).toEqual({ draft_count: 3, released_count: 9600, released_net_total: 123456789.5, recent: recentRows });
      const [totalsSql, totalsParams] = pool.query.mock.calls.find(([sql]) => /COUNT\(\*\)/.test(sql));
      expect(totalsSql).toContain("COUNT(*) FILTER (WHERE pr.status = 'Draft')");
      expect(totalsSql).toContain('pr.is_archived = FALSE');
      expect(totalsParams).toEqual([]);
      const [recentSql] = pool.query.mock.calls.find(([sql]) => !/COUNT\(\*\)/.test(sql));
      expect(recentSql).toMatch(/ORDER BY pr\.payroll_id DESC LIMIT 5$/);
    });

    test('scopes regular employees to their own records', async () => {
      await service.summary({ emp_id: 'EMP-1', role: 'Regular Employee' });
      for (const [sql, params] of pool.query.mock.calls) {
        expect(sql).toContain('pr.emp_id = $1');
        expect(params).toEqual(['EMP-1']);
      }
    });

    test('scopes supervisors to their department', async () => {
      await service.summary({ emp_id: 'SUP-1', role: 'Department Supervisor' });
      for (const [sql, params] of pool.query.mock.calls) {
        expect(sql).toContain('e.department = (SELECT department FROM employees WHERE emp_id = $1)');
        expect(params).toEqual(['SUP-1']);
      }
    });

    test('returns zeros when nothing matches', async () => {
      pool.query.mockResolvedValue({ rows: [] });
      await expect(service.summary({ emp_id: 'HR-1', role: 'HR Administrator' }))
        .resolves.toEqual({ draft_count: 0, released_count: 0, released_net_total: 0, recent: [] });
    });
  });

  test('returns archived records using optional employee/year filters', async () => {
    pool.query.mockResolvedValue({ rows: [{ payroll_id: 'PAY-2' }] });

    const result = await service.listArchived({ emp_id: 'EMP-2', year: '2026' });

    expect(result).toEqual([{ payroll_id: 'PAY-2' }]);
    expect(pool.query.mock.calls[0][0]).toContain('pr.emp_id = $1');
    expect(pool.query.mock.calls[0][0]).toContain('EXTRACT(YEAR FROM pr.period_start) = $2');
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-2', '2026']);
  });

  test('fetches a single record and enforces owner-level access', async () => {
    pool.query.mockResolvedValue({ rows: [{ payroll_id: 'PAY-1', emp_id: 'EMP-1' }] });

    await expect(service.getByPayrollId({ emp_id: 'EMP-1', role: 'Regular Employee' }, 'PAY-1'))
      .resolves.toEqual({ payroll_id: 'PAY-1', emp_id: 'EMP-1' });
    await expect(service.getByPayrollId({ emp_id: 'EMP-2', role: 'Regular Employee' }, 'PAY-1'))
      .rejects.toMatchObject({ status: 403, message: 'Insufficient permissions.' });
  });

  test('allows a supervisor to view records only when departments match', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ payroll_id: 'PAY-1', emp_id: 'EMP-1' }] })
      .mockResolvedValueOnce({ rows: [{ target_dept: 'HR', supervisor_dept: 'HR' }] })
      .mockResolvedValueOnce({ rows: [{ payroll_id: 'PAY-1', emp_id: 'EMP-1' }] })
      .mockResolvedValueOnce({ rows: [{ target_dept: 'Finance', supervisor_dept: 'HR' }] });

    await expect(service.getByPayrollId({ emp_id: 'SUP-1', role: 'Department Supervisor' }, 'PAY-1'))
      .resolves.toMatchObject({ emp_id: 'EMP-1' });
    await expect(service.getByPayrollId({ emp_id: 'SUP-1', role: 'Department Supervisor' }, 'PAY-1'))
      .rejects.toMatchObject({ status: 403 });
  });

  test('returns null when a payroll record does not exist', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(service.getByPayrollId({ emp_id: 'HR-1', role: 'HR Administrator' }, 'MISSING'))
      .resolves.toBeNull();
  });

  test('creates/upserts a payroll record with defaults and audits it', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ payroll_id: 'PAY-1', status: 'Draft' }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.createOrUpsert({
      payroll_id: 'PAY-1', emp_id: 'EMP-1', period_start: '2026-10-01', period_end: '2026-10-15',
      basic_pay: 1000, allowances: { rice: 100 }, deductions: { tax: 10 }, net_pay: 1090,
    }, 'PAY-1');

    expect(result).toEqual({ payroll_id: 'PAY-1', status: 'Draft' });
    expect(pool.query.mock.calls[0][1]).toEqual([
      'PAY-1', 'EMP-1', '2026-10-01', '2026-10-15', 1000,
      JSON.stringify({ rice: 100 }), 0, JSON.stringify({ tax: 10 }), 1090, 'Draft', null,
    ]);
    expect(pool.query.mock.calls[1][1][1]).toBe('PAYROLL_CREATED');
  });

  test('updates a draft record and rejects archived records', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ payroll_id: 'PAY-1', emp_id: 'EMP-1', status: 'Draft', net_pay: 100, is_archived: false }] })
      .mockResolvedValueOnce({ rows: [{ payroll_id: 'PAY-1', emp_id: 'EMP-1', status: 'Released', net_pay: 90 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ payroll_id: 'PAY-2', is_archived: true }] });

    const updated = await service.update('PAY-1', { net_pay: 90, status: 'Released' }, 'HR-1');
    expect(updated.status).toBe('Released');
    expect(pool.query.mock.calls[2][1][1]).toBe('PAYROLL_UPDATED');

    await expect(service.update('PAY-2', {}, 'HR-1'))
      .rejects.toMatchObject({ status: 409, message: 'Cannot update an archived payroll record.' });
  });

  test('returns null when updating a missing payroll record', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(service.update('MISSING', {}, 'HR-1')).resolves.toBeNull();
  });

  test('prepares active employees by type for a payroll period', async () => {
    pool.query.mockResolvedValue({ rows: [{ emp_id: 'EMP-1', salary: '20000' }] });

    const result = await service.employeesByType('Permanent', '2026-10-01', '2026-10-15');

    expect(result).toEqual({
      success: true,
      employee_type: 'Permanent',
      employees: [{ emp_id: 'EMP-1', salary: '20000' }],
      period: { start: '2026-10-01', end: '2026-10-15' },
      message: 'Found 1 Permanent employees',
    });
  });

  test('returns null when no active employees match the type', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(service.employeesByType('Contractual', '2026-10-01', '2026-10-15'))
      .resolves.toBeNull();
  });
});
