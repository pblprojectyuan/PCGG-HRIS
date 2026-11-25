const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');
const { Client } = require('pg');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

let mockClient;
const mockQuery = async (sql, values) => {
  const command = sql.trim().toUpperCase();
  if (command === 'BEGIN') return mockClient.query('SAVEPOINT api_request');
  if (command === 'COMMIT') return mockClient.query('RELEASE SAVEPOINT api_request');
  if (command === 'ROLLBACK') return mockClient.query('ROLLBACK TO SAVEPOINT api_request');
  return mockClient.query(sql, values);
};
jest.mock('./db', () => ({
  query: (...args) => mockQuery(...args),
  connect: async () => ({ query: (...args) => mockQuery(...args), release() {} }),
}));
jest.mock('./middleware/auth', () => ({
  authenticate: (req, res, next) => { req.user = { emp_id: 'TEST-1', role: req.headers['x-test-role'] || 'HR Administrator' }; next(); },
  requireRole: (...roles) => (req, res, next) => roles.includes(req.user.role) ? next() : res.sendStatus(403),
}));
jest.mock('./utils/auth-helpers', () => ({ issueEmailVerification: jest.fn() }));
const { sanitizePDS } = require('./utils/pdsValidation');
const org = require('./routes/organization');
const app = express();
app.use(express.json());
app.use('/api/employees', require('./routes/employees'));
app.use('/api/departments', require('./routes/departments'));
app.use('/api/divisions', org.divisionsRouter);
app.use('/api/sub-units', org.subUnitsRouter);
app.use('/api/plantilla', org.plantillaRouter);
if (org.organizationRouter) app.use('/api/organization', org.organizationRouter);

const pds = {
  umid_id: '1234-1234567-1', pagibig_id: '1234-1234-1234', philhealth_no: '12-123456789-1',
  philsys_no: '1234 5678 9012 3456', sss_no: '12-1234567-1', gsis_no: '1234567890',
  tin_no: '123-123-123', agency_employee_no: 'TEST-1', date_of_birth: '1980-01-01',
  spouse: { surname: 'Example', first_name: 'Test', middle_name: 'M', name_extension: 'Jr.', occupation: 'Teacher', employer: 'School', business_address: 'Address', telephone_no: '123' },
  father: { surname: 'Example', first_name: 'Father', middle_name: 'M', name_extension: 'Sr.' },
  mother: { surname: 'Maiden', first_name: 'Mother', middle_name: 'M', name_extension: '' },
  children: [{ name: 'Child One', date_of_birth: '2000-01-01' }, { name: 'Child Two', date_of_birth: '2002-01-01' }],
  education: ['Elementary', 'Secondary', 'Vocational/Trade Course', 'College', 'Graduate Studies'].map(level => ({ level, school: 'School', course: 'Course', from_year: '2000', to_year: '2004', units_earned: '18', year_graduated: '2004', scholarship: 'Honors' })),
  government_id: { id_type: 'Passport', id_number: 'TEST123', date_place_issuance: '2020 Manila', date_accomplished: '2024-01-01' },
};

test('PDS sanitizer preserves the complete supported field contract', () => {
  expect(sanitizePDS(pds).pds).toMatchObject({ ...pds, tin_no: '123123123' });
});
test.each([{ children: [null] }, { learning_development: {} }, { education: 'invalid' }, []])('malformed PDS shapes are rejected explicitly: %j', value => {
  expect(() => sanitizePDS(value)).toThrow(/PDS/);
});

const integration = process.env.ORG_DIAGNOSTICS_DB === '1' ? describe : describe.skip;
integration('isolated PostgreSQL organization/API diagnostics', () => {
  beforeAll(async () => {
    mockClient = new Client({ connectionString: process.env.DATABASE_URL });
    await mockClient.connect();
    await mockClient.query('BEGIN');
    const schema = `org_diagnostic_${process.pid}`;
    await mockClient.query(`CREATE SCHEMA ${schema}`);
    await mockClient.query(`SET LOCAL search_path TO ${schema}, public`);
    const tables = ['departments', 'divisions', 'sub_units', 'plantilla_positions', 'salary_grades', 'employment_types', 'positions', 'employees', 'users', 'leave_balances', 'audit_trail', 'employment_history'];
    for (const table of tables) {
      await mockClient.query(`CREATE TABLE ${schema}.${table} (LIKE public.${table} INCLUDING ALL)`);
      const defaults = await mockClient.query('SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2 AND column_default LIKE $3', [schema, table, 'nextval%']);
      for (const { column_name } of defaults.rows) {
        await mockClient.query(`CREATE SEQUENCE ${schema}.${table}_${column_name}_test_seq`);
        await mockClient.query(`ALTER TABLE ${schema}.${table} ALTER COLUMN ${column_name} SET DEFAULT nextval('${schema}.${table}_${column_name}_test_seq')`);
      }
    }
    const foreignKeys = await mockClient.query(`SELECT r.relname AS tbl, c.conname, pg_get_constraintdef(c.oid) AS definition
      FROM pg_constraint c JOIN pg_class r ON r.oid=c.conrelid JOIN pg_namespace n ON n.oid=r.relnamespace
      JOIN pg_class parent ON parent.oid=c.confrelid
      WHERE c.contype='f' AND n.nspname='public' AND r.relname=ANY($1) AND parent.relname=ANY($1)`, [tables]);
    for (const fk of foreignKeys.rows) {
      await mockClient.query(`ALTER TABLE ${schema}.${fk.tbl} ADD CONSTRAINT ${fk.conname} ${fk.definition.replaceAll('public.', `${schema}.`)}`);
    }
    await mockClient.query('CREATE TRIGGER pds_validation_test BEFORE INSERT OR UPDATE OF pds,date_hired ON employees FOR EACH ROW EXECUTE FUNCTION public.validate_employee_pds()');
    await mockClient.query("INSERT INTO salary_grades SELECT * FROM public.salary_grades");
    await mockClient.query("INSERT INTO employment_types SELECT * FROM public.employment_types");
    await mockClient.query("INSERT INTO departments(id,code,name) VALUES (900001,'T1','Test One'),(900002,'T2','Test Two')");
    await mockClient.query("INSERT INTO divisions(id,department_id,name) VALUES (900001,900001,'Division One'),(900002,900002,'Division Two')");
    await mockClient.query("INSERT INTO sub_units(id,department_id,division_id,name,description) VALUES (900001,900001,900001,'Sub Unit 1','Office'),(900002,900002,NULL,'Sub Unit 1','Department Office')");
    await mockClient.query("INSERT INTO plantilla_positions(id,item_number,position_title,salary_grade,plantilla_department_id,plantilla_division_id) VALUES (900001,'TEST-P1','Official Title',10,900001,900001),(900002,'TEST-P2','Second Title',10,900002,NULL)");
    const sql = fs.readFileSync(path.join(__dirname, 'migrations', 'enforce-org-integrity.sql'), 'utf8');
    await mockClient.query(sql);
    await mockClient.query(sql);
  }, 30000);
  afterAll(async () => {
    if (mockClient) { await mockClient.query('ROLLBACK'); await mockClient.end(); }
  });
  beforeEach(async () => {
    await mockClient.query('SAVEPOINT test_case');
    await mockClient.query("INSERT INTO employees(emp_id,first_name,last_name,status,deployed_department_id,deployed_division_id) VALUES ('TEST-1','Test','One','Active',900001,900001),('TEST-2','Test','Two','Active',900002,900002)");
  });
  afterEach(async () => { await mockClient.query('ROLLBACK TO SAVEPOINT test_case'); });

  test('assign, move, deactivate, reactivate and delete synchronize occupancy', async () => {
    await mockClient.query("UPDATE employees SET plantilla_id=900001 WHERE emp_id='TEST-1'");
    expect((await mockClient.query("SELECT occupancy_status FROM plantilla_positions WHERE id=900001")).rows[0].occupancy_status).toBe('FILLED');
    await mockClient.query("UPDATE employees SET plantilla_id=900002 WHERE emp_id='TEST-1'");
    expect((await mockClient.query("SELECT occupancy_status FROM plantilla_positions WHERE id=900001")).rows[0].occupancy_status).toBe('VACANT');
    await mockClient.query("UPDATE employees SET status='INACTIVE' WHERE emp_id='TEST-1'");
    const e = (await mockClient.query("SELECT * FROM employees WHERE emp_id='TEST-1'")).rows[0];
    expect(e.plantilla_id).toBeNull();
    expect(e.official_department_id).toBeNull();
    expect(e.deployed_department_id).toBe(900001);
    expect((await mockClient.query("SELECT occupancy_status FROM plantilla_positions WHERE id=900002")).rows[0].occupancy_status).toBe('VACANT');
    await mockClient.query("UPDATE employees SET status='Active',plantilla_id=900001 WHERE emp_id='TEST-1'");
    await mockClient.query("DELETE FROM employees WHERE emp_id='TEST-1'");
    expect((await mockClient.query("SELECT occupancy_status FROM plantilla_positions WHERE id=900001")).rows[0].occupancy_status).toBe('VACANT');
  });
  test('a second employee cannot hold an occupied item', async () => {
    await mockClient.query("UPDATE employees SET plantilla_id=900001 WHERE emp_id='TEST-1'");
    await expect(mockClient.query("UPDATE employees SET plantilla_id=900001 WHERE emp_id='TEST-2'")).rejects.toMatchObject({ code: '23505' });
  });
  test('cross-department and department-level deployment are detached, unseated employees are not', async () => {
    await mockClient.query("UPDATE employees SET plantilla_id=900001,deployed_department_id=900002,deployed_division_id=NULL,deployed_sub_unit_id=900002 WHERE emp_id='TEST-1'");
    expect((await mockClient.query("SELECT is_detached_deployment FROM employees WHERE emp_id='TEST-1'")).rows[0].is_detached_deployment).toBe(true);
    expect((await mockClient.query("SELECT is_detached_deployment FROM employees WHERE emp_id='TEST-2'")).rows[0].is_detached_deployment).toBe(false);
  });
  test('hierarchy rejects a valid division paired with the wrong department', async () => {
    await expect(mockClient.query("UPDATE employees SET deployed_department_id=900002 WHERE emp_id='TEST-1'")).rejects.toBeDefined();
  });
  test('assign API inherits title/grade/type and preserves a different deployment', async () => {
    const res = await request(app).post('/api/plantilla/900001/assign').send({ emp_id: 'TEST-2' });
    expect(res.status).toBe(200);
    const e = (await mockClient.query("SELECT * FROM employees WHERE emp_id='TEST-2'")).rows[0];
    expect(e.position).toBe('Official Title');
    expect(e.salary_grade_id).not.toBeNull();
    expect(e.deployed_division_id).toBe(900002);
    expect(e.is_detached_deployment).toBe(true);
    expect((await request(app).post('/api/plantilla/900001/vacate').send({})).status).toBe(200);
    expect((await mockClient.query("SELECT official_department_id FROM employees WHERE emp_id='TEST-2'")).rows[0].official_department_id).toBeNull();
  });
  test('partial plantilla update preserves office, rejects arbitrary occupancy and wrong hierarchy', async () => {
    expect((await request(app).put('/api/plantilla/900001').send({ position_title: 'Updated Title' })).status).toBe(200);
    expect((await mockClient.query('SELECT plantilla_division_id FROM plantilla_positions WHERE id=900001')).rows[0].plantilla_division_id).toBe(900001);
    expect((await request(app).put('/api/plantilla/900001').send({ occupancy_status: 'FILLED' })).status).toBe(400);
    expect((await request(app).put('/api/plantilla/900001').send({ plantilla_department_id: 900002 })).status).toBe(400);
  });
  test('department counts and organization tree are live and include department-level sub units', async () => {
    await mockClient.query("UPDATE employees SET plantilla_id=900001 WHERE emp_id='TEST-2'");
    const res = await request(app).get('/api/departments');
    expect(res.status).toBe(200);
    expect(res.body.find(d => d.id === 900001)).toMatchObject({ division_count: 1, sub_unit_count: 1, deployed_count: 1 });
    const tree = await request(app).get('/api/organization/tree');
    expect(tree.status).toBe(200);
    expect(tree.body.find(d => d.id === 900001).divisions[0]).toMatchObject({ official_count: 1, deployed_count: 1 });
    expect(tree.body.find(d => d.id === 900002).sub_units[0].display_name).toBe('Sub Unit 1 - Department Office');
  });
  test('create API persists all PDS fields and non-plantilla department-level deployment', async () => {
    const res = await request(app).post('/api/employees').send({ emp_id: 'TEST-3', first_name: 'Test', last_name: 'Three', email: 'test-three@pcgg.gov.ph', date_hired: '2024-01-01', position: 'Consultant', employee_type: 'Contract of Service', deployed_department_id: '900002', deployed_sub_unit_id: '900002', pds });
    expect(res.status).toBe(201);
    const detail = await request(app).get('/api/employees/TEST-3');
    expect(detail.status).toBe(200);
    expect(detail.body.pds).toMatchObject(pds);
    expect(detail.body.plantilla_id).toBeNull();
    expect(detail.body.deployed_sub_unit_id).toBe(900002);
  });
  test('employee deactivation API releases the seat and reactivation does not reclaim it', async () => {
    await mockClient.query("UPDATE employees SET plantilla_id=900001 WHERE emp_id='TEST-1'");
    expect((await request(app).delete('/api/employees/TEST-1')).status).toBe(200);
    expect((await mockClient.query("SELECT plantilla_id FROM employees WHERE emp_id='TEST-1'")).rows[0].plantilla_id).toBeNull();
    expect((await mockClient.query('SELECT occupancy_status FROM plantilla_positions WHERE id=900001')).rows[0].occupancy_status).toBe('VACANT');
    expect((await request(app).delete('/api/employees/TEST-1')).status).toBe(200);
    expect((await mockClient.query("SELECT plantilla_id FROM employees WHERE emp_id='TEST-1'")).rows[0].plantilla_id).toBeNull();
  });
  test('PDS-only update preserves an unseated employee salary grade', async () => {
    await mockClient.query("UPDATE employees SET salary_grade_id=(SELECT id FROM salary_grades WHERE grade=10 AND step=1) WHERE emp_id='TEST-1'");
    const before = (await mockClient.query("SELECT salary_grade_id FROM employees WHERE emp_id='TEST-1'")).rows[0];
    expect((await request(app).put('/api/employees/TEST-1').send({ pds })).status).toBe(200);
    expect((await mockClient.query("SELECT salary_grade_id FROM employees WHERE emp_id='TEST-1'")).rows[0]).toEqual(before);
  });
  test('self-service cannot escalate role or change employee status', async () => {
    await mockClient.query("INSERT INTO users(emp_id,password_hash,role) VALUES ('TEST-1','not-a-real-password-hash','Regular Employee')");
    expect((await request(app).put('/api/employees/TEST-1').set('x-test-role', 'Regular Employee').send({ role: 'Super Administrator', status: 'Inactive', position: 'Forged Title', pds: {} })).status).toBe(200);
    expect((await mockClient.query("SELECT role FROM users WHERE emp_id='TEST-1'")).rows[0].role).toBe('Regular Employee');
    expect((await mockClient.query("SELECT status FROM employees WHERE emp_id='TEST-1'")).rows[0].status).toBe('Active');
  });
  test('direct deletion of an occupied item is blocked even with a misleading occupancy update', async () => {
    await mockClient.query("UPDATE employees SET plantilla_id=900001 WHERE emp_id='TEST-1'");
    await mockClient.query("UPDATE plantilla_positions SET occupancy_status='VACANT' WHERE id=900001");
    expect((await mockClient.query('SELECT occupancy_status FROM plantilla_positions WHERE id=900001')).rows[0].occupancy_status).toBe('FILLED');
    await expect(mockClient.query('DELETE FROM plantilla_positions WHERE id=900001')).rejects.toMatchObject({ code: '23503' });
  });
  test('failed employee creation rolls back without reserving its plantilla item', async () => {
    const res = await request(app).post('/api/employees').send({ emp_id: 'TEST-1', first_name: 'Duplicate', last_name: 'Employee', email: 'duplicate@pcgg.gov.ph', date_hired: '2024-01-01', plantilla_id: 900001, position: 'ignored', deployed_department_id: 900001, deployed_division_id: 900001 });
    expect(res.status).toBe(409);
    expect((await mockClient.query('SELECT occupancy_status FROM plantilla_positions WHERE id=900001')).rows[0].occupancy_status).toBe('VACANT');
  });
  test('direct malformed PDS writes are rejected by the database', async () => {
    await expect(mockClient.query("UPDATE employees SET pds=$1 WHERE emp_id='TEST-1'", [{ education: 'not an array' }])).rejects.toBeDefined();
  });
  test('deployment accepts string ids, rejects incompatible sub units and updates legacy department', async () => {
    expect((await request(app).post('/api/employees/deploy').send({ emp_id: 'TEST-1', deployed_department_id: '900002', deployed_sub_unit_id: '900002' })).status).toBe(200);
    expect((await mockClient.query("SELECT department FROM employees WHERE emp_id='TEST-1'")).rows[0].department).toBe('Test Two');
    expect((await request(app).post('/api/employees/deploy').send({ emp_id: 'TEST-1', deployed_department_id: 900002, deployed_division_id: 900002, deployed_sub_unit_id: 900002 })).status).toBe(400);
  });
  test('editing an occupied item refreshes title and official office without moving deployment', async () => {
    await mockClient.query("UPDATE employees SET plantilla_id=900001 WHERE emp_id='TEST-1'");
    const res = await request(app).put('/api/plantilla/900001').send({ position_title: 'Changed', plantilla_department_id: 900002, plantilla_division_id: null });
    expect(res.status).toBe(200);
    const e = (await mockClient.query("SELECT * FROM employees WHERE emp_id='TEST-1'")).rows[0];
    expect(e.position).toBe('Changed');
    expect(e.official_department_id).toBe(900002);
    expect(e.official_division_id).toBeNull();
    expect(e.deployed_department_id).toBe(900001);
  });
  test('non-HR users cannot assign, vacate, modify or delete plantilla items', async () => {
    for (const [method, url] of [['post', '/api/plantilla/900001/assign'], ['post', '/api/plantilla/900001/vacate'], ['put', '/api/plantilla/900001'], ['delete', '/api/plantilla/900001']]) {
      expect((await request(app)[method](url).set('x-test-role', 'Regular Employee').send({ emp_id: 'TEST-1' })).status).toBe(403);
    }
  });
  test('official roster uses the item office and deployed roster uses deployment', async () => {
    await mockClient.query("UPDATE employees SET plantilla_id=900001 WHERE emp_id='TEST-2'");
    const official = await request(app).get('/api/departments/900001/employees?type=official');
    expect(official.status).toBe(200);
    expect(official.body.employees[0].division_name).toBe('Division One');
    const deployed = await request(app).get('/api/departments/900002/employees?type=deployed');
    expect(deployed.body.employees[0].division_name).toBe('Division Two');
    const divisions = await request(app).get('/api/divisions');
    expect(divisions.body.find(d => d.id === 900001)).toMatchObject({ official_count: 1, deployed_count: 1 });
  });
  test('official seed resolves offices with different ids and is repeatable', async () => {
    await mockClient.query(fs.readFileSync(path.join(__dirname, 'migrations', 'add-org-structure.sql'), 'utf8'));
    const seed = fs.readFileSync(path.join(__dirname, 'migrations', 'seed-official-plantilla.sql'), 'utf8');
    await mockClient.query(seed);
    await mockClient.query(seed);
    const result = await mockClient.query("SELECT count(*)::int n FROM plantilla_positions WHERE item_number NOT LIKE 'TEST-%'");
    expect(result.rows[0].n).toBe(212);
    expect((await mockClient.query("SELECT count(*)::int n FROM plantilla_positions p JOIN divisions d ON d.id=p.plantilla_division_id WHERE p.plantilla_department_id<>d.department_id")).rows[0].n).toBe(0);
  });
  test('PDS round-trip does not erase salary grade and self-service cannot change assignment', async () => {
    await mockClient.query("UPDATE employees SET plantilla_id=900001 WHERE emp_id='TEST-1'");
    const before = (await mockClient.query("SELECT salary_grade_id FROM employees WHERE emp_id='TEST-1'")).rows[0];
    const res = await request(app).put('/api/employees/TEST-1').set('x-test-role', 'Regular Employee').send({ pds, role: 'Super Administrator', plantilla_id: 900002 });
    expect(res.status).toBe(200);
    const row = (await mockClient.query("SELECT pds,salary_grade_id,plantilla_id FROM employees WHERE emp_id='TEST-1'")).rows[0];
    expect(row.salary_grade_id).toBe(before.salary_grade_id);
    expect(row.plantilla_id).toBe(900001);
    expect(row.pds.children).toEqual(pds.children);
    expect(row.pds.education).toEqual(pds.education);
    expect(row.pds.government_id).toEqual(pds.government_id);
  });
});
