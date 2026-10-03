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
  const editable = ['name', 'description', 'sort_order', 'is_active', ...extraFields];

  async function logAudit(req, action, id, oldValue, newValue) {
    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          req.user.emp_id,
          action,
          table,
          String(id),
          oldValue ? JSON.stringify(oldValue) : null,
          newValue ? JSON.stringify(newValue) : null,
          req.user.emp_id
        ]
      );
    } catch (auditErr) {
      console.error(`Audit trail error (${table}):`, auditErr.message);
    }
  }

  // GET / - list with usage counts
  router.get('/', authenticate, async (req, res) => {
    const { is_active } = req.query;
    try {
      const params = [];
      let where = '';
      if (is_active !== undefined) {
        params.push(is_active === 'true');
        where = ` WHERE t.is_active = $${params.length}`;
      }

      const result = await pool.query(`
        SELECT t.*, COUNT(el.id) AS usage_count
        FROM ${table} t
        LEFT JOIN employee_licenses el ON el.${usageColumn} = t.name
        ${where}
        GROUP BY t.id
        ORDER BY t.sort_order, t.name
      `, params);

      res.json(result.rows);
    } catch (err) {
      console.error(`GET /${table} error:`, err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  });

  // POST / - create
  router.post('/', authenticate, requireRole(...MANAGE_ROLES), async (req, res) => {
    const { name } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: `${label} name is required.` });
    }

    try {
      const cols = ['name'];
      const values = [name.trim()];
      for (const field of editable) {
        if (field !== 'name' && req.body[field] !== undefined) {
          cols.push(field);
          values.push(req.body[field]);
        }
      }

      const placeholders = values.map((_, i) => `$${i + 1}`).join(', ');
      const result = await pool.query(
        `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders}) RETURNING *`,
        values
      );

      await logAudit(req, `CREATE_${table.toUpperCase()}`, result.rows[0].id, null, result.rows[0]);
      res.status(201).json(result.rows[0]);
    } catch (err) {
      console.error(`POST /${table} error:`, err);
      if (err.code === '23505') {
        return res.status(400).json({ error: `A ${label.toLowerCase()} named "${name.trim()}" already exists.` });
      }
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  });

  // PUT /:id - update
  router.put('/:id', authenticate, requireRole(...MANAGE_ROLES), async (req, res) => {
    try {
      const existing = await pool.query(`SELECT * FROM ${table} WHERE id = $1`, [req.params.id]);
      if (existing.rows.length === 0) {
        return res.status(404).json({ error: `${label} not found.` });
      }
      const before = existing.rows[0];

      if (req.body.name !== undefined && !req.body.name.trim()) {
        return res.status(400).json({ error: `${label} name cannot be empty.` });
      }

      const sets = [];
      const values = [req.params.id];
      for (const field of editable) {
        if (req.body[field] !== undefined) {
          values.push(field === 'name' ? req.body[field].trim() : req.body[field]);
          sets.push(`${field} = $${values.length}`);
        }
      }

      if (!sets.length) return res.json(before);
      sets.push('updated_at = NOW()');

      const result = await pool.query(
        `UPDATE ${table} SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
        values
      );
      const after = result.rows[0];

      // Licence records store the value by name, so keep them in sync on rename.
      if (after.name !== before.name) {
        await pool.query(
          `UPDATE employee_licenses SET ${usageColumn} = $2, updated_at = NOW() WHERE ${usageColumn} = $1`,
          [before.name, after.name]
        );
      }

      await logAudit(req, `UPDATE_${table.toUpperCase()}`, req.params.id, before, after);
      res.json(after);
    } catch (err) {
      console.error(`PUT /${table}/:id error:`, err);
      if (err.code === '23505') {
        return res.status(400).json({ error: `A ${label.toLowerCase()} with that name already exists.` });
      }
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  });

  // DELETE /:id - blocked while referenced by licence records
  router.delete('/:id', authenticate, requireRole(...MANAGE_ROLES), async (req, res) => {
    try {
      const existing = await pool.query(`SELECT * FROM ${table} WHERE id = $1`, [req.params.id]);
      if (existing.rows.length === 0) {
        return res.status(404).json({ error: `${label} not found.` });
      }

      const inUse = await pool.query(
        `SELECT COUNT(*) AS count FROM employee_licenses WHERE ${usageColumn} = $1`,
        [existing.rows[0].name]
      );
      if (parseInt(inUse.rows[0].count) > 0) {
        return res.status(400).json({
          error: `Cannot delete "${existing.rows[0].name}" because ${inUse.rows[0].count} licence record(s) use it. Reassign those records first, or deactivate this entry instead.`
        });
      }

      await pool.query(`DELETE FROM ${table} WHERE id = $1`, [req.params.id]);
      await logAudit(req, `DELETE_${table.toUpperCase()}`, req.params.id, existing.rows[0], null);

      res.json({ message: `${label} deleted successfully.` });
    } catch (err) {
      console.error(`DELETE /${table}/:id error:`, err);
      res.status(500).json({ error: 'An internal server error occurred.' });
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
