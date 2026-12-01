const { isHR } = require('../../middleware/access');
const { proofSummary } = require('../compliance-records/pds-proof-rules');
const { resourceLimitError } = require('../../utils/resource-limits');

const QUEUES = [
  { key: 'pass-slips', table: 'pass_slips', date: 'date', detail: 'purpose', archived: false },
  { key: 'overtime', table: 'overtime_requests', date: 'overtime_date', detail: 'reason', archived: false },
  { key: 'shift-changes', table: 'shift_change_requests', date: 'effective_date', detail: 'reason', archived: true },
  { key: 'dtr-corrections', table: 'dtr_corrections', date: 'correction_date', detail: 'reason', archived: true },
  { key: 'internal-reports' },
  { key: 'administrative-cases', table: 'compliance_review_requests', date: 'created_at', detail: "payload->>'case_type'", kind: 'case' },
  { key: 'licenses', table: 'compliance_review_requests', date: 'created_at', detail: "payload->>'pds_eligibility_id'", kind: 'license' },
];
const PAGE_SIZE = 5;

function createDashboardUpdatesService(pool, { complianceService } = {}) {
  async function getUpdates(user, query = {}) {
    if (!isHR(user)) {
      throw Object.assign(new Error('Only HR staff can view workforce updates.'), { status: 403 });
    }
    const requestedPage = query.pds_page === undefined ? 1 : Number(query.pds_page);
    if (!Number.isInteger(requestedPage) || requestedPage < 1 || requestedPage > 100000) {
      throw Object.assign(new Error('pds_page must be a positive integer no greater than 100000.'), { status: 400 });
    }
    if (query.pds_search !== undefined && (typeof query.pds_search !== 'string' || query.pds_search.length > 100)) {
      throw Object.assign(new Error('pds_search must be text no longer than 100 characters.'), { status: 400 });
    }
    const search = (query.pds_search || '').trim().toLowerCase();
    if (query.all_rows !== undefined && !['true', 'false'].includes(query.all_rows)) {
      throw Object.assign(new Error('all_rows must be true or false.'), { status: 400 });
    }
    const allRows = query.all_rows === 'true';

    const queues = await Promise.all(QUEUES.map(async queue => {
      if (queue.key === 'shift-changes') return { key: queue.key, total: 0, rows: [] };
      if (queue.key === 'internal-reports') {
        const { rows } = await pool.query(
          `SELECT r.id, r.filed_by AS emp_id, r.created_at, r.created_at AS request_date,
                  e.first_name || ' ' || e.last_name AS employee_name, e.department,
                  'Confidential report' AS detail, COUNT(*) OVER()::int AS total
           FROM internal_reports r JOIN employees e ON e.emp_id = r.filed_by
           WHERE r.status = 'Pending' AND r.filed_by <> $1 AND NOT ($1 = ANY(r.subject_emp_ids))
           ORDER BY r.created_at ASC, r.id ASC LIMIT $2`, [user.emp_id, allRows ? 1000 : PAGE_SIZE]
        );
        if (allRows && rows[0]?.total > 1000) throw resourceLimitError('Too many pending reports. Open the reports module.');
        return { key: queue.key, total: rows[0]?.total || 0, rows: rows.map(({ total, ...row }) => row) };
      }
      // Identifiers come only from the compile-time queue definitions above.
      const { rows } = await pool.query(
        `SELECT r.id, r.emp_id, r.created_at, e.first_name || ' ' || e.last_name AS employee_name,
                e.department, r.${queue.date} AS request_date, r.${queue.detail} AS detail,
                COUNT(*) OVER()::int AS total
         FROM ${queue.table} r JOIN employees e ON e.emp_id = r.emp_id
         WHERE r.status = $1 ${queue.archived ? 'AND r.archived_at IS NULL' : ''} ${queue.kind ? `AND r.kind = $3
           AND NOT EXISTS (SELECT 1 FROM internal_reports ir WHERE ir.id = r.internal_report_id
             AND (ir.filed_by = $4 OR $4 = ANY(ir.subject_emp_ids)))` : ''}
         ORDER BY r.created_at ASC, r.id ASC LIMIT $2`,
        ['Pending', allRows ? 1000 : PAGE_SIZE, ...(queue.kind ? [queue.kind, user.emp_id] : [])]
      );
      if (allRows && rows[0]?.total > 1000) {
        throw resourceLimitError('A dashboard approval queue exceeds 1000 requests. Open its module to narrow the results.');
      }
      return {
        key: queue.key,
        total: rows[0]?.total || 0,
        rows: rows.map(({ total, ...row }) => row),
      };
    }));

    const { rows: employees } = await pool.query(
      `SELECT e.emp_id, e.first_name || ' ' || e.last_name AS employee_name,
              e.department, e.updated_at, jsonb_build_object(
                'eligibility', e.pds->'eligibility',
                'learning_development', e.pds->'learning_development'
              ) AS pds,
              COALESCE(d.documents, '[]'::json) AS documents
       FROM employees e
       LEFT JOIN (
         SELECT emp_id, json_agg(json_build_object(
           'subfolder_slot', subfolder_slot, 'pds_entry_key', pds_entry_key
         )) AS documents
         FROM employee_documents
         WHERE archived_at IS NULL AND subfolder_slot IN (1, 3)
         GROUP BY emp_id
       ) d ON d.emp_id = e.emp_id
       ORDER BY e.last_name, e.first_name, e.emp_id LIMIT 1001`
    );
    if (employees.length > 1000) {
      throw resourceLimitError('PDS dashboard follow-up supports up to 1000 employees. Use the Document Repository to review a larger workforce.');
    }
    const overdueById = new Map((complianceService ? await complianceService.listAllOverdue(user) : [])
      .map(employee => [employee.emp_id, employee]));
    const toRow = employee => {
      const overdue = overdueById.get(employee.emp_id);
      overdueById.delete(employee.emp_id);
      if (overdue) {
        // Overdue follow-up covers all four PDS supporting-document sections.
        const sections = overdue.sections.filter(section => section.missing_entries.length);
        return [{
          emp_id: employee.emp_id,
          employee_name: employee.employee_name,
          department: employee.department ?? null,
          updated_at: employee.updated_at ?? null,
          status: 'overdue',
          due_at: overdue.due_at,
          missing_count: overdue.missing_count,
          detail: sections.map(section => `${section.name}: ${section.missing_entries.length} missing`).join('; '),
        }];
      }
      const sections = [
        { slot: 1, label: 'Eligibility' },
        { slot: 3, label: 'Learning and development' },
      ].map(section => ({
        ...section,
        missing: proofSummary(employee.pds, section.slot, employee.documents)
          .entries.filter(entry => entry.document_count === 0).length,
      })).filter(section => section.missing > 0);
      if (!sections.length) return [];
      return [{
        emp_id: employee.emp_id,
        employee_name: employee.employee_name,
        department: employee.department,
        updated_at: employee.updated_at,
        status: 'incomplete',
        due_at: null,
        missing_count: sections.reduce((sum, section) => sum + section.missing, 0),
        detail: sections.map(section => `${section.label}: ${section.missing} missing`).join('; '),
      }];
    };
    const incomplete = employees.flatMap(toRow);
    incomplete.push(...[...overdueById.values()].flatMap(toRow));
    const filtered = incomplete.filter(employee => !search ||
      employee.employee_name.toLowerCase().includes(search) ||
      employee.emp_id.toLowerCase().includes(search));
    const page = Math.min(requestedPage, Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)));
    return {
      pending_total: queues.reduce((sum, queue) => sum + queue.total, 0),
      queues,
      incomplete_proofs: {
        total: filtered.length, overall_total: incomplete.length,
        overdue_total: incomplete.filter(employee => employee.status === 'overdue').length,
        page: allRows ? 1 : page,
        per_page: allRows ? 1000 : PAGE_SIZE,
        rows: allRows ? filtered : filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
      },
    };
  }

  return { getUpdates };
}

module.exports = { createDashboardUpdatesService };
