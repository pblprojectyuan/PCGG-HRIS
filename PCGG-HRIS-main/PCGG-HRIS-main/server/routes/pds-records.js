const crypto = require('crypto');
const path = require('path');
const express = require('express');
const multer = require('multer');
const XLSX = require('xlsx');
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HR_ROLES: ACCESS_HR_ROLES, canAccessEmployee } = require('../middleware/access');
const { createPdsXlsxParser } = require('../modules/core-hr/pds-xlsx-parser');
const { createPdsRecordService } = require('../modules/core-hr/pds-record-service');
const router = express.Router();
const HR_ROLES = ['Super Administrator', 'HR Administrator'];
const parser = createPdsXlsxParser(XLSX);
const records = createPdsRecordService(pool);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 4, fieldSize: 8 * 1024, parts: 6 },
  fileFilter: (req, file, callback) => {
    if (path.extname(file.originalname).toLowerCase() === '.xlsx') return callback(null, true);
    callback(new Error('Only .xlsx files are accepted.'));
  },
});

function receiveWorkbook(req, res, next) {
  upload.single('file')(req, res, error => {
    if (!error) return next();
    const tooLarge = error.code === 'LIMIT_FILE_SIZE' || error.code === 'LIMIT_FILE_COUNT';
    return res.status(tooLarge ? 413 : 400).json({
      error: tooLarge ? 'The PDS workbook must not exceed 2 MiB.' : error.message || 'Invalid XLSX upload.',
    });
  });
}

router.post('/import', authenticate, requireRole(...HR_ROLES), receiveWorkbook, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Select one PDS XLSX file.' });
  try {
    const data = parser.parse(req.file.buffer);
    if (req.query.dry_run === 'true') return res.json({ dry_run: true, data });

    const sourceSha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
    const sourceName = path.basename(String(req.file.originalname).replace(/\\/g, '/')).slice(0, 255);
    const record = await records.upsert({ data, sourceSha256, sourceName, sourceXlsx: req.file.buffer });
    res.status(200).json({ dry_run: false, record });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ error: error.message });
    console.error('PDS record import error:', error);
    res.status(500).json({ error: 'Failed to import the PDS workbook.' });
  }
});

router.get('/employee/:empId', authenticate, async (req, res) => {
  try {
    if (!(await canAccessEmployee(pool, req.user, req.params.empId))) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    res.json(await records.listForEmployee(req.params.empId));
  } catch (error) {
    console.error('PDS employee record list error:', error);
    res.status(500).json({ error: 'Failed to fetch the employee PDS record list.' });
  }
});

router.get('/:id/source.xlsx', authenticate, async (req, res) => {
  try {
    const record = await records.getWorkbookForExport(req.params.id);
    if (!record) return res.status(404).json({ error: 'PDS record not found.' });
    if (!ACCESS_HR_ROLES.includes(req.user.role)
      && (!record.emp_id || !(await canAccessEmployee(pool, req.user, record.emp_id)))) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    if (!record.source_xlsx) {
      return res.status(404).json({ error: 'The original PDS workbook is unavailable. Re-import the XLSX to enable download.' });
    }

    const sourceName = path.basename(record.source_name || 'Personal_Data_Sheet.xlsx');
    const baseName = path.basename(sourceName, path.extname(sourceName))
      .replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Personal_Data_Sheet';
    res.set({
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${baseName}.xlsx"`,
      'Content-Length': String(record.source_xlsx.length),
    });
    res.send(record.source_xlsx);
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ error: error.message });
    console.error('PDS workbook download error:', error);
    res.status(500).json({ error: 'Failed to download the filed PDS workbook.' });
  }
});

router.get('/:id', authenticate, async (req, res) => {
  try {
    const record = await records.getById(req.params.id);
    if (!record) return res.status(404).json({ error: 'PDS record not found.' });
    if (!ACCESS_HR_ROLES.includes(req.user.role)
      && (!record.emp_id || !(await canAccessEmployee(pool, req.user, record.emp_id)))) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    res.json(record);
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ error: error.message });
    console.error('PDS record fetch error:', error);
    res.status(500).json({ error: 'Failed to fetch the PDS record.' });
  }
});

module.exports = router;
