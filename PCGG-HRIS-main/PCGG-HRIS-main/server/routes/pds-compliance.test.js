process.env.JWT_SECRET = 'pds-compliance-test-only';
jest.mock('../db', () => ({}));
let mockRole = 'Regular Employee';
jest.mock('../modules/identity/session-security-service', () => ({
  createSessionSecurityService: () => ({ getSessionState: async () => ({
    role: mockRole, session_version: 0, is_active: true, must_change_password: false, status: 'Active',
  }) }),
}));
jest.mock('../modules/compliance-records/pds-compliance-service', () => ({
  ...jest.requireActual('../modules/compliance-records/pds-compliance-service'),
  createPdsComplianceService: () => mockCompliance,
}));
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { validateEmployee } = require('../middleware/validate');
const mockCompliance = { getOwn: jest.fn(), listOverdue: jest.fn() };
const app = express();
app.use('/api/documents', require('./documents'));
const token = role => {
  mockRole = role;
  return `Bearer ${jwt.sign({ emp_id: 'SELF', role, session_version: 0 }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;
};
const validation = express();
validation.use(express.json());
validation.all('/employee', validateEmployee, (req, res) => res.sendStatus(204));
beforeEach(() => {
  jest.resetAllMocks();
  mockCompliance.getOwn.mockResolvedValue({ status: 'pending' });
  mockCompliance.listOverdue.mockResolvedValue({ total: 0, page: 1, per_page: 10, rows: [] });
});

test('reminders require authentication and never accept another employee as their owner', async () => {
  expect((await request(app).get('/api/documents/compliance')).status).toBe(401);
  const result = await request(app).get('/api/documents/compliance?emp_id=OTHER').set('Authorization', token('Regular Employee'));
  expect(result.status).toBe(200);
  expect(result.headers['cache-control']).toBe('private, no-store');
  expect(mockCompliance.getOwn).toHaveBeenCalledWith(expect.objectContaining({ emp_id: 'SELF' }));
});

test.each(['Regular Employee', 'Department Supervisor', 'Payroll Officer', 'Finance / Auditor'])('%s cannot read overdue personnel', async role => {
  expect((await request(app).get('/api/documents/compliance/overdue').set('Authorization', token(role))).status).toBe(403);
  expect(mockCompliance.listOverdue).not.toHaveBeenCalled();
});

test.each(['HR Administrator', 'Super Administrator'])('%s can read overdue follow-up', async role => {
  expect((await request(app).get('/api/documents/compliance/overdue?page=2').set('Authorization', token(role))).status).toBe(200);
  expect(mockCompliance.listOverdue).toHaveBeenCalledWith(expect.objectContaining({ role }), { page: '2' });
});

test.each([
  ['post', 'manual', 204], ['post', 'csv_import', 204], ['post', 'pds_xlsx_import', 204],
  ['post', 'legacy', 400], ['post', null, 400], ['post', 'CSV', 400],
  ['put', 'manual', 400], ['put', 'csv_import', 400], ['put', 'pds_xlsx_import', 400],
])('origin validation: %s %s returns %s', async (method, source, status) => {
  expect((await request(validation)[method]('/employee').send({ creation_source: source })).status).toBe(status);
});

test('employee creation rejects an invalid PCN without exposing it', async () => {
  const response = await request(validation).post('/employee').send({ creation_source: 'manual', pds: { philsys_no: 'legacy-value' } });
  expect(response.status).toBe(400);
  expect(JSON.stringify(response.body)).not.toContain('legacy-value');
  expect(JSON.stringify(response.body)).toMatch(/16 digits/);
});
