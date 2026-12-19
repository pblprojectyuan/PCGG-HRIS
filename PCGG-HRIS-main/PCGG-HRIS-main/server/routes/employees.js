/**
 * Employee Routes
 * 
 * GET    /api/employees         — List all employees
 * GET    /api/employees/:id     — Get single employee by emp_id
 * POST   /api/employees         — Create new employee
 * PUT    /api/employees/:id     — Update employee
 * DELETE /api/employees/:id     — Soft delete (set status to Inactive)
 */
const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const multer = require('multer');
const XLSX = require('xlsx');
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const {
  HR_ROLES,
  canManageEmployees,
  canAccessEmployee,
  isSelf,
  stripPrivilegedEmployeeFields,
  stripPrivilegedPDSFields,
} = require('../middleware/access');
const { validateEmployee } = require('../middleware/validate');
const { sanitizePDS } = require('../utils/pdsValidation');
const { createEmployeeProfileService } = require('../modules/core-hr/employee-profile-service');
const { createEmployeeProvisioningService } = require('../modules/core-hr/employee-provisioning-service');
const { createEmployeePdsXlsxImportService } = require('../modules/core-hr/employee-pds-xlsx-import-service');
const { createEmployeeDirectoryService } = require('../modules/core-hr/employee-directory-service');
const { createEmployeeDeploymentService } = require('../modules/core-hr/employee-deployment-service');
const { createEmployeeUpdateService } = require('../modules/core-hr/employee-update-service');
const { createEmployeeLifecycleService } = require('../modules/core-hr/employee-lifecycle-service');
const { createEmployeeReferenceService } = require('../modules/core-hr/employee-reference-service');
const { createEmployeeContactService } = require('../modules/core-hr/employee-contact-service');
const { resolveDeployment } = require('../modules/core-hr/deployment-service');
const { createIdentityService } = require('../modules/identity/identity-service');
const { createLeaveBalanceService } = require('../modules/leave/leave-balance-service');
const { createOutboxService } = require('../modules/outbox/outbox-service');
const { createEmployeeCreatedEvent } = require('../modules/core-hr/employee-events');
const { createDocumentStorage } = require('../modules/compliance-records/document-storage');
const { createEmployeeDocumentFolderService } = require('../modules/compliance-records/employee-document-folder-service');
const { createPdsComplianceService } = require('../modules/compliance-records/pds-compliance-service');

const employeeProfileService = createEmployeeProfileService(pool);
const employeePdsXlsxImportService = createEmployeePdsXlsxImportService(XLSX);
const pdsXlsxUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 10, fields: 4, fieldSize: 8 * 1024, parts: 16 },
  fileFilter: (req, file, callback) => {
    if (file.originalname.toLowerCase().endsWith('.xlsx')) return callback(null, true);
    callback(new Error('Only .xlsx files are accepted.'));
  },
});
const parsePdsUpload = (req, res, next) => pdsXlsxUpload.array('files', 10)(req, res, error => {
  if (!error) return next();
  if (error.code === 'LIMIT_FILE_SIZE' || error.code === 'LIMIT_FILE_COUNT') {
    return res.status(413).json({ error: 'PDS import accepts up to 10 files, each no larger than 2 MiB.' });
  }
  return res.status(400).json({ error: error.message || 'Invalid PDS upload.' });
});
const employeeDirectoryService = createEmployeeDirectoryService(pool);
const employeeDeploymentService = createEmployeeDeploymentService(pool, resolveDeployment);
const employeeIdentityService = createIdentityService({
  hashPassword: (password, rounds) => bcrypt.hash(password, rounds),
});
const employeeLeaveBalanceService = createLeaveBalanceService();
const employeeDocumentFolderService = createEmployeeDocumentFolderService({
  pool,
  storage: createDocumentStorage({ rootDir: require('path').join(__dirname, '..', 'uploads', 'documents') }),
});
const employeeOutboxService = createOutboxService();
const issueEmployeeVerification = (...args) => {
  const { issueEmailVerification } = require('../utils/auth-helpers');
  return issueEmailVerification(...args);
};
const employeeProvisioningService = createEmployeeProvisioningService({
  pool,
  resolveDeployment,
  identityService: employeeIdentityService,
  leaveBalanceService: employeeLeaveBalanceService,
  documentFolderService: employeeDocumentFolderService,
  complianceService: createPdsComplianceService({ pool }),
  outboxService: employeeOutboxService,
  createEmployeeCreatedEvent,
  issueEmailVerification: issueEmployeeVerification,
});
const employeeUpdateService = createEmployeeUpdateService({
  pool,
  resolveDeployment,
  identityService: employeeIdentityService,
  leaveBalanceService: employeeLeaveBalanceService,
  issueEmailVerification: issueEmployeeVerification,
});
const employeeLifecycleService = createEmployeeLifecycleService(pool, employeeIdentityService);
const employeeReferenceService = createEmployeeReferenceService(pool);
const employeeContactService = createEmployeeContactService(pool);

// GET /api/employees
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await employeeDirectoryService.list(req.user, req.query));
  } catch (err) {
    if (err.status === 413 && err.code === 'RESOURCE_LIMIT') {
      return res.status(413).json({ error: err.message, code: 'RESOURCE_LIMIT' });
    }
    // Pool/concurrency backpressure is a retryable 503, not a server fault.
    if (err.status === 503) {
      res.set('Retry-After', '5');
      return res.status(503).json({ error: err.message, code: 'UNAVAILABLE' });
    }
    console.error('GET /employees error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/employees/next-id — Returns the next unused sequential employee ID
router.get('/next-id', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.json(await employeeReferenceService.getNextIdentifiers());
  } catch (err) {
    console.error('GET /employees/next-id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/employees/pds-suggestions
// Returns the distinct values already in use across all employees for the
// free-text PDS §VIII lists (skills, non-academic distinctions, memberships).
// The form uses these for autocomplete and to reuse the canonical stored
// value ("Java Walkers") instead of creating near-duplicates
// ("java walkers"). Values are deduplicated case-insensitively, keeping the
// first-seen casing as canonical.
// NOTE: must be registered BEFORE '/:id' so Express doesn't treat
// 'pds-suggestions' as an employee id.
router.get('/pds-suggestions', authenticate, async (req, res) => {
  try {
    res.json(await employeeReferenceService.getPdsSuggestions());
  } catch (err) {
    console.error('GET /employees/pds-suggestions error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

router.post('/pds-import/preview', authenticate, requireRole(...HR_ROLES), parsePdsUpload, (req, res) => {
  if (!req.files?.length) return res.status(400).json({ error: 'Select at least one PDS workbook.' });
  try {
    const files = req.files.map(file => employeePdsXlsxImportService.parseBuffer(file.buffer, file.originalname));
    res.json({ files });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    console.error('PDS workbook preview error:', err);
    res.status(500).json({ error: 'Failed to process the PDS workbooks.' });
  }
});

// GET /api/employees/:id
router.get('/:id', authenticate, async (req, res) => {
  try {
    if (!(await canAccessEmployee(pool, req.user, req.params.id))) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const employee = await employeeProfileService.getByEmployeeId(req.params.id);
    if (!employee) {
      return res.status(404).json({ error: 'Employee not found.' });
    }

    res.json(employee);
  } catch (err) {
    console.error('GET /employees/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/employees
router.post('/', authenticate, requireRole(...HR_ROLES), validateEmployee, async (req, res) => {
  try {
    const result = await employeeProvisioningService.create(req.body, req.pdsChanges, req.user.emp_id);
    res.status(201).json(result);
  } catch (err) {
    if (err.log) console.error('POST /employees error:', err);
    const status = err.status || 500;
    res.status(status).json({ error: status === 500 ? 'An internal server error occurred.' : err.message });
  }
});

// POST /api/employees/deploy — change an employee's ACTUAL deployment
// location (department / division / optional sub unit) WITHOUT touching
// their official plantilla assignment (plantilla_id, official_* columns).
// `is_detached_deployment` is a generated column so it updates itself.
router.post('/deploy', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const result = await employeeDeploymentService.update(req.body);
    if (!result) return res.status(404).json({ error: 'Employee not found.' });
    res.json(result);
  } catch (err) {
    console.error('POST /employees/deploy error:', err);
    const status = err.status || 500;
    res.status(status).json({ error: status === 500 ? 'An internal server error occurred.' : err.message });
  }
});

// PATCH /api/employees/:id/contact — updates only PDS email, mobile and
// telephone; no other PDS field is read from the request or rewritten.
router.patch('/:id/contact', authenticate, async (req, res) => {
  if (!isSelf(req.user, req.params.id) && !canManageEmployees(req.user)) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  try {
    const contact = await employeeContactService.update(req.params.id, req.body);
    if (!contact) return res.status(404).json({ error: 'Employee not found.' });
    res.json({ message: 'Contact details updated.', contact });
  } catch (err) {
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    console.error('PATCH /employees/:id/contact error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/employees/:id
router.put('/:id', authenticate, validateEmployee, async (req, res) => {
  const targetId = req.params.id;
  const isOwnProfile = isSelf(req.user, targetId);
  const canManage = canManageEmployees(req.user);

  if (!canManage) {
    if (!isOwnProfile) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    req.body = stripPrivilegedEmployeeFields(req.body);
    if (req.body.pds === null) return res.status(403).json({ error: 'Only HR may clear the complete PDS record.' });

    // PDS Item 1 — a self-service edit may update contact info, education,
    // work experience, etc., but not the official identity fields (name,
    // DOB, place of birth, sex). Revert those to whatever is on file, then
    // re-sanitize cross-field chronology against the restored date_of_birth
    // (reverting date_of_birth can itself invalidate dates the user just
    // entered elsewhere in the form, e.g. a child's date of birth).
    if (req.body.pds !== undefined && req.body.pds !== null) {
      const currentPds = await employeeReferenceService.getStoredPds(targetId);
      const restored = stripPrivilegedPDSFields(req.body.pds, currentPds);
      const { pds: sanitized, changes } = sanitizePDS(restored);
      req.body.pds = sanitized;
      req.pdsChanges = [...(req.pdsChanges || []), ...changes];
    }
  }

  try {
    const result = await employeeUpdateService.update(
      targetId,
      req.body,
      req.user.emp_id || req.user.id,
      canManage,
      req.pdsChanges
    );
    if (!result) return res.status(404).json({ error: 'Employee not found.' });
    res.json(result);
  } catch (err) {
    if (err.log) console.error('PUT /employees/:id error:', err);
    const status = err.status || 500;
    res.status(status).json({ error: status === 500 ? 'An internal server error occurred.' : err.message });
  }
});

// DELETE /api/employees/:id (Toggle status — Inactive ↔ Active)
router.delete('/:id', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const result = await employeeLifecycleService.toggleActiveStatus(req.params.id);
    if (!result) return res.status(404).json({ error: 'Employee not found.' });
    res.json(result);
  } catch (err) {
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    console.error('DELETE /employees/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
