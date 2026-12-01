const router = require('express').Router();
const path = require('path');
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HR_ROLES } = require('../middleware/access');
const { createDashboardUpdatesService } = require('../modules/core-hr/dashboard-updates-service');
const { createQmodsimAnalyticsService } = require('../modules/reporting/qmodsim-analytics-service');
const { createDocumentStorage } = require('../modules/compliance-records/document-storage');
const { createPdsComplianceService } = require('../modules/compliance-records/pds-compliance-service');

const complianceService = createPdsComplianceService({
  pool, storage: createDocumentStorage({ rootDir: path.join(__dirname, '..', 'uploads', 'documents') }),
});
const service = createDashboardUpdatesService(pool, { complianceService });
const qmodsimService = createQmodsimAnalyticsService(pool);

router.get('/updates', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(await service.getUpdates(req.user, req.query));
  } catch (err) {
    if (err.status && err.status < 500) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('GET /dashboard/updates error:', err);
    res.status(500).json({ error: 'Unable to load workforce requests.' });
  }
});

router.get('/qmodsim', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(await qmodsimService.getAnalysis());
  } catch (error) {
    console.error('[QMODSIM] Analytics unavailable:', error.code || error.name);
    res.setHeader('Retry-After', '5');
    if (error.code === 'QMODSIM_INSUFFICIENT_OBSERVATIONS') {
      return res.status(503).json({
        error: 'Insufficient model observations. Populate the QMODSIM observation tables and retry.',
        code: 'INSUFFICIENT_OBSERVATIONS',
      });
    }
    res.status(503).json({
      error: 'Synthetic model analytics are temporarily unavailable.',
      code: 'UNAVAILABLE',
    });
  }
});

module.exports = router;
