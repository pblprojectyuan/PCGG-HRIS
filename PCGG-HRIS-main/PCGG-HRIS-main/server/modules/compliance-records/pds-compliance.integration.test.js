const fs = require('fs/promises');
const path = require('path');
const { randomUUID } = require('crypto');
const { Client } = require('pg');
const { createPdsComplianceService } = require('./pds-compliance-service');

const integration = process.env.PDS_COMPLIANCE_DB_TEST === '1' ? test : test.skip;

integration('working-day SQL, rollout backfill and CSV/manual initialization use isolated synthetic records', async () => {
  require('dotenv').config({ path: path.join(__dirname, '..', '..', '..', '.env'), quiet: true });
  const connectionString = process.env.DATABASE_URL;
  const ssl = process.env.DATABASE_SSL === 'true' || /[?&]sslmode=require/i.test(connectionString || '');
  const client = new Client({
    connectionString, connectionTimeoutMillis: 10000,
    ssl: ssl ? {
      rejectUnauthorized: process.env.DATABASE_SSL_INSECURE !== 'true',
      ...(process.env.DATABASE_SSL_CA ? { ca: process.env.DATABASE_SSL_CA } : {}),
    } : false,
  });
  const schema = `compliance_test_${randomUUID().replace(/-/g, '')}`;
  let connected = false;
  try {
    await client.connect();
    connected = true;
    await client.query('BEGIN');
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET LOCAL search_path TO "${schema}"`);
    await client.query(`
      CREATE TABLE employees (emp_id VARCHAR(20) PRIMARY KEY);
      CREATE TABLE users (emp_id VARCHAR(20) PRIMARY KEY);
      CREATE TABLE audit_trail (emp_id TEXT, action TEXT, entity_type TEXT, entity_id TEXT, details TEXT, performed_by TEXT, created_at TIMESTAMPTZ);
      INSERT INTO employees VALUES ('LEGACY'), ('MANUAL'), ('CSV');
      INSERT INTO users VALUES ('LEGACY');
    `);
    const migration = await fs.readFile(path.join(__dirname, '..', '..', 'migrations', 'add-pds-compliance-deadlines.sql'), 'utf8');
    await client.query(migration);
    const cases = [
      ['2026-11-16T02:00:00.000Z', '2026-11-19T02:00:00.000Z'],
      ['2026-11-17T02:00:00.000Z', '2026-11-20T02:00:00.000Z'],
      ['2026-11-18T02:00:00.000Z', '2026-11-23T02:00:00.000Z'],
      ['2026-11-19T02:00:00.000Z', '2026-11-24T02:00:00.000Z'],
      ['2026-11-20T02:00:00.000Z', '2026-11-25T02:00:00.000Z'],
      ['2026-11-14T02:00:00.000Z', '2026-11-18T02:00:00.000Z'],
      ['2026-11-15T02:00:00.000Z', '2026-11-18T02:00:00.000Z'],
      ['2026-11-13T18:30:00.000Z', '2026-11-17T18:30:00.000Z'],
      ['2026-12-31T02:00:00.000Z', '2027-01-05T02:00:00.000Z'],
    ];
    for (const [start, due] of cases) {
      const result = await client.query(`SELECT to_char(pds_compliance_due_at($1) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS due`, [start]);
      expect(result.rows[0].due).toBe(due);
    }
    await client.query(`UPDATE employee_compliance_deadlines SET started_at = '2026-11-14T02:00:00Z', due_at = '2026-11-18T02:00:00Z' WHERE emp_id = 'LEGACY'`);
    await client.query(migration);
    expect((await client.query(`SELECT to_char(due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS due FROM employee_compliance_deadlines WHERE emp_id = 'LEGACY'`)).rows[0].due)
      .toBe('2026-11-18T02:00:00.000Z');
    const service = createPdsComplianceService({ pool: client });
    await service.initialize(client, 'MANUAL', 'manual', 'HR');
    await service.initialize(client, 'CSV', 'csv_import', 'HR');
    await service.initialize(client, 'CSV', 'manual', 'HR');
    expect((await client.query(`SELECT source FROM employee_compliance_deadlines WHERE emp_id = 'CSV'`)).rows[0].source).toBe('csv_import');
    expect((await client.query('SELECT COUNT(*)::int AS count FROM audit_trail')).rows[0].count).toBe(2);
  } finally {
    if (connected) {
      try { await client.query('ROLLBACK'); } finally { await client.end(); }
    } else await client.end();
  }
}, 30000);
