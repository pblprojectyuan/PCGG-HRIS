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
jest.mock('../modules/compensation/payroll-record-service', () => ({
  PAYROLL_ROLES: ['Super Administrator', 'HR Administrator', 'Payroll Officer'],
  createPayrollRecordService: () => ({}),
}));

const app = express();
app.use(express.json());
app.use('/api/payroll', require('./payroll'));
const token = (emp_id, role) => jwt.sign({ emp_id, role, session_version: 0 }, process.env.JWT_SECRET);

test('the retired tax distribution edit endpoint is unavailable to payroll officers', async () => {
  const url = '/api/payroll/TEST/tax-distribution';
  const response = await request(app).put(url)
    .set('Authorization', `Bearer ${token('PAY', 'Payroll Officer')}`)
    .send({ amount: '1', expected_amount: null });
  expect(response.status).toBe(404);
});
