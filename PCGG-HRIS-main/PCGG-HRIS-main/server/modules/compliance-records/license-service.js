const { manilaToday, parseIsoDate } = require('../../utils/manila-date');

const LICENSE_STATUSES = ['Active', 'Expired', 'Suspended', 'Revoked'];

function validateLicenseInput(data, existing = null, now = new Date()) {
  const licenseType = typeof data.license_type === 'string' ? data.license_type.trim() : '';
  const authority = typeof data.issuing_authority === 'string' ? data.issuing_authority.trim() : '';
  if (!licenseType) throw createError('License type must be selected.', 400);
  if (!authority) throw createError('Issuing authority must be selected.', 400);
  if (!LICENSE_STATUSES.includes(data.status)) {
    throw createError('Select a valid license status.', 400);
  }

  const issueDate = parseIsoDate(data.issue_date, 'Issue date');
  const expirationDate = parseIsoDate(data.expiration_date, 'Expiration date');
  if (!issueDate) throw createError('Issue date is required.', 400);
  if (expirationDate && expirationDate <= issueDate) {
    throw createError('Expiration date must be after the issue date.', 400);
  }
  const unchangedDates = existing &&
    issueDate === existing.issue_date &&
    expirationDate === (existing.expiration_date || null);
  if (expirationDate && expirationDate <= manilaToday(now) && !unchangedDates) {
    throw createError('Expiration date must be in the future. Update the validity date in PDS for a linked entry.', 400);
  }
  if (data.notes != null && typeof data.notes !== 'string') {
    throw createError('Notes must be text or null.', 400);
  }

  return {
    license_type: licenseType,
    issuing_authority: authority,
    issue_date: issueDate,
    expiration_date: expirationDate,
    status: data.status,
    notes: typeof data.notes === 'string' ? data.notes.trim() || null : null,
  };
}

/**
 * Classify a license expiration date relative to today.
 *
 * @param {Date|string} expirationDate - The license expiration date
 * @param {Date} today - The reference date (pass explicitly for testing)
 * @returns {{ status: string, days_until_expiry: number }}
 *   status: "Expired" | "Expiring Soon" | "Due Soon" | "Active"
 *   days_until_expiry: integer (negative when already expired)
 */
function classifyExpiry(expirationDate, today) {
  const expDate = new Date(expirationDate);
  const refDate = today instanceof Date ? today : new Date(today);

  // Normalise both to midnight UTC so we compare calendar days only
  const expMidnight = new Date(Date.UTC(expDate.getUTCFullYear(), expDate.getUTCMonth(), expDate.getUTCDate()));
  const todayMidnight = new Date(Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), refDate.getUTCDate()));

  const msPerDay = 24 * 60 * 60 * 1000;
  const days = Math.round((expMidnight - todayMidnight) / msPerDay);

  let status;
  if (days < 0) {
    status = 'Expired';
  } else if (days <= 30) {
    status = 'Expiring Soon';
  } else if (days <= 90) {
    status = 'Due Soon';
  } else {
    status = 'Active';
  }

  return { status, days_until_expiry: days };
}

function withExpiry(row, today) {
  const license = row.pds_linked ? {
    ...row,
    license_type: row.pds_license_type,
    license_number: row.pds_license_number || null,
    expiration_date: row.pds_expiration_date || null,
  } : row;
  const expirationDate = license.expiration_date;
  if (expirationDate) {
    const { status: expiry_status, days_until_expiry } = classifyExpiry(expirationDate, today);
    return { ...license, expiry_status, days_until_expiry };
  }
  return { ...license, expiry_status: null, days_until_expiry: null };
}

function createLicenseService(pool, { strictAudit = false } = {}) {
  async function audit(sql, values) {
    try {
      await pool.query(sql, values);
    } catch (auditError) {
      if (strictAudit) throw auditError;
      console.error('Error logging audit trail:', auditError);
    }
  }

  const DETAILS_AUDIT_SQL = `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`;

  async function validateLookupSelections(input, existing, linkedToPds) {
    const authority = await pool.query(
      `SELECT name FROM issuing_authorities
       WHERE name = $1 AND (is_active = TRUE OR name = $2)`,
      [input.issuing_authority, existing?.issuing_authority || null]
    );
    if (!authority.rows.length) {
      throw createError('Select an available issuing authority from the dropdown.', 400);
    }
    if (!linkedToPds) {
      const type = await pool.query(
        `SELECT name FROM license_types
         WHERE name = $1 AND (is_active = TRUE OR name = $2)`,
        [input.license_type, existing?.license_type || null]
      );
      if (!type.rows.length) {
        throw createError('Select an available license type from the dropdown.', 400);
      }
    }
  }

  const PDS_ELIGIBILITY_JOIN = `
       LEFT JOIN LATERAL (
         SELECT eligibility_row
         FROM jsonb_array_elements(
           CASE
             WHEN jsonb_typeof(e.pds->'eligibility') = 'array' THEN e.pds->'eligibility'
             ELSE '[]'::jsonb
           END
         ) AS eligibility_rows(eligibility_row)
         WHERE eligibility_row->>'eligibility_id' = el.pds_eligibility_id
         LIMIT 1
       ) pds_link ON TRUE`;

  async function getPdsEligibility(empId) {
    const result = await pool.query(
      `SELECT pds
       FROM employees
       WHERE emp_id = $1`,
      [empId]
    );
    if (result.rows.length === 0) {
      throw createError('Employee not found.', 404);
    }
    const rows = result.rows[0].pds?.eligibility;
    if (!Array.isArray(rows)) return [];
    return rows
      .filter(row => row.eligibility_id && row.eligibility_name?.trim())
      .map(row => ({
        eligibility_id: row.eligibility_id,
        eligibility_name: row.eligibility_name.trim(),
        license_number: row.license_number || '',
        license_validity: row.license_validity || '',
        exam_date: row.exam_date || '',
      }));
  }

  async function getLinkedEligibility(empId, eligibilityId) {
    if (typeof eligibilityId !== 'string' || !eligibilityId.trim()) {
      throw createError('Select a PDS eligibility entry to link this renewal record.', 400);
    }
    const result = await pool.query(
      `SELECT eligibility_row
       FROM employees e
       CROSS JOIN LATERAL jsonb_array_elements(
         CASE
           WHEN jsonb_typeof(e.pds->'eligibility') = 'array' THEN e.pds->'eligibility'
           ELSE '[]'::jsonb
         END
       ) AS eligibility_rows(eligibility_row)
       WHERE e.emp_id = $1
         AND eligibility_row->>'eligibility_id' = $2
         AND NULLIF(btrim(eligibility_row->>'eligibility_name'), '') IS NOT NULL
       LIMIT 1`,
      [empId, eligibilityId.trim()]
    );
    if (!result.rows.length) {
      throw createError('The selected PDS eligibility entry was not found for this employee.', 400);
    }
    const row = result.rows[0].eligibility_row;
    return {
      eligibility_id: eligibilityId.trim(),
      license_type: row.eligibility_name.trim(),
      license_number: row.license_number || null,
      expiration_date: row.license_validity || null,
    };
  }

  // Filters: emp_id, status, expiring_soon (days)
  async function listLicenses(filters = {}) {
    const { emp_id, status, expiring_soon } = filters;
    const expirationDate = `CASE
      WHEN pds_entry.eligibility_row IS NOT NULL
        THEN NULLIF(pds_entry.eligibility_row->>'license_validity', '')::date
      ELSE el.expiration_date
    END`;

    const conditions = [];
    const params = [];

    if (emp_id) {
      params.push(emp_id);
      conditions.push(`e.emp_id = $${params.length}`);
    }

    if (status === 'Untracked') {
      conditions.push('el.id IS NULL');
    } else if (status) {
      params.push(status);
      conditions.push(`el.status = $${params.length}`);
    }

    if (expiring_soon) {
      const days = parseInt(expiring_soon, 10);
      if (!isNaN(days)) {
        params.push(days);
        conditions.push(`(${expirationDate}) <= (CURRENT_DATE + ($${params.length} || ' days')::INTERVAL)`);
        conditions.push(`(${expirationDate}) >= CURRENT_DATE`);
      }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await pool.query(
      `SELECT
         el.*,
         e.emp_id,
         COALESCE(el.pds_eligibility_id, pds_entry.eligibility_row->>'eligibility_id') AS pds_eligibility_id,
         pds_entry.eligibility_row->>'eligibility_name' AS pds_license_type,
         pds_entry.eligibility_row->>'license_number' AS pds_license_number,
         pds_entry.eligibility_row->>'license_validity' AS pds_expiration_date,
         (pds_entry.eligibility_row IS NOT NULL) AS pds_linked,
         (${expirationDate}) AS expiration_date,
         e.first_name,
         e.last_name,
         e.department
       FROM (
         SELECT employee.emp_id, eligibility_row
         FROM employees employee
         CROSS JOIN LATERAL jsonb_array_elements(
           CASE
             WHEN jsonb_typeof(employee.pds->'eligibility') = 'array'
               THEN employee.pds->'eligibility'
             ELSE '[]'::jsonb
           END
         ) AS eligibility_rows(eligibility_row)
         WHERE NULLIF(btrim(eligibility_row->>'eligibility_id'), '') IS NOT NULL
           AND NULLIF(btrim(eligibility_row->>'eligibility_name'), '') IS NOT NULL
       ) pds_entry
       FULL OUTER JOIN (SELECT * FROM employee_licenses WHERE archived_at IS NULL) el
         ON el.emp_id = pds_entry.emp_id
         AND el.pds_eligibility_id = pds_entry.eligibility_row->>'eligibility_id'
       JOIN employees e ON e.emp_id = COALESCE(el.emp_id, pds_entry.emp_id)
       ${whereClause}
       ORDER BY (${expirationDate}) ASC NULLS LAST, e.emp_id ASC,
         COALESCE(el.pds_eligibility_id, pds_entry.eligibility_row->>'eligibility_id') ASC NULLS LAST, el.id ASC`,
      params
    );

    const today = new Date();
    return result.rows.map((row) => withExpiry(row, today));
  }

  async function getLicense(id) {
    const result = await pool.query(
      `SELECT
         el.*,
         pds_link.eligibility_row->>'eligibility_name' AS pds_license_type,
         pds_link.eligibility_row->>'license_number' AS pds_license_number,
         pds_link.eligibility_row->>'license_validity' AS pds_expiration_date,
         (pds_link.eligibility_row IS NOT NULL) AS pds_linked,
         e.first_name,
         e.last_name,
         e.department
       FROM employee_licenses el
       JOIN employees e ON e.emp_id = el.emp_id
       ${PDS_ELIGIBILITY_JOIN}
       WHERE el.id = $1 AND el.archived_at IS NULL`,
      [id]
    );

    if (result.rows.length === 0) {
      throw createError('License not found.', 404);
    }

    return withExpiry(result.rows[0], new Date());
  }

  async function validateNewLicense(data = {}) {
    const {
      emp_id,
      pds_eligibility_id,
    } = data;

    if (typeof emp_id !== 'string' || !emp_id.trim()) {
      throw createError('emp_id is required.', 400);
    }
    const empCheck = await pool.query(
      'SELECT emp_id FROM employees WHERE emp_id = $1',
      [emp_id]
    );
    if (empCheck.rows.length === 0) {
      throw createError('Employee not found.', 400);
    }
    const eligibility = await getLinkedEligibility(emp_id, pds_eligibility_id);
    const validated = validateLicenseInput({
      ...data,
      license_type: eligibility.license_type,
      expiration_date: eligibility.expiration_date,
    });
    await validateLookupSelections(validated, null, true);
    return { eligibility, validated };
  }

  async function createLicense(user, data = {}, { expectedEligibility = null } = {}) {
    const { emp_id, document_path } = data;
    const { eligibility, validated } = await validateNewLicense(data);
    if (expectedEligibility && Object.keys(eligibility).some(key => eligibility[key] !== expectedEligibility[key])) {
      throw createError('The PDS eligibility changed after submission. File a new request.', 409);
    }

    let result;
    try {
      result = await pool.query(
      `INSERT INTO employee_licenses
         (emp_id, license_type, license_number, issuing_authority,
          issue_date, expiration_date, status, document_path, notes, pds_eligibility_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        emp_id,
        validated.license_type,
        eligibility.license_number,
        validated.issuing_authority,
        validated.issue_date,
        validated.expiration_date,
        validated.status,
        document_path || null,
        validated.notes,
        eligibility.eligibility_id,
        ]
      );
    } catch (err) {
      if (err.code === '23505' && err.constraint === 'uq_employee_licenses_pds_eligibility') {
        throw createError('This PDS eligibility entry is already linked to a renewal record.', 409);
      }
      throw err;
    }

    const license = result.rows[0];

    await audit(DETAILS_AUDIT_SQL, [
      null,
      'LICENSE_CREATED',
      'license',
      license.id.toString(),
      JSON.stringify({
        emp_id: license.emp_id,
        license_type: eligibility.license_type,
        license_number: license.license_number,
      }),
      user.emp_id,
    ]);

    return license;
  }

  async function updateLicense(user, id, data = {}) {
    const {
      license_type,
      license_number,
      expiration_date,
      document_path,
      pds_eligibility_id,
    } = data;

    const oldResult = await pool.query(
      'SELECT * FROM employee_licenses WHERE id = $1 AND archived_at IS NULL',
      [id]
    );

    if (oldResult.rows.length === 0) {
      throw createError('License not found.', 404);
    }

    const oldLicense = oldResult.rows[0];
    if (data.emp_id !== undefined && data.emp_id !== oldLicense.emp_id) {
      throw createError('Employee cannot be changed after creation.', 400);
    }
    const explicitlyUnlinking = pds_eligibility_id === null;
    const eligibilityId = pds_eligibility_id === undefined
      ? oldLicense.pds_eligibility_id
      : pds_eligibility_id;
    const eligibility = !explicitlyUnlinking && eligibilityId != null
      ? await getLinkedEligibility(oldLicense.emp_id, eligibilityId)
      : null;
    const sameSource = eligibility
      ? eligibility.eligibility_id === oldLicense.pds_eligibility_id
      : !oldLicense.pds_eligibility_id;
    const existingDates = sameSource
      ? { ...oldLicense, expiration_date: eligibility ? eligibility.expiration_date : oldLicense.expiration_date }
      : null;
    const validated = validateLicenseInput({
      ...oldLicense,
      ...data,
      license_type: eligibility ? eligibility.license_type : (license_type === undefined ? oldLicense.license_type : license_type),
      expiration_date: eligibility ? eligibility.expiration_date : (expiration_date === undefined ? oldLicense.expiration_date : expiration_date),
    }, existingDates);
    await validateLookupSelections(validated, oldLicense, !!eligibility);

    let result;
    try {
      result = await pool.query(
      `UPDATE employee_licenses
       SET license_type      = $2,
           license_number    = $3,
           issuing_authority = $4,
           issue_date        = $5,
           expiration_date   = $6,
           status            = $7,
           document_path     = COALESCE($8, document_path),
           notes             = $9,
           pds_eligibility_id = CASE
             WHEN $10::boolean THEN NULL
             ELSE COALESCE($11, pds_eligibility_id)
           END,
           updated_at        = NOW()
       WHERE id = $1 AND archived_at IS NULL
       RETURNING *`,
      [
        id,
        validated.license_type,
        eligibility ? eligibility.license_number : (license_number === undefined ? oldLicense.license_number : license_number),
        validated.issuing_authority,
        validated.issue_date,
        validated.expiration_date,
        validated.status,
        document_path,
        data.notes === undefined ? oldLicense.notes ?? null : validated.notes,
        explicitlyUnlinking,
        eligibility?.eligibility_id,
        ]
      );
    } catch (err) {
      if (err.code === '23505' && err.constraint === 'uq_employee_licenses_pds_eligibility') {
        throw createError('This PDS eligibility entry is already linked to another renewal record.', 409);
      }
      throw err;
    }

    const updatedLicense = result.rows[0];

    await audit(
      `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      [
        null,
        'LICENSE_UPDATED',
        'license',
        updatedLicense.id.toString(),
        JSON.stringify({
          license_type: oldLicense.license_type,
          license_number: oldLicense.license_number,
          status: oldLicense.status,
          expiration_date: oldLicense.expiration_date,
        }),
        JSON.stringify({
          license_type: updatedLicense.license_type,
          license_number: updatedLicense.license_number,
          status: updatedLicense.status,
          expiration_date: updatedLicense.expiration_date,
        }),
        user.emp_id,
      ]
    );

    return updatedLicense;
  }

  // NOTE: hard delete preserved from the original route (out of scope to convert)
  async function deleteLicense(user, id) {
    // "Delete" archives the licence record (records retention): kept, not read.
    const result = await pool.query(
      `UPDATE employee_licenses SET archived_at = NOW(), archived_by = $2, updated_at = NOW()
       WHERE id = $1 AND archived_at IS NULL RETURNING *`,
      [id, user?.emp_id || null]
    );

    if (result.rows.length === 0) {
      throw createError('License not found.', 404);
    }

    const deletedLicense = result.rows[0];

    await audit(DETAILS_AUDIT_SQL, [
      null,
      'LICENSE_DELETED',
      'license',
      deletedLicense.id.toString(),
      JSON.stringify({
        emp_id: deletedLicense.emp_id,
        license_type: deletedLicense.license_type,
        license_number: deletedLicense.license_number,
      }),
      user.emp_id,
    ]);
  }

  return { listLicenses, getLicense, getPdsEligibility, validateNewLicense, createLicense, updateLicense, deleteLicense };
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createLicenseService, classifyExpiry, validateLicenseInput };
