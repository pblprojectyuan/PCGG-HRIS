/**
 * License Lookup Routes
 *
 * Backs the License Type and Issuing Authority dropdowns on the
 * License Renewals page. Both are simple admin-managed lists, so they
 * share one router factory.
 */
const express = require('express');
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createLicenseLookupService } = require('../modules/compliance-records/license-lookup-service');

const MANAGE_ROLES = ['Super Administrator', 'HR Administrator'];

/**
 * Build a CRUD router for a lookup table.
 *
 * @param {object} cfg
 * @param {string} cfg.table        - Table name
 * @param {string} cfg.label        - Human readable singular label for messages
 * @param {string} cfg.usageColumn  - employee_licenses column that stores this value (by name)
 * @param {string[]} cfg.extraFields - Additional editable columns beyond the shared ones
 */
function buildLookupRouter({ table, label, usageColumn, extraFields = [] }) {
  const router = express.Router();
  const lookupService = createLicenseLookupService(pool, { table, label, usageColumn, extraFields });

  // Forwards client-safe service errors (status < 500); everything else is a generic 500.
  function sendError(res, err, routeLabel) {
    if (err.status && err.status < 500) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error(`${routeLabel} error:`, err);
    return res.status(500).json({ error: 'An internal server error occurred.' });
  }

  // GET / - list with usage counts
  router.get('/', authenticate, async (req, res) => {
    try {
      res.json(await lookupService.list(req.query));
    } catch (err) {
      sendError(res, err, `GET /${table}`);
    }
  });

  // POST / - create
  router.post('/', authenticate, requireRole(...MANAGE_ROLES), async (req, res) => {
    try {
      res.status(201).json(await lookupService.create(req.user, req.body));
    } catch (err) {
      sendError(res, err, `POST /${table}`);
    }
  });

  // PUT /:id - update
  router.put('/:id', authenticate, requireRole(...MANAGE_ROLES), async (req, res) => {
    try {
      res.json(await lookupService.update(req.user, req.params.id, req.body));
    } catch (err) {
      sendError(res, err, `PUT /${table}/:id`);
    }
  });

  // DELETE /:id - blocked while referenced by licence records
  router.delete('/:id', authenticate, requireRole(...MANAGE_ROLES), async (req, res) => {
    try {
      await lookupService.remove(req.user, req.params.id);
      res.json({ message: `${label} deleted successfully.` });
    } catch (err) {
      sendError(res, err, `DELETE /${table}/:id`);
    }
  });

  return router;
}

module.exports = {
  licenseTypesRouter: buildLookupRouter({
    table: 'license_types',
    label: 'License type',
    usageColumn: 'license_type'
  }),
  issuingAuthoritiesRouter: buildLookupRouter({
    table: 'issuing_authorities',
    label: 'Issuing authority',
    usageColumn: 'issuing_authority',
    extraFields: ['abbreviation']
  })
};
