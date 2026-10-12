/**
 * CrossChex integration service unit tests — pool and axios mocked.
 */
jest.mock('axios');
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
