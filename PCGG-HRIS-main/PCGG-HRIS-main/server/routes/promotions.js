/**
 * Promotions Routes
 * 
 * Manages promotion tracks (requirements for moving between positions)
 * Part of the Salary Grade System
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const path = require('path');
const fs = require('fs');

// ============================================================================
// PROMOTION TRACKS API ENDPOINTS
// ============================================================================

// GET /api/promotion-tracks - List all promotion tracks
router.get('/promotion-tracks', authenticate, requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer'), async (req, res) => {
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
    console.error('GET /promotion-tracks error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/promotion-tracks/:id - Get single promotion track
router.get('/promotion-tracks/:id', authenticate, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        pr.*,
        fp.id as from_position_id,
        fp.title as from_position_title,
        fp.department as from_position_department,
        fp.education_requirement as from_education,
        fp.eligibility_requirement as from_eligibility,
        fsg.grade as from_grade,
        fsg.step as from_step,
        fsg.monthly_salary as from_salary,
        tp.id as to_position_id,
        tp.title as to_position_title,
        tp.department as to_position_department,
        tp.education_requirement as to_education,
        tp.eligibility_requirement as to_eligibility,
        tsg.grade as to_grade,
        tsg.step as to_step,
        tsg.monthly_salary as to_salary,
        (tsg.monthly_salary - fsg.monthly_salary) as salary_increase
      FROM promotion_requirements pr
      LEFT JOIN positions fp ON pr.from_position_id = fp.id
      LEFT JOIN salary_grades fsg ON fp.salary_grade_id = fsg.id
      LEFT JOIN positions tp ON pr.to_position_id = tp.id
      LEFT JOIN salary_grades tsg ON tp.salary_grade_id = tsg.id
      WHERE pr.id = $1
    `, [req.params.id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Promotion track not found.' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('GET /promotion-tracks/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/promotion-tracks - Create new promotion track (HR Admin only)
router.post('/promotion-tracks', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  const {
    from_position_id,
    to_position_id,
    min_years_service,
    min_training_hours,
    required_certifications,
    min_performance_rating,
    education,
    eligibility
  } = req.body;

  // Validate required fields
  if (!from_position_id || !to_position_id) {
    return res.status(400).json({ error: 'Both source position and target position are required fields. Please select both positions to create a promotion track.' });
  }

  try {
    // Validate positions exist
    const fromPosCheck = await pool.query(
      'SELECT p.*, sg.grade FROM positions p JOIN salary_grades sg ON p.salary_grade_id = sg.id WHERE p.id = $1',
      [from_position_id]
    );

    if (fromPosCheck.rows.length === 0) {
      return res.status(400).json({ error: `The selected source position (ID: ${from_position_id}) does not exist. Please select a valid position from the list.` });
    }

    const toPosCheck = await pool.query(
      'SELECT p.*, sg.grade FROM positions p JOIN salary_grades sg ON p.salary_grade_id = sg.id WHERE p.id = $1',
      [to_position_id]
    );

    if (toPosCheck.rows.length === 0) {
      return res.status(400).json({ error: `The selected target position (ID: ${to_position_id}) does not exist. Please select a valid position from the list.` });
    }

    // Validate salary grade hierarchy (to_position must have higher grade)
    const fromGrade = fromPosCheck.rows[0].grade;
    const toGrade = toPosCheck.rows[0].grade;

    if (toGrade <= fromGrade) {
      return res.status(400).json({ 
        error: `The target position must have a higher salary grade than the source position. Source position is SG ${fromGrade}, but target position is SG ${toGrade}. Please select a target position with a higher salary grade.` 
      });
    }

    // Check for duplicate track
    const duplicateCheck = await pool.query(
      'SELECT id FROM promotion_requirements WHERE from_position_id = $1 AND to_position_id = $2',
      [from_position_id, to_position_id]
    );

    if (duplicateCheck.rows.length > 0) {
      return res.status(409).json({ 
        error: `A promotion track from "${fromPosCheck.rows[0].title}" to "${toPosCheck.rows[0].title}" already exists. Each position pair can only have one promotion track.` 
      });
    }

    // Generate unique req_id (max 20 chars)
    const req_id = `REQ${Date.now().toString().slice(-10)}`;

    // Create promotion track
    const result = await pool.query(`
      INSERT INTO promotion_requirements (
        req_id, from_position_id, to_position_id, min_years_service, 
        min_training_hours, required_certifications, min_performance_rating,
        education, eligibility
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *
    `, [
      req_id,
      from_position_id,
      to_position_id,
      min_years_service || null,
      min_training_hours || null,
      required_certifications ? JSON.stringify(required_certifications) : null,
      min_performance_rating || null,
      education || null,
      eligibility || null
    ]);

    // Log to audit trail
    try {
      await pool.query(
        `INSERT INTO audit_trail (action, entity_type, entity_id, performed_by, details)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          'CREATE_PROMOTION_TRACK',
          'promotion_track',
          result.rows[0].id,
          req.user.emp_id,
          JSON.stringify({
            from_position: fromPosCheck.rows[0].title,
            to_position: toPosCheck.rows[0].title
          })
        ]
      );
    } catch (auditErr) {
      console.error('Audit trail error:', auditErr);
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /promotion-tracks error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/promotion-tracks/:id - Update promotion track (HR Admin only)
router.put('/promotion-tracks/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  const {
    from_position_id,
    to_position_id,
    min_years_service,
    min_training_hours,
    required_certifications,
    min_performance_rating,
    education,
    eligibility
  } = req.body;

  try {
    // Check if track exists
    const existingTrack = await pool.query(
      'SELECT * FROM promotion_requirements WHERE id = $1',
      [req.params.id]
    );

    if (existingTrack.rows.length === 0) {
      return res.status(404).json({ error: 'The promotion track you are trying to update does not exist. It may have been deleted.' });
    }

    // If positions are being changed, validate them
    if (from_position_id || to_position_id) {
      const finalFromPosId = from_position_id || existingTrack.rows[0].from_position_id;
      const finalToPosId = to_position_id || existingTrack.rows[0].to_position_id;

      // Validate positions exist
      const fromPosCheck = await pool.query(
        'SELECT p.*, sg.grade FROM positions p JOIN salary_grades sg ON p.salary_grade_id = sg.id WHERE p.id = $1',
        [finalFromPosId]
      );

      const toPosCheck = await pool.query(
        'SELECT p.*, sg.grade FROM positions p JOIN salary_grades sg ON p.salary_grade_id = sg.id WHERE p.id = $1',
        [finalToPosId]
      );

      if (fromPosCheck.rows.length === 0 || toPosCheck.rows.length === 0) {
        return res.status(400).json({ error: 'One or both of the selected positions do not exist. Please select valid positions from the list.' });
      }

      // Validate salary grade hierarchy
      const fromGrade = fromPosCheck.rows[0].grade;
      const toGrade = toPosCheck.rows[0].grade;

      if (toGrade <= fromGrade) {
        return res.status(400).json({ 
          error: `The target position must have a higher salary grade than the source position. Source position is SG ${fromGrade}, but target position is SG ${toGrade}. Please select a target position with a higher salary grade.` 
        });
      }

      // Check for duplicate (excluding current track)
      const duplicateCheck = await pool.query(
        'SELECT id FROM promotion_requirements WHERE from_position_id = $1 AND to_position_id = $2 AND id != $3',
        [finalFromPosId, finalToPosId, req.params.id]
      );

      if (duplicateCheck.rows.length > 0) {
        return res.status(409).json({ 
          error: `A promotion track from "${fromPosCheck.rows[0].title}" to "${toPosCheck.rows[0].title}" already exists. Each position pair can only have one promotion track.` 
        });
      }
    }

    // Update promotion track
    const result = await pool.query(`
      UPDATE promotion_requirements 
      SET from_position_id = COALESCE($2, from_position_id),
          to_position_id = COALESCE($3, to_position_id),
          min_years_service = COALESCE($4, min_years_service),
          min_training_hours = COALESCE($5, min_training_hours),
          required_certifications = COALESCE($6, required_certifications),
          min_performance_rating = COALESCE($7, min_performance_rating),
          education = COALESCE($8, education),
          eligibility = COALESCE($9, eligibility)
      WHERE id = $1
      RETURNING *
    `, [
      req.params.id,
      from_position_id,
      to_position_id,
      min_years_service,
      min_training_hours,
      required_certifications ? JSON.stringify(required_certifications) : null,
      min_performance_rating,
      education,
      eligibility
    ]);

    // Log to audit trail
    try {
      await pool.query(
        `INSERT INTO audit_trail (action, entity_type, entity_id, performed_by, details)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          'UPDATE_PROMOTION_TRACK',
          'promotion_track',
          req.params.id,
          req.user.emp_id,
          JSON.stringify({ updated_fields: Object.keys(req.body) })
        ]
      );
    } catch (auditErr) {
      console.error('Audit trail error:', auditErr);
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('PUT /promotion-tracks/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// DELETE /api/promotion-tracks/:id - Delete promotion track (HR Admin only)
router.delete('/promotion-tracks/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    // Check if track exists
    const trackCheck = await pool.query(
      'SELECT * FROM promotion_requirements WHERE id = $1',
      [req.params.id]
    );

    if (trackCheck.rows.length === 0) {
      return res.status(404).json({ error: 'The promotion track you are trying to delete does not exist. It may have already been deleted.' });
    }

    // Delete promotion track
    await pool.query('DELETE FROM promotion_requirements WHERE id = $1', [req.params.id]);

    // Log to audit trail
    try {
      await pool.query(
        `INSERT INTO audit_trail (action, entity_type, entity_id, performed_by, details)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          'DELETE_PROMOTION_TRACK',
          'promotion_track',
          req.params.id,
          req.user.emp_id,
          JSON.stringify({ deleted_track_id: req.params.id })
        ]
      );
    } catch (auditErr) {
      console.error('Audit trail error:', auditErr);
    }

    res.json({ message: 'Promotion track deleted successfully.' });
  } catch (err) {
    console.error('DELETE /promotion-tracks/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/promotion-tracks/from-position/:positionId - Get available promotion paths
router.get('/promotion-tracks/from-position/:positionId', authenticate, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        pr.*,
        tp.id as to_position_id,
        tp.title as to_position_title,
        tp.department as to_position_department,
        tsg.grade as to_grade,
        tsg.step as to_step,
        tsg.monthly_salary as to_salary,
        fp.title as from_position_title,
        fsg.monthly_salary as from_salary,
        (tsg.monthly_salary - fsg.monthly_salary) as salary_increase
      FROM promotion_requirements pr
      JOIN positions fp ON pr.from_position_id = fp.id
      JOIN salary_grades fsg ON fp.salary_grade_id = fsg.id
      JOIN positions tp ON pr.to_position_id = tp.id
      JOIN salary_grades tsg ON tp.salary_grade_id = tsg.id
      WHERE pr.from_position_id = $1
      ORDER BY tsg.grade ASC, tp.title ASC
    `, [req.params.positionId]);

    res.json(result.rows);
  } catch (err) {
    console.error('GET /promotion-tracks/from-position/:positionId error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
