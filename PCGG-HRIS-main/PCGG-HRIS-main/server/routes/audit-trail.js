/**
 * Audit Trail Routes - Salary Grade System
 *
 * GET  /api/audit-trail                       — Get all audit trail entries
 * GET  /api/audit-trail/salary-grades         — Query audit logs for salary grade changes
 * GET  /api/audit-trail/salary-grades/export  — Export audit logs as CSV
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HR_ROLES } = require('../middleware/access');
const { stringify } = require('csv-stringify/sync');

// Salary grade related action types
const SALARY_GRADE_ACTIONS = [
  'UPDATE_SALARY_GRADE',
  'IMPORT_SALARY_GRADES',
  'CREATE_POSITION',
  'UPDATE_POSITION',
  'DELETE_POSITION',
  'UPDATE_EMPLOYEE_POSITION',
  'STEP_INCREMENT'
];

// GET /api/audit-trail - Get all audit trail entries
router.get('/', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const { limit = 100, offset = 0 } = req.query;

    const query = `
      SELECT 
        at.id,
        at.emp_id,
        at.action,
        at.entity_type,
        at.entity_id,
        at.old_value,
        at.new_value,
        at.details,
        at.performed_by,
        at.created_at,
        e.first_name as performer_first_name,
        e.last_name as performer_last_name,
        subject.first_name as subject_first_name,
        subject.last_name as subject_last_name
      FROM audit_trail at
      LEFT JOIN employees e ON at.performed_by = e.emp_id
      LEFT JOIN employees subject ON at.emp_id = subject.emp_id
      ORDER BY at.created_at DESC
      LIMIT $1 OFFSET $2
    `;

    const result = await pool.query(query, [parseInt(limit), parseInt(offset)]);

    // Format response
    const logs = result.rows.map(row => ({
      id: row.id,
      emp_id: row.emp_id,
      subject_name: row.subject_first_name
        ? `${row.subject_first_name} ${row.subject_last_name}`
        : row.emp_id,
      action: row.action,
      entity_type: row.entity_type,
      entity_id: row.entity_id,
      old_value: row.old_value,
      new_value: row.new_value,
      details: row.details,
      performed_by: row.performed_by,
      performer_name: row.performer_first_name
        ? `${row.performer_first_name} ${row.performer_last_name}`
        : row.performed_by,
      created_at: row.created_at
    }));

    res.json(logs);
  } catch (err) {
    console.error('GET /audit-trail error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/audit-trail/salary-grades - Query audit logs with filters
router.get('/salary-grades', authenticate, async (req, res) => {
  try {
    const { emp_id, entity_type, action, date_from, date_to, limit = 100, offset = 0 } = req.query;

    let query = `
      SELECT 
        at.id,
        at.emp_id,
        at.action,
        at.entity_type,
        at.entity_id,
        at.old_value,
        at.new_value,
        at.performed_by,
        at.created_at,
        e.first_name as performer_first_name,
        e.last_name as performer_last_name,
        subject.first_name as subject_first_name,
        subject.last_name as subject_last_name
      FROM audit_trail at
      LEFT JOIN employees e ON at.performed_by = e.emp_id
      LEFT JOIN employees subject ON at.emp_id = subject.emp_id
      WHERE at.action = ANY($1)
    `;

    const params = [SALARY_GRADE_ACTIONS];
    let paramIndex = 2;

    if (emp_id) {
      query += ` AND (at.emp_id = $${paramIndex} OR at.performed_by = $${paramIndex})`;
      params.push(emp_id);
      paramIndex++;
    }

    if (entity_type) {
      query += ` AND at.entity_type = $${paramIndex}`;
      params.push(entity_type);
      paramIndex++;
    }

    if (action) {
      query += ` AND at.action = $${paramIndex}`;
      params.push(action);
      paramIndex++;
    }

    if (date_from) {
      query += ` AND at.created_at >= $${paramIndex}`;
      params.push(date_from);
      paramIndex++;
    }

    if (date_to) {
      query += ` AND at.created_at <= $${paramIndex}::date + interval '1 day'`;
      params.push(date_to);
      paramIndex++;
    }

    query += ` ORDER BY at.created_at DESC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
    params.push(parseInt(limit), parseInt(offset));

    const result = await pool.query(query, params);

    // Format response
    const logs = result.rows.map(row => ({
      id: row.id,
      emp_id: row.emp_id,
      subject_name: row.subject_first_name
        ? `${row.subject_first_name} ${row.subject_last_name}`
        : row.emp_id,
      action: row.action,
      entity_type: row.entity_type,
      entity_id: row.entity_id,
      old_value: row.old_value || (row.details ? row.details.old_value : null),
      new_value: row.new_value || (row.details ? row.details.new_value : null),
      details: row.details,
      performed_by: row.performed_by,
      performer_name: row.performer_first_name
        ? `${row.performer_first_name} ${row.performer_last_name}`
        : row.performed_by,
      created_at: row.created_at
    }));

    res.json(logs);
  } catch (err) {
    console.error('GET /audit-trail/salary-grades error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/audit-trail/salary-grades/export - Export audit logs as CSV
router.get('/salary-grades/export', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const { emp_id, entity_type, action, date_from, date_to } = req.query;

    let query = `
      SELECT 
        at.id,
        at.emp_id,
        at.action,
        at.entity_type,
        at.entity_id,
        at.old_value,
        at.new_value,
        at.performed_by,
        at.created_at,
        e.first_name as performer_first_name,
        e.last_name as performer_last_name,
        subject.first_name as subject_first_name,
        subject.last_name as subject_last_name
      FROM audit_trail at
      LEFT JOIN employees e ON at.performed_by = e.emp_id
      LEFT JOIN employees subject ON at.emp_id = subject.emp_id
      WHERE at.action = ANY($1)
    `;

    const params = [SALARY_GRADE_ACTIONS];
    let paramIndex = 2;

    if (emp_id) {
      query += ` AND (at.emp_id = $${paramIndex} OR at.performed_by = $${paramIndex})`;
      params.push(emp_id);
      paramIndex++;
    }

    if (entity_type) {
      query += ` AND at.entity_type = $${paramIndex}`;
      params.push(entity_type);
      paramIndex++;
    }

    if (action) {
      query += ` AND at.action = $${paramIndex}`;
      params.push(action);
      paramIndex++;
    }

    if (date_from) {
      query += ` AND at.created_at >= $${paramIndex}`;
      params.push(date_from);
      paramIndex++;
    }

    if (date_to) {
      query += ` AND at.created_at <= $${paramIndex}::date + interval '1 day'`;
      params.push(date_to);
      paramIndex++;
    }

    query += ' ORDER BY at.created_at DESC';

    const result = await pool.query(query, params);

    // Format rows for CSV
    const csvRows = result.rows.map(row => ({
      id: row.id,
      timestamp: row.created_at,
      action: row.action,
      entity_type: row.entity_type || '',
      entity_id: row.entity_id || '',
      subject_emp_id: row.emp_id || '',
      subject_name: row.subject_first_name
        ? `${row.subject_first_name} ${row.subject_last_name}`
        : (row.emp_id || ''),
      performed_by: row.performed_by || '',
      performer_name: row.performer_first_name
        ? `${row.performer_first_name} ${row.performer_last_name}`
        : (row.performed_by || ''),
      old_value: row.old_value
        ? JSON.stringify(row.old_value)
        : (row.details ? JSON.stringify(row.details) : ''),
      new_value: row.new_value ? JSON.stringify(row.new_value) : ''
    }));

    const csv = stringify(csvRows, {
      header: true,
      columns: [
        'id', 'timestamp', 'action', 'entity_type', 'entity_id',
        'subject_emp_id', 'subject_name', 'performed_by', 'performer_name',
        'old_value', 'new_value'
      ]
    });

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=salary-grade-audit-trail.csv');
    res.send(csv);
  } catch (err) {
    console.error('GET /audit-trail/salary-grades/export error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
