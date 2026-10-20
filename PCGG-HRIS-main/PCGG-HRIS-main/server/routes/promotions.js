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
const {
  createPromotionService,
  PROMOTION_MANAGE_ROLES,
  PROMOTION_LIST_ROLES,
} = require('../modules/core-hr/promotion-service');

const promotionService = createPromotionService(pool);

function sendError(res, err, label) {
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
  console.error(label, err);
  return res.status(500).json({ error: 'An internal server error occurred.' });
}

// ============================================================================
// PROMOTION TRACKS API ENDPOINTS
// ============================================================================

// GET /api/promotion-tracks - List all promotion tracks
router.get('/promotion-tracks', authenticate, requireRole(...PROMOTION_LIST_ROLES), async (req, res) => {
  try {
    res.json(await promotionService.listTracks());
  } catch (err) {
    sendError(res, err, 'GET /promotion-tracks error:');
  }
});

// GET /api/promotion-tracks/:id - Get single promotion track
router.get('/promotion-tracks/:id', authenticate, async (req, res) => {
  try {
    const track = await promotionService.getTrack(req.params.id);
    if (!track) return res.status(404).json({ error: 'Promotion track not found.' });
    res.json(track);
  } catch (err) {
    sendError(res, err, 'GET /promotion-tracks/:id error:');
  }
});

// POST /api/promotion-tracks - Create new promotion track (HR Admin only)
router.post('/promotion-tracks', authenticate, requireRole(...PROMOTION_MANAGE_ROLES), async (req, res) => {
  const { from_position_id, to_position_id } = req.body;

  // Validate required fields
  if (!from_position_id || !to_position_id) {
    return res.status(400).json({ error: 'Both source position and target position are required fields. Please select both positions to create a promotion track.' });
  }

  try {
    res.status(201).json(await promotionService.createTrack(req.user, req.body));
  } catch (err) {
    sendError(res, err, 'POST /promotion-tracks error:');
  }
});

// PUT /api/promotion-tracks/:id - Update promotion track (HR Admin only)
router.put('/promotion-tracks/:id', authenticate, requireRole(...PROMOTION_MANAGE_ROLES), async (req, res) => {
  try {
    res.json(await promotionService.updateTrack(req.user, req.params.id, req.body));
  } catch (err) {
    sendError(res, err, 'PUT /promotion-tracks/:id error:');
  }
});

// DELETE /api/promotion-tracks/:id - Delete promotion track (HR Admin only)
router.delete('/promotion-tracks/:id', authenticate, requireRole(...PROMOTION_MANAGE_ROLES), async (req, res) => {
  try {
    await promotionService.removeTrack(req.user, req.params.id);
    res.json({ message: 'Promotion track deleted successfully.' });
  } catch (err) {
    sendError(res, err, 'DELETE /promotion-tracks/:id error:');
  }
});

// GET /api/promotion-tracks/from-position/:positionId - Get available promotion paths
router.get('/promotion-tracks/from-position/:positionId', authenticate, async (req, res) => {
  try {
    res.json(await promotionService.listFromPosition(req.params.positionId));
  } catch (err) {
    sendError(res, err, 'GET /promotion-tracks/from-position/:positionId error:');
  }
});

module.exports = router;
