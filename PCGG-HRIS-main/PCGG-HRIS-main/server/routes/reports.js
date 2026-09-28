/**
 * Reports Routes - Salary Grade Analytics
 *
 * GET /api/reports/salary-distribution          — Employee count & stats by salary grade
 * GET /api/reports/position-assignments         — Employee count by position (incl. vacant)
 * GET /api/reports/payroll-cost                 — Payroll cost by dept and salary grade
 * GET /api/reports/step-increment-eligibility   — Employees eligible for step increment
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate } = require('../middleware/auth');

// GET /api/reports/salary-distribution
router.get('/salary-distribution', authenticate, async (req, res) => {
  try {
    const { department, status } = req.query;

    let whereClause = 'WHERE e.salary_grade_id IS NOT NULL';
    const params = [];
    let paramIdx = 1;

    if (department) {
      whereClause += ` AND e.department = $${paramIdx++}`;
      params.push(department);
    }
    if (status) {
      whereClause += ` AND e.status = $${paramIdx++}`;
      params.push(status);
    }

    // Employee count and salary stats by grade
    const byGrade = await pool.query(`
      SELECT
        sg.grade,
        COUNT(e.emp_id) as employee_count,
        MIN(sg2.monthly_salary) as min_salary,
        MAX(sg2.monthly_salary) as max_salary,
        AVG(sg2.monthly_salary) as avg_salary,
        PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY sg2.monthly_salary) as median_salary
      FROM employees e
      JOIN salary_grades sg ON e.salary_grade_id = sg.id AND sg.step = e.step
      JOIN salary_grades sg2 ON sg2.grade = sg.grade
      ${whereClause}
      GROUP BY sg.grade
      ORDER BY sg.grade ASC
    `, params);

    // Overall stats
    const overall = await pool.query(`
      SELECT
        COUNT(e.emp_id) as total_employees,
        MIN(sg.monthly_salary) as min_salary,
        MAX(sg.monthly_salary) as max_salary,
        AVG(sg.monthly_salary) as avg_salary,
        PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY sg.monthly_salary) as median_salary
      FROM employees e
      JOIN salary_grades sg ON e.salary_grade_id = sg.id AND sg.step = e.step
      ${whereClause}
    `, params);

    res.json({
      by_grade: byGrade.rows.map(r => ({
        grade: r.grade,
        employee_count: parseInt(r.employee_count),
        min_salary: parseFloat(r.min_salary || 0),
        max_salary: parseFloat(r.max_salary || 0),
        avg_salary: parseFloat(r.avg_salary || 0),
        median_salary: parseFloat(r.median_salary || 0)
      })),
      overall: {
        total_employees: parseInt(overall.rows[0]?.total_employees || 0),
        min_salary: parseFloat(overall.rows[0]?.min_salary || 0),
        max_salary: parseFloat(overall.rows[0]?.max_salary || 0),
        avg_salary: parseFloat(overall.rows[0]?.avg_salary || 0),
        median_salary: parseFloat(overall.rows[0]?.median_salary || 0)
      }
    });
  } catch (err) {
    console.error('GET /reports/salary-distribution error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/reports/position-assignments
router.get('/position-assignments', authenticate, async (req, res) => {
  try {
    const { department } = req.query;

    let deptFilter = '';
    const params = [];

    if (department) {
      deptFilter = `AND (p.department = $1 OR e.department = $1)`;
      params.push(department);
    }

    const result = await pool.query(`
      SELECT
        p.id as position_id,
        p.title as position_title,
        p.department,
        sg.grade,
        sg.monthly_salary,
        COUNT(e.emp_id) as employee_count,
        COUNT(CASE WHEN e.status = 'Active' THEN 1 END) as active_count
      FROM positions p
      LEFT JOIN salary_grades sg ON p.salary_grade_id = sg.id
      LEFT JOIN employees e ON e.position_id = p.id
      WHERE p.is_active = true ${deptFilter}
      GROUP BY p.id, p.title, p.department, sg.grade, sg.monthly_salary
      ORDER BY sg.grade ASC NULLS LAST, p.title ASC
    `, params);

    res.json(result.rows.map(r => ({
      position_id: r.position_id,
      position_title: r.position_title,
      department: r.department,
      grade: r.grade,
      monthly_salary: r.monthly_salary ? parseFloat(r.monthly_salary) : null,
      employee_count: parseInt(r.employee_count),
      active_count: parseInt(r.active_count),
      is_vacant: parseInt(r.employee_count) === 0
    })));
  } catch (err) {
    console.error('GET /reports/position-assignments error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/reports/payroll-cost
router.get('/payroll-cost', authenticate, async (req, res) => {
  try {
    const { department } = req.query;

    let deptFilter = '';
    const params = [];

    if (department) {
      deptFilter = `AND e.department = $1`;
      params.push(department);
    }

    // Cost by department
    const byDept = await pool.query(`
      SELECT
        e.department,
        COUNT(e.emp_id) as employee_count,
        SUM(sg.monthly_salary) as total_monthly_cost,
        AVG(sg.monthly_salary) as avg_monthly_salary
      FROM employees e
      JOIN salary_grades sg ON e.salary_grade_id = sg.id AND sg.step = e.step
      WHERE e.status = 'Active' ${deptFilter}
      GROUP BY e.department
      ORDER BY total_monthly_cost DESC
    `, params);

    // Cost by salary grade
    const byGrade = await pool.query(`
      SELECT
        sg.grade,
        COUNT(e.emp_id) as employee_count,
        SUM(sg.monthly_salary) as total_monthly_cost,
        sg.monthly_salary as unit_salary
      FROM employees e
      JOIN salary_grades sg ON e.salary_grade_id = sg.id AND sg.step = e.step
      WHERE e.status = 'Active' ${deptFilter}
      GROUP BY sg.grade, sg.monthly_salary
      ORDER BY sg.grade ASC
    `, params);

    // Grand total
    const total = await pool.query(`
      SELECT SUM(sg.monthly_salary) as grand_total
      FROM employees e
      JOIN salary_grades sg ON e.salary_grade_id = sg.id AND sg.step = e.step
      WHERE e.status = 'Active' ${deptFilter}
    `, params);

    res.json({
      by_department: byDept.rows.map(r => ({
        department: r.department,
        employee_count: parseInt(r.employee_count),
        total_monthly_cost: parseFloat(r.total_monthly_cost || 0),
        avg_monthly_salary: parseFloat(r.avg_monthly_salary || 0)
      })),
      by_grade: byGrade.rows.map(r => ({
        grade: r.grade,
        employee_count: parseInt(r.employee_count),
        total_monthly_cost: parseFloat(r.total_monthly_cost || 0),
        unit_salary: parseFloat(r.unit_salary || 0)
      })),
      grand_total_monthly: parseFloat(total.rows[0]?.grand_total || 0)
    });
  } catch (err) {
    console.error('GET /reports/payroll-cost error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/reports/step-increment-eligibility
router.get('/step-increment-eligibility', authenticate, async (req, res) => {
  try {
    const { department } = req.query;

    let deptFilter = '';
    const params = [];

    if (department) {
      deptFilter = `AND e.department = $1`;
      params.push(department);
    }

    const result = await pool.query(`
      SELECT
        e.emp_id,
        e.first_name,
        e.last_name,
        e.department,
        e.step as current_step,
        sg.grade,
        sg.monthly_salary as current_salary,
        p.title as position_title,
        CASE WHEN sg.grade = 33 THEN 2 ELSE 8 END as max_step,
        (CASE WHEN sg.grade = 33 THEN 2 ELSE 8 END) - e.step as steps_remaining
      FROM employees e
      JOIN salary_grades sg ON e.salary_grade_id = sg.id AND sg.step = e.step
      LEFT JOIN positions p ON e.position_id = p.id
      WHERE e.status = 'Active'
        AND e.salary_grade_id IS NOT NULL
        AND e.step < (CASE WHEN sg.grade = 33 THEN 2 ELSE 8 END)
        ${deptFilter}
      ORDER BY e.department ASC, e.last_name ASC, e.first_name ASC
    `, params);

    // Try to get last increment date from audit_trail
    const empIds = result.rows.map(r => r.emp_id);
    let lastIncrementMap = {};

    if (empIds.length > 0) {
      try {
        const auditResult = await pool.query(`
          SELECT emp_id, MAX(created_at) as last_increment_date
          FROM audit_trail
          WHERE action = 'STEP_INCREMENT' AND emp_id = ANY($1)
          GROUP BY emp_id
        `, [empIds]);

        auditResult.rows.forEach(r => {
          lastIncrementMap[r.emp_id] = r.last_increment_date;
        });
      } catch (auditErr) {
        // audit_trail may not exist or have different schema — graceful fallback
      }
    }

    res.json(result.rows.map(r => ({
      emp_id: r.emp_id,
      first_name: r.first_name,
      last_name: r.last_name,
      department: r.department,
      position_title: r.position_title,
      grade: r.grade,
      current_step: r.current_step,
      max_step: r.max_step,
      steps_remaining: r.steps_remaining,
      current_salary: parseFloat(r.current_salary || 0),
      last_increment_date: lastIncrementMap[r.emp_id] || null
    })));
  } catch (err) {
    console.error('GET /reports/step-increment-eligibility error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
