const { Client } = require('pg');
const { createSessionSecurityService } = require('../identity/session-security-service');
const { integerSetting } = require('../../utils/resource-config');

const HR = new Set(['Super Administrator', 'HR Administrator']);
const TOPICS = new Set(['dtr', 'overtime', 'pass-slips', 'leave', 'saln', 'compliance-review', 'internal-reports', 'announcements', 'announcement-reads', 'password-resets', 'notifications']);

function canReceive(user, event) {
  if (!event || event.version !== 1 || !TOPICS.has(event.topic)) return false;
  if (event.topic === 'saln') return false;
  if (event.topic === 'internal-reports') {
    return event.employee === user.emp_id ||
      (HR.has(user.role) && Array.isArray(event.excluded) && !event.excluded.includes(user.emp_id));
  }
  if (event.topic === 'notifications') return !!event.employee && event.employee === user.emp_id;
  if (HR.has(user.role)) return true;
  if (event.topic === 'password-resets' || event.topic === 'compliance-review') return false;
  if (event.topic === 'announcements') {
    return event.published === true && (event.audience === 'All Employees' ||
      (event.audience === 'Department' && !!user.department && event.department === user.department));
  }
  if (event.topic === 'announcement-reads') {
    return !!event.employee && event.employee === user.emp_id;
  }
  return (!!event.employee && event.employee === user.emp_id) ||
    (['dtr', 'leave'].includes(event.topic) && user.role === 'Payroll Officer') ||
    (user.role === 'Department Supervisor' && !!user.department && event.department === user.department);
}

function createLiveRefresh({ pool, env = process.env, clientFactory = options => new Client(options),
  sessionSecurity = createSessionSecurityService(pool), logger = console }) {
  const connections = new Set();
  const maxHttpConnections = integerSetting(env, 'HTTP_MAX_CONNECTIONS', 200, 10, 2000);
  const maxStreams = Math.min(60, Math.max(1, maxHttpConnections - Math.max(8, Math.ceil(maxHttpConnections / 4))));
  let client = null;
  let retry = null;
  let running = false;
  let ready = false;
  let heartbeat = null;

  function closeStreams() {
    for (const connection of connections) connection.res.end();
  }

  function scheduleRetry() {
    if (!running || retry) return;
    retry = setTimeout(() => {
      retry = null;
      connect();
    }, 5000);
    retry.unref();
  }

  async function deliver(connection, event) {
    const user = connection.user;
    if (!event || event.version !== 1 || !TOPICS.has(event.topic) || event.topic === 'saln') return;
    if (!HR.has(user.role) && event.employee !== user.emp_id &&
        !(event.topic === 'announcements' && event.published === true) &&
        !(user.role === 'Department Supervisor' && ['dtr', 'overtime', 'pass-slips', 'leave'].includes(event.topic)) &&
        !(user.role === 'Payroll Officer' && ['dtr', 'leave'].includes(event.topic))) return;
    connection.pending.push(event);
    if (connection.pending.length > 128) {
      connection.res.end();
      return;
    }
    if (connection.checking) return;
    connection.checking = true;
    try {
      while (connection.pending.length && connections.has(connection)) {
        const batch = connection.pending.splice(0);
        const state = await sessionSecurity.getSessionState(user.emp_id);
        if (!connections.has(connection)) return;
        if (!state || !state.is_active || state.status === 'Inactive' ||
            state.role !== user.role || state.session_version !== user.session_version ||
            state.email_verified === false || state.must_change_password ||
            (user.exp && user.exp * 1000 <= Date.now())) {
          connection.res.end();
          return;
        }
        const currentUser = { ...user, department: state.department };
        const topics = new Set(batch.filter(item => canReceive(currentUser, item))
          .map(item => item.topic === 'announcement-reads' ? 'announcements' : item.topic));
        for (const topic of topics) {
          if (!connection.res.write(`data: ${topic}\n\n`)) {
            connection.res.end();
            return;
          }
        }
      }
    } catch (error) {
      logger.error('[LiveRefresh] Session verification failed:', error.message);
      connection.res.end();
    } finally {
      connection.checking = false;
    }
  }

  async function connect() {
    if (!running || client) return;
    const connectionString = env.DATABASE_URL_DIRECT || pool.options.connectionString;
    try {
      const url = new URL(connectionString);
      if (!env.DATABASE_URL_DIRECT && /-pooler(?:\.|$)/i.test(url.hostname)) {
        throw new Error('DATABASE_URL_DIRECT must use a direct PostgreSQL connection, not a transaction pooler.');
      }
      const listener = clientFactory({ ...pool.options, connectionString });
      client = listener;
      const failed = error => {
        if (client !== listener) return;
        ready = false;
        client = null;
        if (heartbeat) clearInterval(heartbeat);
        heartbeat = null;
        logger.error('[LiveRefresh] PostgreSQL listener disconnected:', error?.message || 'connection ended');
        closeStreams();
        Promise.resolve(listener.end()).catch(endError => logger.error('[LiveRefresh] Listener cleanup failed:', endError.message));
        scheduleRetry();
      };
      listener.on('error', failed);
      listener.on('end', () => failed());
      listener.on('notification', message => {
        if (message.channel !== 'hris_live_refresh') return;
        let event;
        try {
          event = JSON.parse(message.payload);
        } catch {
          logger.error('[LiveRefresh] Invalid invalidation signal received.');
          return;
        }
        for (const connection of connections) {
          deliver(connection, event);
        }
      });
      await listener.connect();
      const expected = await pool.query('SELECT instance_id FROM hris_live_refresh_identity WHERE singleton = true');
      const actual = await listener.query('SELECT instance_id FROM hris_live_refresh_identity WHERE singleton = true');
      if (!expected.rows[0] || expected.rows[0].instance_id !== actual.rows[0]?.instance_id) {
        throw new Error('Direct listener is connected to a different database.');
      }
      const result = await listener.query(`
        SELECT COUNT(*)::int AS count FROM pg_trigger
        WHERE tgname = 'hris_live_refresh' AND NOT tgisinternal
          AND tgrelid IN ('dtr_corrections'::regclass, 'overtime_requests'::regclass,
            'pass_slips'::regclass, 'leave_requests'::regclass, 'saln_records'::regclass,
            'announcements'::regclass, 'announcement_reads'::regclass, 'password_reset_requests'::regclass,
            'compliance_review_requests'::regclass, 'internal_reports'::regclass, 'notifications'::regclass)
      `);
      if (result.rows[0].count !== 11) throw new Error('Live refresh triggers are missing.');
      await listener.query('LISTEN hris_live_refresh');
      if (client !== listener || !running) return;
      ready = true;
      heartbeat = setInterval(() => {
        listener.query('SELECT 1').catch(failed);
      }, 30000);
      heartbeat.unref();
      logger.log('[LiveRefresh] PostgreSQL listener ready.');
    } catch (error) {
      logger.error('[LiveRefresh] Listener unavailable:', error.message);
      const failedClient = client;
      client = null;
      ready = false;
      if (failedClient) {
        try { await failedClient.end(); } catch (endError) {
          logger.error('[LiveRefresh] Listener cleanup failed:', endError.message);
        }
      }
      closeStreams();
      scheduleRetry();
    }
  }

  function open(req, res) {
    if (!ready) {
      res.set('Retry-After', '5');
      return res.status(503).json({ error: 'Live updates are temporarily unavailable.', code: 'UNAVAILABLE' });
    }
    const accountCount = [...connections].filter(item => item.user.emp_id === req.user.emp_id).length;
    if (connections.size >= maxStreams || accountCount >= 3) {
      res.set('Retry-After', '10');
      return res.status(503).json({ error: 'Live update connection limit reached.', code: 'UNAVAILABLE' });
    }
    res.status(200).set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    const connection = { user: req.user, res, checking: false, pending: [] };
    connections.add(connection);
    const ping = setInterval(() => {
      if (!res.write(': heartbeat\n\n')) res.end();
    }, 15000);
    const lifetime = req.user.exp ? Math.max(1, Math.min(45000, req.user.exp * 1000 - Date.now())) : 45000;
    const expiry = setTimeout(() => res.end(), lifetime);
    res.once('close', () => {
      clearInterval(ping);
      clearTimeout(expiry);
      connections.delete(connection);
    });
    res.write(': connected\n\n');
  }

  return {
    start() { if (!running) { running = true; connect(); } },
    stop() {
      running = false;
      ready = false;
      if (retry) clearTimeout(retry);
      if (heartbeat) clearInterval(heartbeat);
      retry = null;
      heartbeat = null;
      closeStreams();
      const listener = client;
      client = null;
      if (listener) Promise.resolve(listener.end()).catch(error => logger.error('[LiveRefresh] Listener cleanup failed:', error.message));
    },
    open,
  };
}

module.exports = { createLiveRefresh, canReceive };
