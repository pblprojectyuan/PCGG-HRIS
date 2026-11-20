function createPdsRecordService(pool) {
  if (!pool?.query) throw new Error('A database pool with .query() is required.');

  async function upsert({ data, sourceSha256, sourceName, sourceXlsx }) {
    if (!data || typeof data !== 'object' || Array.isArray(data) || data.form !== 'CS Form 212 (Revised 2026)') {
      throw Object.assign(new Error('A parsed CS Form 212 Revised 2026 document is required.'), { status: 400 });
    }
    if (typeof sourceSha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(sourceSha256)) {
      throw Object.assign(new Error('A valid SHA-256 source digest is required.'), { status: 400 });
    }
    if (sourceName !== undefined && sourceName !== null && (typeof sourceName !== 'string' || sourceName.length > 255)) {
      throw Object.assign(new Error('source_name must not exceed 255 characters.'), { status: 400 });
    }
    if (sourceXlsx !== undefined && !Buffer.isBuffer(sourceXlsx)) {
      throw Object.assign(new Error('The original PDS workbook must be binary data.'), { status: 400 });
    }

    const result = await pool.query(
      `INSERT INTO pds_records (data, source_sha256, source_name, source_xlsx)
       VALUES ($1::jsonb, $2, $3, $4)
       ON CONFLICT (source_sha256) DO UPDATE SET
         data = EXCLUDED.data,
         source_name = EXCLUDED.source_name,
         source_xlsx = COALESCE(EXCLUDED.source_xlsx, pds_records.source_xlsx),
         imported_at = NOW()
       RETURNING id, source_sha256, source_name, imported_at`,
      [JSON.stringify(data), sourceSha256.toLowerCase(), sourceName || null, sourceXlsx || null]
    );
    return result.rows[0];
  }

  async function getById(id) {
    if (!/^[1-9]\d*$/.test(String(id))) {
      throw Object.assign(new Error('PDS record id must be a positive integer.'), { status: 400 });
    }
    const result = await pool.query(
      `SELECT id, emp_id, data, source_sha256, source_name, imported_at
       FROM pds_records WHERE id = $1`,
      [String(id)]
    );
    return result.rows[0] || null;
  }

  async function getWorkbookForExport(id) {
    if (!/^[1-9]\d*$/.test(String(id))) {
      throw Object.assign(new Error('PDS record id must be a positive integer.'), { status: 400 });
    }
    const result = await pool.query(
      `SELECT id, emp_id, source_name, source_xlsx
       FROM pds_records WHERE id = $1`,
      [String(id)]
    );
    return result.rows[0] || null;
  }

  async function listForEmployee(empId) {
    const result = await pool.query(
      `SELECT id, source_name, imported_at, (source_xlsx IS NOT NULL) AS has_source_workbook
       FROM pds_records
       WHERE emp_id = $1
       ORDER BY imported_at DESC, id DESC`,
      [empId]
    );
    return result.rows;
  }

  return { upsert, getById, getWorkbookForExport, listForEmployee };
}

module.exports = { createPdsRecordService };
