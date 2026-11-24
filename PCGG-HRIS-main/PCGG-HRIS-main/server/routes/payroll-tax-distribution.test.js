const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test-only-payroll-route-secret';
jest.mock('../db', () => ({ query: jest.fn(), connect: jest.fn() }));
jest.mock('../modules/identity/session-security-service', () => ({
  createSessionSecurityService: () => ({
    getSessionState: async empId => ({
      role: empId === 'PAY' ? 'Payroll Officer' : 'Regular Employee',
      session_version: 0, is_active: true, status: 'Active', email_verified: true,
    }),
  }),
}));
const mockUpdateTaxDistribution = jest.fn();
jest.mock('../modules/compensation/payroll-record-service', () => ({
  PAYROLL_ROLES: ['Super Administrator', 'HR Administrator', 'Payroll Officer'],
  createPayrollRecordService: () => ({ updateTaxDistribution: (...args) => mockUpdateTaxDistribution(...args) }),
}));

const app = express();
app.use(express.json());
app.use('/api/payroll', require('./payroll'));
const token = (emp_id, role) => jwt.sign({ emp_id, role, session_version: 0 }, process.env.JWT_SECRET);

beforeEach(() => mockUpdateTaxDistribution.mockReset());

test('requires authentication and payroll role before editing', async () => {
  const url = '/api/payroll/TEST/tax-distribution';
  expect((await request(app).put(url).send({ amount: '1', expected_amount: null })).status).toBe(401);
  expect((await request(app).put(url).set('Authorization', `Bearer ${token('SELF', 'Regular Employee')}`)
    .send({ amount: '1', expected_amount: null })).status).toBe(403);
  expect(mockUpdateTaxDistribution).not.toHaveBeenCalled();
});

test('passes payroll role edits to the service and returns conflicts', async () => {
  const url = '/api/payroll/TEST/tax-distribution';
  const auth = `Bearer ${token('PAY', 'Payroll Officer')}`;
  mockUpdateTaxDistribution.mockResolvedValueOnce({ payroll_id: 'TEST' });
  const ok = await request(app).put(url).set('Authorization', auth).send({ amount: '1', expected_amount: null });
  expect(ok.status).toBe(200);
  expect(mockUpdateTaxDistribution).toHaveBeenCalledWith('TEST', { amount: '1', expected_amount: null }, 'PAY');
  mockUpdateTaxDistribution.mockRejectedValueOnce(Object.assign(new Error('Payroll changed.'), { status: 409 }));
  const conflict = await request(app).put(url).set('Authorization', auth).send({ amount: '1', expected_amount: null });
  expect(conflict.status).toBe(409);
  expect(conflict.body).toEqual({ error: 'Payroll changed.', code: 'CONFLICT' });
});
