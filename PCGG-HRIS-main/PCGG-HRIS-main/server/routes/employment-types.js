/**
 * Employment Types Routes
 *
 * Manages the CSC appointment statuses (Permanent, Temporary, Casual,
 * Contractual, Co-terminus, Contract of Service, Special Legal Counsel, ...).
 *
 * Employment Type is a property of the plantilla position, so positions
 * reference these rows and each employee inherits the type of the position
 * they occupy.
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const {
  createEmploymentTypeService,
  EMPLOYMENT_TYPE_MANAGE_ROLES: MANAGE_ROLES,
} = require('../modules/core-hr/employment-type-service');

const employmentTypeService = createEmploymentTypeService(pool);

function sendError(res, err, label) {
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
  console.error(label, err);
  return res.status(500).json({ error: 'An internal server error occurred.' });
}

// GET /api/employment-types - List employment types with usage counts
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await employmentTypeService.list(req.query));
  } catch (err) {
    sendError(res, err, 'GET /employment-types error:');
  }
});

// GET /api/employment-types/:id - Single employment type
router.get('/:id', authenticate, async (req, res) => {
  try {
    const type = await employmentTypeService.getById(req.params.id);
    if (!type) return res.status(404).json({ error: 'Employment type not found.' });
    res.json(type);
  } catch (err) {
    sendError(res, err, 'GET /employment-types/:id error:');
  }
});

// POST /api/employment-types - Create
router.post('/', authenticate, requireRole(...MANAGE_ROLES), async (req, res) => {
  const { name } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Employment type name is required.' });
  }

  try {
    res.status(201).json(await employmentTypeService.create(req.user, req.body));
  } catch (err) {
    sendError(res, err, 'POST /employment-types error:');
  }
});

// PUT /api/employment-types/:id - Update
router.put('/:id', authenticate, requireRole(...MANAGE_ROLES), async (req, res) => {
  try {
    res.json(await employmentTypeService.update(req.user, req.params.id, req.body));
  } catch (err) {
    sendError(res, err, 'PUT /employment-types/:id error:');
  }
});

// DELETE /api/employment-types/:id - Delete (blocked while referenced)
router.delete('/:id', authenticate, requireRole(...MANAGE_ROLES), async (req, res) => {
  try {
    await employmentTypeService.remove(req.user, req.params.id);
    res.json({ message: 'Employment type deleted successfully.' });
  } catch (err) {
    sendError(res, err, 'DELETE /employment-types/:id error:');
  }
});

module.exports = router;
