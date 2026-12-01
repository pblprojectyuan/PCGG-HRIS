const { isHR } = require('../../middleware/access');
const { proofSummary } = require('./pds-proof-rules');
const { resourceLimitError } = require('../../utils/resource-limits');

const DEADLINE_FIELDS = `e.emp_id, e.first_name || ' ' || e.last_name AS employee_name, e.pds, c.source,
  to_char(c.started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS started_at,
  to_char(c.due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS due_at`;

function validateCreationSource(value = 'manual') {
  if (!['manual', 'csv_import', 'pds_xlsx_import'].includes(value)) {
    throw Object.assign(new Error('creation_source must be manual, csv_import, or pds_xlsx_import.'), { status: 400 });
  }
  return value;
}

function createPdsComplianceService({ pool, storage, now = () => new Date() }) {
  async function initialize(client, empId, source, performedBy) {
    source = validateCreationSource(source);
    const result = await client.query(
      `INSERT INTO employee_compliance_deadlines (emp_id, source, started_at, due_at)
       VALUES ($1, $2, NOW(), pds_compliance_due_at(NOW()))
       ON CONFLICT (emp_id) DO NOTHING RETURNING emp_id`,
      [empId, source]
    );
    if (result.rows.length) {
      await client.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, 'PDS_COMPLIANCE_STARTED', 'employee', $1, $2, $3, NOW())`,
        [empId, JSON.stringify({ source, working_days: 3, time_zone: 'Asia/Manila' }), performedBy]
      );
    }
  }

  async function snapshots(employees) {
    if (!employees.length) return [];
    const folders = (await pool.query(
      'SELECT slot, name FROM document_subfolders WHERE slot IN (1, 2, 3, 4) ORDER BY slot'
    )).rows;
    if (folders.length !== 4) throw new Error('The four PDS supporting-document sections are not configured.');
    const documents = (await pool.query(
      `SELECT emp_id, subfolder_slot, pds_entry_key, file_path FROM employee_documents
       WHERE emp_id = ANY($1::varchar[]) AND archived_at IS NULL
         AND subfolder_slot IN (1, 2, 3, 4) AND pds_entry_key IS NOT NULL LIMIT 10001`,
      [employees.map(employee => employee.emp_id)]
    )).rows;
    if (documents.length > 10000) throw resourceLimitError('Compliance reads support up to 10000 supporting documents.');
    const available = new Map();
    for (const document of documents) {
      if (await storage.exists(document.file_path)) {
        const list = available.get(document.emp_id) || [];
        list.push(document);
        available.set(document.emp_id, list);
      }
    }
    const instant = now().getTime();
    return employees.map(employee => {
      const sections = folders.map(folder => {
        const proof = proofSummary(employee.pds, folder.slot, available.get(employee.emp_id) || []);
        return {
          slot: folder.slot, name: folder.name,
          required_count: proof.required_count, supported_count: proof.supported_count,
          missing_entries: proof.entries.filter(entry => !entry.document_count).map(entry => entry.label),
        };
      });
      const missing = sections.reduce((count, section) => count + section.missing_entries.length, 0);
      const due = new Date(employee.due_at).getTime();
      if (!Number.isFinite(due)) throw new Error('Invalid stored PDS compliance deadline.');
      return {
        emp_id: employee.emp_id, employee_name: employee.employee_name,
        source: employee.source, started_at: employee.started_at, due_at: employee.due_at,
        server_now: new Date(instant).toISOString(),
        status: !missing ? 'complete' : instant >= due ? 'overdue' : 'pending',
        missing_count: missing, sections,
      };
    });
  }

  async function getOwn(user) {
    const result = await pool.query(
      `SELECT ${DEADLINE_FIELDS} FROM employees e
       LEFT JOIN employee_compliance_deadlines c ON c.emp_id = e.emp_id WHERE e.emp_id = $1`,
      [user.emp_id]
    );
    if (!result.rows.length) throw Object.assign(new Error('Employee not found.'), { status: 404 });
    if (!result.rows[0].due_at) {
      throw Object.assign(new Error('Your PDS deadline has not been initialized. Contact ICT.'), { status: 409 });
    }
    return (await snapshots(result.rows))[0];
  }

  async function listOverdue(user, query = {}) {
    if (!isHR(user)) throw Object.assign(new Error('Only HR and Super Administrators can view overdue employees.'), { status: 403 });
    const requested = query.page === undefined ? 1 : Number(query.page);
    if (!Number.isInteger(requested) || requested < 1 || requested > 100000) {
      throw Object.assign(new Error('page must be a positive integer no greater than 100000.'), { status: 400 });
    }
    const rows = await listAllOverdue(user);
    const page = Math.min(requested, Math.max(1, Math.ceil(rows.length / 10)));
    return { total: rows.length, page, per_page: 10, rows: rows.slice((page - 1) * 10, page * 10) };
  }

  async function listAllOverdue(user) {
    if (!isHR(user)) throw Object.assign(new Error('Only HR and Super Administrators can view overdue employees.'), { status: 403 });
    const result = await pool.query(
      `SELECT ${DEADLINE_FIELDS} FROM employee_compliance_deadlines c
       JOIN employees e ON e.emp_id = c.emp_id JOIN users u ON u.emp_id = e.emp_id
       WHERE c.due_at <= $1 AND e.status = 'Active'
       ORDER BY c.due_at, e.emp_id LIMIT 1001`,
      [now().toISOString()]
    );
    if (result.rows.length > 1000) throw resourceLimitError('Compliance follow-up supports up to 1000 overdue candidates.');
    return (await snapshots(result.rows)).filter(employee => employee.status === 'overdue');
  }

  return { initialize, getOwn, listOverdue, listAllOverdue };
}

module.exports = { createPdsComplianceService, validateCreationSource };
