/**
 * Training & Promotion Routes
 * 
 * GET  /api/training               — Get training records (filters: emp_id, status)
 * POST /api/training               — Add training record
 * PUT  /api/training/:id           — Update training record
 * GET  /api/training/promotions    — Get promotion requirements
 * POST /api/training/promotions    — Add promotion requirement
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

const HR_ROLES = ['Super Administrator', 'HR Administrator', 'Payroll Officer'];

// GET /api/training?emp_id=PCGG-2024-001&status=Verified
router.get('/', authenticate, async (req, res) => {
  try {
    let query = 'SELECT * FROM training_records WHERE 1=1';
    const params = [];
    let paramCount = 0;

    const isPrivileged = HR_ROLES.includes(req.user.role);
    if (!isPrivileged) {
      paramCount++;
      query += ` AND emp_id = $${paramCount}`;
      params.push(req.user.emp_id);
    } else if (req.query.emp_id) {
      paramCount++;
      query += ` AND emp_id = $${paramCount}`;
      params.push(req.query.emp_id);
    }

    if (req.query.status) {
      paramCount++;
      query += ` AND status = $${paramCount}`;
      params.push(req.query.status);
    }

    query += ' ORDER BY date_completed DESC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /training error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/training
router.post('/', authenticate, async (req, res) => {
  const { training_id, emp_id, title, provider, type, date_completed, hours, certificate_no, status } = req.body;

  const isHR = ['Super Administrator', 'HR Administrator'].includes(req.user.role);
  if (!isHR && emp_id && emp_id !== req.user.emp_id) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  const targetEmpId = isHR ? emp_id : req.user.emp_id;

  try {
    const result = await pool.query(
      `INSERT INTO training_records (training_id, emp_id, title, provider, type, date_completed, hours, certificate_no, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [training_id, targetEmpId, title, provider, type, date_completed, hours, certificate_no, status || 'Pending']
    );

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          targetEmpId,
          'TRAINING_CREATED',
          'training_record',
          training_id,
          JSON.stringify({ title, provider, type, hours }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /training error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/training/:id
router.put('/:id', authenticate, async (req, res) => {
  const data = req.body;

  try {
    // Get old values before update
    const oldRecord = await pool.query(
      'SELECT * FROM training_records WHERE training_id = $1',
      [req.params.id]
    );

    if (oldRecord.rows.length === 0) {
      return res.status(404).json({ error: 'Training record not found.' });
    }

    const record = oldRecord.rows[0];
    const isHR = ['Super Administrator', 'HR Administrator'].includes(req.user.role);

    // IDOR prevention: non-HR users can only update their own records
    if (!isHR && record.emp_id !== req.user.emp_id) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    // Non-HR users cannot set status to Verified or Rejected — only HR can verify
    const hrOnlyStatuses = ['Verified', 'Rejected'];
    if (!isHR && data.status && hrOnlyStatuses.includes(data.status)) {
      return res.status(403).json({ error: 'Only HR can verify or reject training records.' });
    }

    const result = await pool.query(
      `UPDATE training_records SET
        title = COALESCE($2, title),
        provider = COALESCE($3, provider),
        type = COALESCE($4, type),
        date_completed = COALESCE($5, date_completed),
        hours = COALESCE($6, hours),
        certificate_no = COALESCE($7, certificate_no),
        status = COALESCE($8, status)
       WHERE training_id = $1
       RETURNING *`,
      [req.params.id, data.title, data.provider, data.type, data.date_completed, data.hours, data.certificate_no, data.status]
    );

    // Audit logging
    try {
      const oldValue = {
        title: oldRecord.rows[0].title,
        provider: oldRecord.rows[0].provider,
        type: oldRecord.rows[0].type,
        status: oldRecord.rows[0].status,
        hours: oldRecord.rows[0].hours
      };
      const newValue = {
        title: result.rows[0].title,
        provider: result.rows[0].provider,
        type: result.rows[0].type,
        status: result.rows[0].status,
        hours: result.rows[0].hours
      };

      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          result.rows[0].emp_id,
          'TRAINING_UPDATED',
          'training_record',
          req.params.id,
          JSON.stringify(oldValue),
          JSON.stringify(newValue),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('PUT /training/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/training/promotions — read-only promotion rules (all authenticated users for self-assessment)
router.get('/promotions', authenticate, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        pr.*,
        fp.id as from_position_id,
        fp.title as from_position_title,
        fp.department as from_position_department,
        fsg.grade as from_grade,
        fsg.step as from_step,
        fsg.monthly_salary as from_salary,
        tp.id as to_position_id,
        tp.title as to_position_title,
        tp.department as to_position_department,
        tsg.grade as to_grade,
        tsg.step as to_step,
        tsg.monthly_salary as to_salary,
        (tsg.monthly_salary - fsg.monthly_salary) as salary_increase
      FROM promotion_requirements pr
      LEFT JOIN positions fp ON pr.from_position_id = fp.id
      LEFT JOIN salary_grades fsg ON fp.salary_grade_id = fsg.id
      LEFT JOIN positions tp ON pr.to_position_id = tp.id
      LEFT JOIN salary_grades tsg ON tp.salary_grade_id = tsg.id
      ORDER BY pr.created_at DESC
    `);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /training/promotions error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/training/promotions
router.post('/promotions', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  const { req_id, target_position, from_position, min_years_service, min_training_hours, required_certifications, min_performance_rating, education, eligibility } = req.body;

  try {
    const result = await pool.query(
      `INSERT INTO promotion_requirements (req_id, target_position, from_position, min_years_service, min_training_hours, required_certifications, min_performance_rating, education, eligibility)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [req_id, target_position, from_position, min_years_service, min_training_hours,
       JSON.stringify(required_certifications), min_performance_rating, education, eligibility]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /training/promotions error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
