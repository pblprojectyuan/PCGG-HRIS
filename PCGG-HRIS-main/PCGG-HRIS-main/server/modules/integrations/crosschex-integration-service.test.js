/**
 * CrossChex integration service unit tests — pool and axios mocked.
 */
jest.mock('axios');
jest.mock('../../db', () => ({ query: jest.fn().mockResolvedValue({ rows: [{}] }) }));
jest.mock('pg', () => ({ Client: jest.fn() }));
jest.mock('../../middleware/auth', () => ({
  authenticate: (req, res, next) => next(),
  requireRole: () => (req, res, next) => next(),
}));
const axios = require('axios');
const {
  createCrosschexIntegrationService,
  readCrosschexConfig,
} = require('./crosschex-integration-service');

const mockQuery = jest.fn();
const mockPool = { query: mockQuery };
const mockIngestion = {
  ingestPunches: jest.fn(() => Promise.resolve({
    inserted: 2, duplicates: 0, skipped: 0, rejected: 0, unmapped: [], recomputed: 1,
  })),
  remapWorkno: jest.fn(() => Promise.resolve({ punches: 3, days: 2 })),
};

const service = createCrosschexIntegrationService({ pool: mockPool, punchIngestion: mockIngestion });

const ENV_KEYS = [
  'CROSSCHEX_ENABLED', 'CROSSCHEX_API_KEY', 'CROSSCHEX_API_SECRET',
  'CROSSCHEX_API_BASE', 'CROSSCHEX_API_URL',
  'CROSSCHEX_SYNC_INTERVAL_MINUTES', 'CROSSCHEX_POLL_INTERVAL_MINUTES',
  'CROSSCHEX_DEVICE_SERIALS', 'CROSSCHEX_WEBHOOK_SECRET',
  'CROSSCHEX_LOOKBACK_HOURS', 'CROSSCHEX_REQUEST_TIMEOUT_MS',
  'CROSSCHEX_SYNC_TIMEOUT_MS', 'CROSSCHEX_SYNC_MAX_PAGES',
  'CROSSCHEX_SYNC_MAX_RECORDS', 'CROSSCHEX_BACKFILL_MAX_DAYS',
  'CROSSCHEX_SYNC_PAGE_SIZE', 'DATABASE_URL_DIRECT',
];
let savedEnv;

beforeEach(() => {
  savedEnv = {};
  for (const k of ENV_KEYS) { savedEnv[k] = process.env[k]; delete process.env[k]; }
  mockQuery.mockReset();
  mockIngestion.ingestPunches.mockClear();
  mockIngestion.remapWorkno.mockClear();
  axios.post.mockReset();
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k];
  }
});

describe('readCrosschexConfig', () => {
  test('reads the new env names', () => {
    process.env.CROSSCHEX_ENABLED = 'true';
    process.env.CROSSCHEX_API_BASE = 'https://example.test';
    process.env.CROSSCHEX_SYNC_INTERVAL_MINUTES = '30';
    process.env.CROSSCHEX_DEVICE_SERIALS = 'FD3-1, FD3-2';
    const cfg = readCrosschexConfig();
    expect(cfg.enabled).toBe(true);
    expect(cfg.apiBase).toBe('https://example.test');
    expect(cfg.syncIntervalMinutes).toBe(30);
    expect(cfg.deviceSerials).toEqual(['FD3-1', 'FD3-2']);
  });

  test('falls back to the legacy env names with a deprecation path', () => {
    process.env.CROSSCHEX_API_URL = 'https://legacy.test';
    process.env.CROSSCHEX_POLL_INTERVAL_MINUTES = '5';
    const cfg = readCrosschexConfig();
    expect(cfg.apiBase).toBe('https://legacy.test');
    expect(cfg.syncIntervalMinutes).toBe(5);
  });

  test('new name wins over the legacy name', () => {
    process.env.CROSSCHEX_API_BASE = 'https://new.test';
    process.env.CROSSCHEX_API_URL = 'https://old.test';
    expect(readCrosschexConfig().apiBase).toBe('https://new.test');
  });
});

describe('isEnabled', () => {
  test('requires CROSSCHEX_ENABLED + key + secret', () => {
    expect(service.isEnabled()).toBe(false);
    process.env.CROSSCHEX_ENABLED = 'true';
    expect(service.isEnabled()).toBe(false);
    process.env.CROSSCHEX_API_KEY = 'k';
    process.env.CROSSCHEX_API_SECRET = 's';
    expect(service.isEnabled()).toBe(true);
  });

  describe('credential rotation and encrypted outbound transport policy', () => {
    function makeService() {
      mockQuery.mockResolvedValue({ rows: [] });
      return createCrosschexIntegrationService({ pool: mockPool, punchIngestion: mockIngestion });
    }

    test('refreshes the cached token when either provider credential changes', async () => {
      process.env.CROSSCHEX_API_KEY = 'test-key-one';
      process.env.CROSSCHEX_API_SECRET = 'test-secret-one';
      axios.post.mockResolvedValue({ data: { payload: { token: 'test-token' } } });
      const instance = makeService();
      await instance.getToken();
      await instance.getToken();
      expect(axios.post).toHaveBeenCalledTimes(1);
      process.env.CROSSCHEX_API_KEY = 'test-key-two';
      await instance.getToken();
      process.env.CROSSCHEX_API_SECRET = 'test-secret-two';
      await instance.getToken();
      expect(axios.post).toHaveBeenCalledTimes(3);
      expect(axios.post.mock.calls[2][1].payload).toEqual({ api_key: 'test-key-two', api_secret: 'test-secret-two' });
      expect(axios.post.mock.calls[2][2].maxRedirects).toBe(0);
    });

    test.each(['http://example.test', 'invalid-url', 'https://user:password@example.test'])('rejects unsafe API base %s before sending credentials', async base => {
      process.env.CROSSCHEX_API_BASE = base;
      await expect(makeService().getToken()).rejects.toMatchObject({ code: 'CROSSCHEX_INVALID_URL' });
      expect(axios.post).not.toHaveBeenCalled();
    });

    test('does not fall back to a revoked old credential after provider rejection', async () => {
      const instance = makeService();
      process.env.CROSSCHEX_API_KEY = 'replacement-test-key';
      axios.post.mockRejectedValue(new Error('synthetic provider rejection'));
      await expect(instance.getToken()).rejects.toThrow('synthetic provider rejection');
      expect(axios.post).toHaveBeenCalledTimes(1);
    });
  });
});

describe('extractRecords', () => {
  test('accepts list and single-record shapes', () => {
    expect(service.extractRecords({ payload: { list: [1, 2] } })).toEqual([1, 2]);
    expect(service.extractRecords({ list: [3] })).toEqual([3]);
    expect(service.extractRecords({ workno: '1', checktime: 't' })).toEqual([{ workno: '1', checktime: 't' }]);
    expect(service.extractRecords({})).toEqual([]);
    expect(service.extractRecords(null)).toEqual([]);
  });
});

describe('handleWebhook', () => {
  const res = () => {
    const r = { statusCode: 0, body: null };
    r.status = (c) => { r.statusCode = c; return r; };
    r.json = (b) => { r.body = b; return r; };
    return r;
  };

  test('202 when no records found', async () => {
    const r = res();
    await service.handleWebhook({ body: {}, headers: {} }, r);
    expect(r.statusCode).toBe(202);
    expect(mockIngestion.ingestPunches).not.toHaveBeenCalled();
  });

  test('ingests and returns the summary', async () => {
    const r = res();
    await service.handleWebhook(
      { body: { payload: { list: [{ workno: '1' }] } }, headers: {} }, r
    );
    expect(r.statusCode).toBe(200);
    expect(r.body.received).toBe(1);
    expect(r.body.inserted).toBe(2);
    expect(mockIngestion.ingestPunches).toHaveBeenCalledWith(
      [{ workno: '1' }], { source: 'crosschex-webhook' }
    );
  });
});

describe('logWebhook (via handleWebhook)', () => {
  test('redacts secret-bearing headers before storing', async () => {
    mockQuery.mockImplementation(() => Promise.resolve({ rows: [], rowCount: 1 }));
    const r = (() => { const x = { status: () => x, json: () => x }; return x; })();
    await service.handleWebhook({
      body: { list: [{ workno: '1' }] },
      headers: { 'x-crosschex-secret': 'TOPSECRET', host: 'x', 'x-api-key': 'ALSOSECRET' },
    }, r);

    const logCall = mockQuery.mock.calls.find(([sql]) => /crosschex_webhook_log/.test(sql));
    expect(logCall).toBeTruthy();
    const headers = JSON.parse(logCall[1][0]);
    expect(headers['x-crosschex-secret']).toBe('[redacted]');
    expect(headers['x-api-key']).toBe('[redacted]');
    expect(headers.host).toBe('x');
    expect(JSON.stringify(headers)).not.toContain('TOPSECRET');
  });
});

describe('getStatus / listUnmatchedWorknos / resolveWorkno', () => {
  test('getStatus aggregates counters', async () => {
    mockQuery.mockImplementation((sql) => {
      if (/integration_sync_state/.test(sql)) return Promise.resolve({ rows: [{ ok: 1 }] });
      if (/webhook_log/.test(sql)) return Promise.resolve({ rows: [{ c: 5, last: 'd' }] });
      return Promise.resolve({ rows: [{ c: 3 }] });
    });
    const s = await service.getStatus();
    expect(s.punches_today).toBe(3);
    expect(s.webhook_log.deliveries).toBe(5);
  });

  test('resolveWorkno 404s for unknown employee', async () => {
    mockQuery.mockImplementation(() => Promise.resolve({ rows: [], rowCount: 0 }));
    await expect(service.resolveWorkno('1001', 'PCGG-999', 'admin'))
      .rejects.toMatchObject({ status: 404 });
  });

  test('resolveWorkno backfills punches via attendance service', async () => {
    mockQuery.mockImplementation((sql) => {
      if (/FROM employees/.test(sql)) {
        return Promise.resolve({ rows: [{ emp_id: 'PCGG-001', biometric_id: null }], rowCount: 1 });
      }
      return Promise.resolve({ rows: [], rowCount: 1 });
    });
    const out = await service.resolveWorkno('1001', 'PCGG-001', 'admin');
    expect(out.success).toBe(true);
    expect(out.punches).toBe(3);
    expect(mockIngestion.remapWorkno).toHaveBeenCalledWith('1001', 'PCGG-001');
  });
});

describe('runManualSync', () => {
  test('503s when integration is not configured', async () => {
    await expect(service.runManualSync({})).rejects.toMatchObject({ status: 503 });
  });
});

describe('bounded sync configuration', () => {
  let warningLog;
  let readIsolatedConfig;

  beforeEach(() => {
    warningLog = jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.isolateModules(() => {
      readIsolatedConfig = require('./crosschex-integration-service').readCrosschexConfig;
    });
  });

  afterEach(() => {
    warningLog.mockRestore();
  });

  test('uses finite defaults and keeps existing aliases', () => {
    expect(readCrosschexConfig()).toMatchObject({
      requestTimeoutMs: 15000, syncTimeoutMs: 120000, maxPages: 50,
      maxRecords: 10000, maxWindowDays: 31, pageSize: 500,
      lookbackHours: 24, syncIntervalMinutes: 15,
    });
  });

  test('does not warn for absent, empty, or valid explicit settings', () => {
    readIsolatedConfig();
    process.env.CROSSCHEX_SYNC_MAX_PAGES = '';
    readIsolatedConfig();
    process.env.CROSSCHEX_SYNC_MAX_PAGES = '20';
    expect(readIsolatedConfig().maxPages).toBe(20);
    expect(warningLog).not.toHaveBeenCalled();
  });

  test.each([
    ['CROSSCHEX_SYNC_INTERVAL_MINUTES', 'syncIntervalMinutes', 15, 1440],
    ['CROSSCHEX_LOOKBACK_HOURS', 'lookbackHours', 24, 744],
    ['CROSSCHEX_REQUEST_TIMEOUT_MS', 'requestTimeoutMs', 15000, 15000],
    ['CROSSCHEX_SYNC_TIMEOUT_MS', 'syncTimeoutMs', 120000, 120000],
    ['CROSSCHEX_SYNC_MAX_PAGES', 'maxPages', 50, 50],
    ['CROSSCHEX_SYNC_MAX_RECORDS', 'maxRecords', 10000, 10000],
    ['CROSSCHEX_BACKFILL_MAX_DAYS', 'maxWindowDays', 31, 31],
    ['CROSSCHEX_SYNC_PAGE_SIZE', 'pageSize', 500, 500],
  ])('warns once without exposing invalid %s values', (name, property, fallback, maximum) => {
    process.env[name] = 'synthetic-private-configuration';
    expect(readIsolatedConfig()[property]).toBe(fallback);
    readIsolatedConfig();
    expect(warningLog).toHaveBeenCalledTimes(1);
    expect(warningLog).toHaveBeenCalledWith(
      `[CrossChex] ${name} must be an integer between 1 and ${maximum}; using ${fallback}.`
    );
    expect(JSON.stringify(warningLog.mock.calls)).not.toContain(process.env[name]);
  });

  test.each([
    ['999999', 50],
    ['2.9', 2],
  ])('warns once when clamping or flooring explicit settings', (value, expected) => {
    process.env.CROSSCHEX_SYNC_MAX_PAGES = value;
    expect(readIsolatedConfig().maxPages).toBe(expected);
    readIsolatedConfig();
    expect(warningLog).toHaveBeenCalledTimes(1);
    expect(warningLog).toHaveBeenCalledWith(
      `[CrossChex] CROSSCHEX_SYNC_MAX_PAGES must be an integer between 1 and 50; using ${expected}.`
    );
    expect(JSON.stringify(warningLog.mock.calls)).not.toContain(value);
  });

  test.each(['Infinity', 'NaN', '-1', '0', '', 'not-a-number'])('rejects unsafe numeric configuration %p', (value) => {
    for (const key of ENV_KEYS.filter((key) => /TIMEOUT|MAX_|PAGE_SIZE|LOOKBACK|INTERVAL/.test(key))) {
      process.env[key] = value;
    }
    expect(readCrosschexConfig()).toMatchObject({
      requestTimeoutMs: 15000, syncTimeoutMs: 120000, maxPages: 50,
      maxRecords: 10000, maxWindowDays: 31, pageSize: 500,
      lookbackHours: 24, syncIntervalMinutes: 15,
    });
  });

  test('clamps large values and floors positive fractional limits', () => {
    process.env.CROSSCHEX_SYNC_MAX_PAGES = '5000000';
    process.env.CROSSCHEX_SYNC_MAX_RECORDS = '1000000';
    process.env.CROSSCHEX_BACKFILL_MAX_DAYS = '1000';
    process.env.CROSSCHEX_REQUEST_TIMEOUT_MS = '1000000';
    process.env.CROSSCHEX_SYNC_TIMEOUT_MS = '1000000';
    process.env.CROSSCHEX_SYNC_PAGE_SIZE = '1000000';
    process.env.CROSSCHEX_SYNC_INTERVAL_MINUTES = '1000000';
    process.env.CROSSCHEX_LOOKBACK_HOURS = '1000000';
    expect(readCrosschexConfig()).toMatchObject({
      requestTimeoutMs: 15000, syncTimeoutMs: 120000, maxPages: 50,
      maxRecords: 10000, maxWindowDays: 31, pageSize: 500,
      lookbackHours: 744, syncIntervalMinutes: 1440,
    });
    process.env.CROSSCHEX_SYNC_MAX_PAGES = '2.9';
    expect(readCrosschexConfig().maxPages).toBe(2);
  });
});

describe('sync admission, bounds, and resource cleanup', () => {
  const window = { begin_time: '2026-01-01T00:00:00Z', end_time: '2026-01-02T00:00:00Z' };
  const tick = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
  const deferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  };
  let client;
  let createSyncLockClient;
  let request;
  let sync;
  let errorLog;
  let warningLog;
  let currentTime;

  function newClient(acquired = true) {
    const { EventEmitter } = require('events');
    const result = new EventEmitter();
    result.connect = jest.fn().mockResolvedValue();
    result.query = jest.fn().mockImplementation((sql) => Promise.resolve({
      rows: [{ acquired: /pg_try_advisory_lock/.test(sql) && acquired }],
    }));
    result.end = jest.fn().mockResolvedValue();
    return result;
  }

  function makeService() {
    return createCrosschexIntegrationService({
      pool: mockPool, punchIngestion: mockIngestion, createSyncLockClient,
      request, now: () => currentTime,
    });
  }

  function mockPages(pages) {
    let index = 0;
    request.mockImplementation((url, envelope) => Promise.resolve({
      data: { payload: envelope.header.nameSpace === 'authorize.token'
        ? { token: 'synthetic-token' } : pages[Math.min(index++, pages.length - 1)] },
    }));
  }

  const watermarkWrites = () => mockQuery.mock.calls.filter(([sql]) => /poll_watermark = \$2/.test(sql));
  const recordRequests = () => request.mock.calls.filter(([, envelope]) => envelope.header.nameSpace === 'attendance.record');

  beforeEach(() => {
    process.env.CROSSCHEX_ENABLED = 'true';
    process.env.CROSSCHEX_API_KEY = 'synthetic-key';
    process.env.CROSSCHEX_API_SECRET = 'synthetic-secret';
    currentTime = Date.parse('2026-02-01T00:00:00Z');
    client = newClient();
    createSyncLockClient = jest.fn(() => client);
    request = jest.fn();
    mockQuery.mockResolvedValue({ rows: [{}], rowCount: 1 });
    mockIngestion.ingestPunches.mockImplementation(async () => ({
      inserted: 2, duplicates: 0, skipped: 0, rejected: 0, unmapped: [], recomputed: 1,
    }));
    errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
    warningLog = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockPages([{ list: [], pages: 1 }]);
    sync = makeService();
  });

  afterEach(() => {
    errorLog.mockRestore();
    warningLog.mockRestore();
    jest.useRealTimers();
  });

  test('retains the manual result shape and releases the dedicated lock', async () => {
    await expect(sync.runManualSync(window)).resolves.toMatchObject({
      success: true, fetched: 0,
      window: { begin: window.begin_time, end: window.end_time }, inserted: 2,
    });
    expect(createSyncLockClient).toHaveBeenCalledWith({ timeoutMs: 15000 });
    expect(client.connect).toHaveBeenCalledTimes(1);
    expect(client.query.mock.calls).toEqual([
      ['SELECT pg_try_advisory_lock($1) AS acquired', [1128814675]],
      ['SELECT pg_advisory_unlock($1)', [1128814675]],
    ]);
    expect(client.end).toHaveBeenCalledTimes(1);
    expect(client.listenerCount('error')).toBe(0);
    expect(watermarkWrites()).toHaveLength(1);
    expect(recordRequests()[0][1].payload).toMatchObject({ per_page: 500, page: 1 });
  });

  test.each([
    { begin_time: window.begin_time }, { end_time: window.end_time },
    { begin_time: '', end_time: window.end_time },
    { begin_time: null, end_time: window.end_time },
    { begin_time: 1, end_time: window.end_time },
    { begin_time: 'bad-date', end_time: window.end_time },
    { begin_time: '2026-02-30T00:00:00Z', end_time: '2026-03-03T00:00:00Z' },
    { begin_time: window.end_time, end_time: window.begin_time },
    { begin_time: window.begin_time, end_time: window.begin_time },
    { begin_time: window.begin_time, end_time: '2026-02-01T00:00:00.001Z' },
  ])('rejects invalid or oversized manual windows before acquiring resources: %p', async (input) => {
    await expect(sync.runManualSync(input)).rejects.toMatchObject({ status: 400 });
    expect(createSyncLockClient).not.toHaveBeenCalled();
    expect(mockQuery).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  test('accepts the exact 31-day boundary, including timezone offsets', async () => {
    await expect(sync.runManualSync({
      begin_time: '2026-01-01T08:00:00+08:00', end_time: '2026-02-01T00:00:00Z',
    })).resolves.toMatchObject({ success: true });
  });

  test('catches up an old watermark without dropping the older interval', async () => {
    mockQuery.mockImplementation(async (sql) => ({
      rows: /SELECT poll_watermark/.test(sql) ? [{ poll_watermark: '2025-01-01T00:00:00Z' }] : [{}],
    }));
    await sync.runManualSync();
    const payload = recordRequests()[0][1].payload;
    expect(payload.begin_time).toBe('2024-12-31T23:50:00.000Z');
    expect(Date.parse(payload.end_time) - Date.parse(payload.begin_time)).toBe(31 * 86400000);
    expect(watermarkWrites()[0][1][1].toISOString()).toBe(payload.end_time);
  });

  test('blocks manual and scheduled overlap across service objects before any new work', async () => {
    const pending = deferred();
    mockIngestion.ingestPunches.mockReturnValueOnce(pending.promise);
    const first = sync.runManualSync(window);
    await tick();
    expect(mockIngestion.ingestPunches).toHaveBeenCalledTimes(1);
    const other = makeService();
    const queryCount = mockQuery.mock.calls.length;
    await expect(other.runManualSync(window)).rejects.toMatchObject({ status: 409 });
    await expect(other.scheduledPoll()).resolves.toBeUndefined();
    expect(warningLog).toHaveBeenCalledWith(expect.stringContaining('Poll skipped'));
    expect(mockQuery).toHaveBeenCalledTimes(queryCount);
    expect(createSyncLockClient).toHaveBeenCalledTimes(1);
    pending.resolve({ inserted: 1 });
    await first;
  });

  test('rejects cross-instance advisory-lock contention and closes the unused client', async () => {
    client = newClient(false);
    await expect(sync.runManualSync(window)).rejects.toMatchObject({ status: 409 });
    await sync.scheduledPoll();
    expect(client.end).toHaveBeenCalledTimes(2);
    expect(client.query.mock.calls.every(([sql]) => /pg_try_advisory_lock/.test(sql))).toBe(true);
    expect(request).not.toHaveBeenCalled();
    expect(mockQuery).not.toHaveBeenCalled();
  });

  test('fails closed without a direct lock dependency', async () => {
    const noLock = createCrosschexIntegrationService({ pool: mockPool, punchIngestion: mockIngestion });
    await expect(noLock.runManualSync(window)).rejects.toMatchObject({ status: 503 });
    expect(request).not.toHaveBeenCalled();
    await expect(sync.runManualSync(window)).resolves.toMatchObject({ success: true });
  });

  test.each(['connect', 'acquire', 'unlock', 'end'])('cleans up lock resources after %s failure', async (stage) => {
    const failure = new Error('synthetic sensitive provider message');
    if (stage === 'connect') client.connect.mockRejectedValueOnce(failure);
    if (stage === 'acquire') client.query.mockRejectedValueOnce(failure);
    if (stage === 'unlock') client.query.mockResolvedValueOnce({ rows: [{ acquired: true }] }).mockRejectedValueOnce(failure);
    if (stage === 'end') client.end.mockRejectedValueOnce(failure);
    await expect(sync.runManualSync(window)).rejects.toMatchObject({
      status: 503, message: 'CrossChex sync is temporarily unavailable.',
    });
    expect(client.end).toHaveBeenCalledTimes(1);
    expect(client.listenerCount('error')).toBe(0);
    if (['connect', 'acquire'].includes(stage)) {
      expect(mockIngestion.ingestPunches).not.toHaveBeenCalled();
      expect(watermarkWrites()).toHaveLength(0);
    }
    client = newClient();
    await expect(sync.runManualSync(window)).resolves.toMatchObject({ success: true });
  });

  test('unlocks after fetch failures without ingesting, advancing, or exposing provider details', async () => {
    request.mockRejectedValue(new Error('secret-bearing vendor error'));
    await expect(sync.runManualSync(window)).rejects.toMatchObject({
      status: 503, code: 'CROSSCHEX_SYNC_FAILED',
    });
    expect(mockIngestion.ingestPunches).not.toHaveBeenCalled();
    expect(watermarkWrites()).toHaveLength(0);
    expect(mockQuery.mock.calls.find(([sql]) => /last_error = \$1/.test(sql))[1]).toEqual(['CROSSCHEX_SYNC_FAILED']);
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain('secret-bearing');
    expect(client.query).toHaveBeenLastCalledWith('SELECT pg_advisory_unlock($1)', [1128814675]);
    expect(client.end).toHaveBeenCalledTimes(1);
  });

  test('unlocks after ingestion failures without advancing the watermark', async () => {
    mockIngestion.ingestPunches.mockRejectedValueOnce(new Error('DB failure'));
    await expect(sync.runManualSync(window)).rejects.toMatchObject({ status: 503 });
    expect(watermarkWrites()).toHaveLength(0);
    expect(client.end).toHaveBeenCalledTimes(1);
  });

  test.each([
    [{ list: [{}], pages: 51 }, 'CROSSCHEX_SYNC_PAGE_LIMIT'],
    [{ list: [{}], count: 10001 }, 'CROSSCHEX_SYNC_RECORD_LIMIT'],
    [{ list: 'invalid', pages: 1 }, 'CROSSCHEX_INVALID_RESPONSE'],
    [{ error: 'vendor failure' }, 'CROSSCHEX_INVALID_RESPONSE'],
    [{ list: [], pages: 'Infinity' }, 'CROSSCHEX_INVALID_RESPONSE'],
    [{ list: [], pages: 1.5 }, 'CROSSCHEX_INVALID_RESPONSE'],
    [{ list: [], count: -1 }, 'CROSSCHEX_INVALID_RESPONSE'],
    [{ list: [], pages: 2 }, 'CROSSCHEX_INVALID_RESPONSE'],
    [{ list: [], pages: 1, count: 1 }, 'CROSSCHEX_INVALID_RESPONSE'],
  ])('rejects unbounded or incomplete provider metadata without truncating: %p', async (payload, code) => {
    mockPages([payload]);
    await expect(sync.runManualSync(window)).rejects.toMatchObject({ status: 503, code });
    expect(mockIngestion.ingestPunches).not.toHaveBeenCalled();
    expect(watermarkWrites()).toHaveLength(0);
    expect(client.end).toHaveBeenCalledTimes(1);
  });

  test('caps page count even when the vendor omits metadata', async () => {
    process.env.CROSSCHEX_SYNC_MAX_PAGES = '2';
    process.env.CROSSCHEX_SYNC_PAGE_SIZE = '1';
    mockPages([{ list: [{}] }, { list: [{}] }, { list: [] }]);
    await expect(sync.runManualSync(window)).rejects.toMatchObject({ code: 'CROSSCHEX_SYNC_PAGE_LIMIT' });
    expect(recordRequests()).toHaveLength(2);
    expect(mockIngestion.ingestPunches).not.toHaveBeenCalled();
    expect(watermarkWrites()).toHaveLength(0);
  });

  test('caps records cumulatively instead of slicing or dropping a page', async () => {
    process.env.CROSSCHEX_SYNC_MAX_RECORDS = '3';
    mockPages([{ list: [{}, {}], pages: 2 }, { list: [{}, {}], pages: 2 }]);
    await expect(sync.runManualSync(window)).rejects.toMatchObject({ code: 'CROSSCHEX_SYNC_RECORD_LIMIT' });
    expect(mockIngestion.ingestPunches).not.toHaveBeenCalled();
    expect(watermarkWrites()).toHaveLength(0);
  });

  test.each([
    [{ list: [{}], pages: 3 }, { list: [{}], pages: 2 }],
    [{ list: [{}], pages: 2, count: 3 }, { list: [{}], pages: 2, count: 2 }],
  ])('rejects changing provider totals rather than silently truncating pages: %p', async (...pages) => {
    mockPages(pages);
    await expect(sync.runManualSync(window)).rejects.toMatchObject({ code: 'CROSSCHEX_INVALID_RESPONSE' });
    expect(mockIngestion.ingestPunches).not.toHaveBeenCalled();
    expect(watermarkWrites()).toHaveLength(0);
  });

  test('retains declared totals when subsequent pages omit metadata', async () => {
    mockPages([{ list: [{}], pages: 3, count: 3 }, { list: [{}] }, { list: [{}] }]);
    await expect(sync.runManualSync(window)).resolves.toMatchObject({ fetched: 3 });
    expect(recordRequests()).toHaveLength(3);
  });

  test('rejects a provider list larger than its declared count', async () => {
    mockPages([{ list: [{}, {}], pages: 1, count: 1 }]);
    await expect(sync.runManualSync(window)).rejects.toMatchObject({ code: 'CROSSCHEX_INVALID_RESPONSE' });
    expect(mockIngestion.ingestPunches).not.toHaveBeenCalled();
    expect(watermarkWrites()).toHaveLength(0);
  });

  test('ingests complete pages exactly at configured limits and caches the token', async () => {
    process.env.CROSSCHEX_SYNC_MAX_PAGES = '2';
    process.env.CROSSCHEX_SYNC_MAX_RECORDS = '2';
    mockPages([{ list: [{ workno: '1' }], pages: 2 }, { list: [{ workno: '2' }], pages: 2 }]);
    await expect(sync.runManualSync(window)).resolves.toMatchObject({ fetched: 2 });
    expect(mockIngestion.ingestPunches).toHaveBeenCalledWith(
      [{ workno: '1' }, { workno: '2' }], { source: 'crosschex-poll' }
    );
    expect(request).toHaveBeenCalledTimes(3);
  });

  test('uses the remaining total deadline for both token and record requests', async () => {
    process.env.CROSSCHEX_SYNC_TIMEOUT_MS = '20000';
    request.mockImplementation(async (url, envelope) => {
      if (envelope.header.nameSpace === 'authorize.token') {
        currentTime += 12000;
        return { data: { payload: { token: 'synthetic-token' } } };
      }
      return { data: { payload: { list: [], pages: 1 } } };
    });
    await sync.runManualSync(window);
    expect(request.mock.calls.map(([, , options]) => options.timeout)).toEqual([15000, 8000]);
    expect(request.mock.calls.every(([, , options]) => options.signal instanceof AbortSignal)).toBe(true);
  });

  test('stops before the next request when the total budget expires', async () => {
    process.env.CROSSCHEX_SYNC_TIMEOUT_MS = '100';
    request.mockImplementation(async () => {
      currentTime += 101;
      return { data: { payload: { token: 'synthetic-token' } } };
    });
    await expect(sync.runManualSync(window)).rejects.toMatchObject({ code: 'CROSSCHEX_SYNC_DEADLINE' });
    expect(request).toHaveBeenCalledTimes(1);
    expect(mockIngestion.ingestPunches).not.toHaveBeenCalled();
    expect(watermarkWrites()).toHaveLength(0);
    expect(client.end).toHaveBeenCalledTimes(1);
  });

  test('aborts a hung HTTP request at the whole-cycle deadline', async () => {
    jest.useFakeTimers();
    process.env.CROSSCHEX_SYNC_TIMEOUT_MS = '100';
    request.mockImplementation((url, envelope, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
    }));
    const running = sync.runManualSync(window);
    const rejected = expect(running).rejects.toMatchObject({ code: 'CROSSCHEX_SYNC_DEADLINE' });
    await tick();
    await jest.advanceTimersByTimeAsync(100);
    await rejected;
    await tick();
    expect(request.mock.calls[0][2].signal.aborted).toBe(true);
    expect(watermarkWrites()).toHaveLength(0);
    expect(client.end).toHaveBeenCalledTimes(1);
  });

  test('retains the lock after deadline until non-cancellable ingestion actually stops', async () => {
    jest.useFakeTimers();
    process.env.CROSSCHEX_SYNC_TIMEOUT_MS = '100';
    const pending = deferred();
    mockIngestion.ingestPunches.mockReturnValueOnce(pending.promise);
    const running = sync.runManualSync(window);
    const rejected = expect(running).rejects.toMatchObject({ code: 'CROSSCHEX_SYNC_DEADLINE' });
    await tick();
    expect(mockIngestion.ingestPunches).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(100);
    await rejected;
    expect(client.end).not.toHaveBeenCalled();
    expect(client.query).toHaveBeenCalledTimes(1);
    await expect(makeService().runManualSync(window)).rejects.toMatchObject({ status: 409 });
    pending.resolve({ inserted: 1 });
    await tick();
    expect(watermarkWrites()).toHaveLength(0);
    expect(client.end).toHaveBeenCalledTimes(1);
    await expect(sync.runManualSync(window)).resolves.toMatchObject({ success: true });
  });

  test('cleans up a late acquired lock after deadline without starting any fetch', async () => {
    jest.useFakeTimers();
    process.env.CROSSCHEX_SYNC_TIMEOUT_MS = '100';
    const pending = deferred();
    client.query.mockReturnValueOnce(pending.promise);
    const running = sync.runManualSync(window);
    const rejected = expect(running).rejects.toMatchObject({ code: 'CROSSCHEX_SYNC_DEADLINE' });
    await tick();
    await jest.advanceTimersByTimeAsync(100);
    await rejected;
    expect(client.end).not.toHaveBeenCalled();
    pending.resolve({ rows: [{ acquired: true }] });
    await tick();
    expect(client.query).toHaveBeenLastCalledWith('SELECT pg_advisory_unlock($1)', [1128814675]);
    expect(client.end).toHaveBeenCalledTimes(1);
    expect(request).not.toHaveBeenCalled();
  });

  test('does not advance after losing the advisory-lock connection during ingestion', async () => {
    mockIngestion.ingestPunches.mockImplementationOnce(async () => {
      client.emit('error', new Error('disconnected'));
      return { inserted: 1 };
    });
    await expect(sync.runManualSync(window)).rejects.toMatchObject({ code: 'CROSSCHEX_SYNC_LOCK_LOST' });
    expect(watermarkWrites()).toHaveLength(0);
    expect(client.end).toHaveBeenCalledTimes(1);
  });

  test('closes a connection that finishes connecting after the deadline without acquiring a lock', async () => {
    jest.useFakeTimers();
    process.env.CROSSCHEX_SYNC_TIMEOUT_MS = '100';
    const pending = deferred();
    client.connect.mockReturnValueOnce(pending.promise);
    const running = sync.runManualSync(window);
    const rejected = expect(running).rejects.toMatchObject({ code: 'CROSSCHEX_SYNC_DEADLINE' });
    await jest.advanceTimersByTimeAsync(100);
    await rejected;
    expect(client.end).not.toHaveBeenCalled();
    await expect(makeService().runManualSync(window)).rejects.toMatchObject({ status: 409 });
    pending.resolve();
    await tick();
    expect(client.query).not.toHaveBeenCalled();
    expect(client.end).toHaveBeenCalledTimes(1);
    expect(request).not.toHaveBeenCalled();
  });

  test('suspends a scheduled poll after repeated failures and releases resources', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ consecutive_failures: 5 }] });
    await expect(sync.scheduledPoll()).resolves.toBeUndefined();
    expect(request).not.toHaveBeenCalled();
    expect(mockIngestion.ingestPunches).not.toHaveBeenCalled();
    expect(client.query).toHaveBeenLastCalledWith('SELECT pg_advisory_unlock($1)', [1128814675]);
    expect(client.end).toHaveBeenCalledTimes(1);
  });

  test('handles scheduled state-read errors, logs a safe failure, and releases resources', async () => {
    mockQuery.mockRejectedValueOnce(new Error('synthetic private SQL'));
    await expect(sync.scheduledPoll()).resolves.toBeUndefined();
    expect(errorLog).toHaveBeenCalledWith('[CrossChex] Poll failed:', 'CROSSCHEX_SYNC_FAILED');
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain('private SQL');
    expect(request).not.toHaveBeenCalled();
    expect(client.end).toHaveBeenCalledTimes(1);
  });

  test('normalizes provider errors with non-string codes', async () => {
    request.mockRejectedValueOnce(Object.assign(new Error('private error'), { code: 500 }));
    await expect(sync.runManualSync(window)).rejects.toMatchObject({ status: 503, code: 'CROSSCHEX_SYNC_FAILED' });
    expect(client.end).toHaveBeenCalledTimes(1);
  });
});

describe('sync route availability mapping and direct lock wiring', () => {
  let routeService;
  let syncHandler;
  let errorLog;

  beforeEach(() => {
    const routeModule = require('../../routes/integrations-crosschex');
    routeService = routeModule.service;
    syncHandler = routeModule.router.stack.find((layer) => layer.route?.path === '/sync')
      .route.stack.slice(-1)[0].handle;
    errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test.each([
    [409, 'A CrossChex sync is already running.', 'A CrossChex sync is already running.'],
    [503, 'synthetic private provider failure', 'An internal server error occurred.'],
  ])('maps sync failure to HTTP %i without returning a skipped success', async (status, message, expected) => {
    jest.spyOn(routeService, 'runManualSync').mockRejectedValueOnce(Object.assign(new Error(message), { status }));
    const res = {
      status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
    };
    await syncHandler({ body: {} }, res);
    expect(res.status).toHaveBeenCalledWith(status);
    expect(res.json).toHaveBeenCalledWith({ error: expected });
    if (status === 503) expect(res.set).toHaveBeenCalledWith('Retry-After', '5');
    else expect(res.set).not.toHaveBeenCalled();
  });

  test('fails closed when no direct database URL is provided', async () => {
    process.env.CROSSCHEX_ENABLED = 'true';
    process.env.CROSSCHEX_API_KEY = 'synthetic-key';
    process.env.CROSSCHEX_API_SECRET = 'synthetic-secret';
    const { Client } = require('pg');
    Client.mockClear();
    await expect(routeService.runManualSync()).rejects.toMatchObject({
      status: 503, code: 'CROSSCHEX_SYNC_LOCK_UNAVAILABLE',
    });
    expect(Client).not.toHaveBeenCalled();
    expect(axios.post).not.toHaveBeenCalled();
  });

  test('creates a bounded dedicated direct client rather than borrowing a pooled connection', async () => {
    process.env.CROSSCHEX_ENABLED = 'true';
    process.env.CROSSCHEX_API_KEY = 'synthetic-key';
    process.env.CROSSCHEX_API_SECRET = 'synthetic-secret';
    process.env.DATABASE_URL_DIRECT = 'postgresql://synthetic.invalid/isolated-test';
    const { EventEmitter } = require('events');
    const { Client } = require('pg');
    const client = new EventEmitter();
    client.connect = jest.fn().mockResolvedValue();
    client.query = jest.fn().mockResolvedValue({ rows: [{ acquired: true }] });
    client.end = jest.fn().mockResolvedValue();
    Client.mockImplementation(() => client);
    axios.post.mockRejectedValueOnce(new Error('synthetic provider failure'));
    await expect(routeService.runManualSync()).rejects.toMatchObject({ status: 503 });
    expect(Client).toHaveBeenCalledWith({
      connectionString: 'postgresql://synthetic.invalid/isolated-test',
      connectionTimeoutMillis: 15000, query_timeout: 15000, statement_timeout: 15000,
      application_name: 'crosschex-sync-lock',
    });
    expect(client.end).toHaveBeenCalledTimes(1);
    expect(client.listenerCount('error')).toBe(0);
    expect(errorLog).toHaveBeenCalled();
  });
});
