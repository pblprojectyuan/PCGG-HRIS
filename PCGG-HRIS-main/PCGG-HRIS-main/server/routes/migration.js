/**
 * Migration Routes
 * 
 * Manages salary grade system migration, status, rollback, and logging
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createMigrationService } = require('../modules/migration/migration-service');

const migrationService = createMigrationService(pool);

// GET /api/migration/status - Check migration status
router.get('/status', authenticate, requireRole('Super Administrator'), async (req, res) => {
  try {
    res.json(await migrationService.getStatus());
  } catch (err) {
    console.error('GET /migration/status error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/migration/log - Get migration log entries
router.get('/log', authenticate, requireRole('Super Administrator'), async (req, res) => {
  try {
    res.json(await migrationService.listLog(req.query));
  } catch (err) {
    console.error('GET /migration/log error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/migration/salary-grades - Execute salary grade migration (Super Admin only)
router.post('/salary-grades', authenticate, requireRole('Super Administrator'), async (req, res) => {
  try {
    const { status, body } = await migrationService.runSalaryGradeMigration(req.user, req.body);
    res.status(status).json(body);
  } catch (err) {
    console.error('POST /migration/salary-grades error:', err);
    res.status(500).json({
      success: false,
      employeesMigrated: 0,
      positionsCreated: 0,
      errors: ['An internal server error occurred.'],
      log: []
    });
  }
});

// POST /api/migration/rollback - Rollback migration (Super Admin only)
router.post('/rollback', authenticate, requireRole('Super Administrator'), async (req, res) => {
  try {
    res.json(await migrationService.rollbackMigration(req.user));
  } catch (err) {
    console.error('POST /migration/rollback error:', err);
    res.status(500).json({
      success: false,
      restoredCount: 0,
      error: 'An internal server error occurred.'
    });
  }
});

module.exports = router;
