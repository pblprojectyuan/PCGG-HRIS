/**
 * Punch ingestion unit tests — pure logic only.
 * The pg pool and the wfh-attendance helpers are mocked; no live database
 * or CrossChex account required.
 */
// wfh-attendance requires ../db (a live pool) — replace with a fixed UTC+8
// implementation matching its real {date, time, dayOfWeek} shape.
jest.mock('../../utils/wfh-attendance', () => ({
  MANILA_TZ: 'Asia/Manila',
  getManilaParts: (date) => {
    const d = new Date(new Date(date).getTime() + 8 * 3600 * 1000);
    const p = (n) => String(n).padStart(2, '0');
    return {
      date: `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`,
      time: `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`,
      dayOfWeek: d.getUTCDay(),
    };
  },
  getCurrentShift: () => Promise.resolve(null),
  determineStatus: () => 'Present',
}));

const {
  createPunchIngestionService,
  normalizePunch,
  parseCheckTime,
  toManila,
  sanitizeRawPayload,
} = require('./punch-ingestion-service');

const mockQuery = jest.fn();
const mockClientQuery = jest.fn();
const mockClient = { query: mockClientQuery, release: jest.fn() };
const mockPool = { query: mockQuery, connect: jest.fn(() => Promise.resolve(mockClient)) };
const mockOutbox = { enqueue: jest.fn(() => Promise.resolve()) };

const service = createPunchIngestionService({ pool: mockPool, outbox: mockOutbox });
const { ingestPunches, recomputeDay } = service;

beforeEach(() => {
  mockQuery.mockReset();
  mockClientQuery.mockReset();
  mockClient.release.mockClear();
  mockOutbox.enqueue.mockClear();
  mockClientQuery.mockImplementation((sql) => Promise.resolve({ rows: [], rowCount: 1 }));
});

// --------------------------------------------------------------------------
describe('parseCheckTime', () => {
  test('naive timestamp is interpreted as Asia/Manila (UTC+8)', () => {
    const d = parseCheckTime('2026-10-01 08:30:00');
    expect(d.toISOString()).toBe('2026-10-01T00:30:00.000Z');
  });

  test('explicit +08:00 offset is honored as-is', () => {
    const d = parseCheckTime('2026-10-01T08:30:00+08:00');
    expect(d.toISOString()).toBe('2026-10-01T00:30:00.000Z');
  });

  test('Z (UTC) timestamps are honored', () => {
    const d = parseCheckTime('2026-10-01T08:30:00Z');
    expect(d.toISOString()).toBe('2026-10-01T08:30:00.000Z');
  });

  test('returns null for garbage', () => {
    expect(parseCheckTime('not a date')).toBeNull();
    expect(parseCheckTime('')).toBeNull();
    expect(parseCheckTime(null)).toBeNull();
  });
});

// --------------------------------------------------------------------------
describe('normalizePunch', () => {
  test('accepts documented field names', () => {
    const p = normalizePunch({
      workno: '1001',
      checktime: '2026-10-01 08:00:00',
      sn: 'FD3-ABC123',
      checktype: 'in',
      verifytype: 'face',
    });
    expect(p).not.toBeNull();
    expect(p.workno).toBe('1001');
    expect(p.device_sn).toBe('FD3-ABC123');
    expect(p.check_type).toBe('in');
    expect(p.verify_mode).toBe('face');
    expect(p.check_time_utc.toISOString()).toBe('2026-10-01T00:00:00.000Z');
  });

  test('accepts field-name variants', () => {
    const p = normalizePunch({
      employee_workno: '1002',
      check_time: '2026-10-01T17:05:00+08:00',
      serial_number: 'FD3-XYZ',
    });
    expect(p.workno).toBe('1002');
    expect(p.device_sn).toBe('FD3-XYZ');
  });

  test('returns null without identifier or timestamp', () => {
    expect(normalizePunch({ checktime: '2026-10-01 08:00:00' })).toBeNull();
    expect(normalizePunch({ workno: '1001' })).toBeNull();
    expect(normalizePunch(null)).toBeNull();
    expect(normalizePunch('string')).toBeNull();
  });
});

// --------------------------------------------------------------------------
describe('toManila', () => {
  test('UTC instant maps to correct Manila date + HH:MM', () => {
    // 2026-10-01 23:30 UTC = 2026-10-02 07:30 Manila
    const { punch_date, hhmm } = toManila(new Date('2026-10-01T23:30:00Z'));
    expect(punch_date).toBe('2026-10-02');
    expect(hhmm).toBe('07:30');
  });
});

// --------------------------------------------------------------------------
describe('sanitizeRawPayload', () => {
  test('strips vendor name fields only for matched punches', () => {
    const raw = { workno: '1', employee_name: 'Juan Cruz', checktime: 'x' };
    expect(sanitizeRawPayload(raw, true)).toEqual({ workno: '1', checktime: 'x' });
    expect(sanitizeRawPayload(raw, false)).toEqual(raw);
  });
});

// --------------------------------------------------------------------------
describe('ingestPunches', () => {
  function stubHappyPath({ punches = [], existing = [] } = {}) {
    mockQuery.mockImplementation((sql) => {
      if (/FROM employees/.test(sql)) {
        return Promise.resolve({ rows: [{ emp_id: 'PCGG-001' }] });
      }
      if (/FROM biometric_punches_raw/.test(sql)) {
        return Promise.resolve({ rows: punches, rowCount: punches.length });
      }
      if (/INSERT INTO audit_trail/.test(sql)) {
        return Promise.resolve({ rows: [], rowCount: 1 });
      }
      return Promise.resolve({ rows: [], rowCount: 0 });
    });
    mockClientQuery.mockImplementation((sql) => {
      if (/INSERT INTO biometric_punches_raw/.test(sql)) {
        return Promise.resolve({ rowCount: 1, rows: [{ id: 1 }] });
      }
      if (/FROM biometric_punches_raw/.test(sql)) {
        return Promise.resolve({ rows: punches, rowCount: punches.length });
      }
      if (/SELECT \* FROM attendance/.test(sql)) {
        return Promise.resolve({ rows: existing, rowCount: existing.length });
      }
      return Promise.resolve({ rows: [], rowCount: 1 });
    });
  }

  test('inserts mapped punch in a transaction and recomputes the attendance day', async () => {
    stubHappyPath({
      punches: [
        { check_time_utc: '2026-10-01 00:00:00+00' }, // 08:00 Manila
        { check_time_utc: '2026-10-01 09:05:00+00' }, // 17:05 Manila
      ],
      existing: [],
    });

    const summary = await ingestPunches([
      { workno: '1001', checktime: '2026-10-01 08:00:00', sn: 'FD3-1' },
    ]);

    expect(summary.inserted).toBe(1);
    expect(summary.recomputed).toBe(1);
    expect(summary.unmapped).toEqual([]);

    const tx = mockClientQuery.mock.calls.map(([sql]) => String(sql).trim());
    expect(tx[0]).toBe('BEGIN');
    expect(tx[tx.length - 1]).toBe('COMMIT');

    const insertAtt = mockClientQuery.mock.calls.find(([sql]) =>
      /INSERT INTO attendance/.test(sql)
    );
    expect(insertAtt).toBeTruthy();
    const [, params] = insertAtt;
    expect(params[1]).toBe('PCGG-001');       // emp_id
    expect(params[2]).toBe('2026-10-01');     // punch_date
    expect(params[3]).toBe('08:00');          // earliest punch -> time_in
    expect(params[4]).toBe('17:05');          // latest punch -> time_out
    expect(params[6]).toBe('CrossChex FaceDeep 3');
  });

  test('persists an attendance.punch.received outbox event in the same transaction', async () => {
    stubHappyPath({ punches: [{ check_time_utc: '2026-10-01 00:00:00+00' }], existing: [] });

    await ingestPunches([
      { workno: '1001', checktime: '2026-10-01 08:00:00', sn: 'FD3-1' },
    ]);

    expect(mockOutbox.enqueue).toHaveBeenCalledTimes(1);
    const [client, event] = mockOutbox.enqueue.mock.calls[0];
    expect(client).toBe(mockClient);
    expect(event.event_type).toBe('attendance.punch.received');
    expect(event.event_version).toBe(1);
    expect(event.payload.workno).toBe('1001');
    expect(event.payload).not.toHaveProperty('employee_name');
  });

  test('rolls back the whole batch on insert failure', async () => {
    mockQuery.mockImplementation(() => Promise.resolve({ rows: [] }));
    mockClientQuery.mockImplementation((sql) => {
      if (/INSERT INTO biometric_punches_raw/.test(sql)) {
        return Promise.reject(new Error('db gone'));
      }
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    await expect(ingestPunches([
      { workno: '1', checktime: '2026-10-01 08:00:00', sn: 'FD3-1' },
    ])).rejects.toThrow('db gone');

    const tx = mockClientQuery.mock.calls.map(([sql]) => String(sql).trim());
    expect(tx).toContain('ROLLBACK');
  });

  test('unmapped workno is stored without attendance row', async () => {
    mockQuery.mockImplementation((sql) => {
      if (/FROM employees/.test(sql)) return Promise.resolve({ rows: [] });
      return Promise.resolve({ rows: [], rowCount: 1 });
    });
    mockClientQuery.mockImplementation((sql) => {
      if (/INSERT INTO biometric_punches_raw/.test(sql)) {
        return Promise.resolve({ rowCount: 1, rows: [{ id: 1 }] });
      }
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    const summary = await ingestPunches([
      { workno: '9999', checktime: '2026-10-01 08:00:00', sn: 'FD3-1' },
    ]);

    expect(summary.inserted).toBe(1);
    expect(summary.recomputed).toBe(0);
    expect(summary.unmapped).toEqual(['9999']);
  });

  test('duplicate punch is skipped idempotently', async () => {
    mockQuery.mockImplementation((sql) => {
      if (/FROM employees/.test(sql)) {
        return Promise.resolve({ rows: [{ emp_id: 'PCGG-001' }] });
      }
      return Promise.resolve({ rows: [], rowCount: 1 });
    });
    mockClientQuery.mockImplementation((sql) => {
      if (/INSERT INTO biometric_punches_raw/.test(sql)) {
        return Promise.resolve({ rowCount: 0, rows: [] }); // ON CONFLICT DO NOTHING
      }
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    const summary = await ingestPunches([
      { workno: '1001', checktime: '2026-10-01 08:00:00', sn: 'FD3-1' },
    ]);

    expect(summary.inserted).toBe(0);
    expect(summary.duplicates).toBe(1);
  });

  test('rejects punches from devices not on the allow-list', async () => {
    const restricted = createPunchIngestionService({
      pool: mockPool, outbox: mockOutbox, deviceSerials: ['FD3-AUTHORIZED'],
    });
    mockQuery.mockImplementation(() => Promise.resolve({ rows: [] }));
    mockClientQuery.mockImplementation((sql) => {
      if (/INSERT INTO biometric_punches_raw/.test(sql)) {
        return Promise.resolve({ rowCount: 1, rows: [{ id: 1 }] });
      }
      return Promise.resolve({ rows: [], rowCount: 0 });
    });

    const summary = await restricted.ingestPunches([
      { workno: '1', checktime: '2026-10-01 08:00:00', sn: 'FD3-ROGUE' },
      { workno: '1', checktime: '2026-10-01 08:00:00', sn: 'FD3-AUTHORIZED' },
    ]);

    expect(summary.rejected).toBe(1);
    const inserts = mockClientQuery.mock.calls.filter(([sql]) =>
      /INSERT INTO biometric_punches_raw/.test(sql)
    );
    expect(inserts.length).toBe(1);
    expect(inserts[0][1][0]).toBe('FD3-AUTHORIZED');
  });

  test('fails closed in production when the allow-list is empty', async () => {
    const strict = createPunchIngestionService({
      pool: mockPool, outbox: mockOutbox, deviceSerials: [], requireAllowList: true,
    });
    const summary = await strict.ingestPunches([
      { workno: '1', checktime: '2026-10-01 08:00:00', sn: 'FD3-1' },
    ]);
    expect(summary.rejected).toBe(1);
    expect(summary.inserted).toBe(0);
  });

  test('does not overwrite a different-source attendance row with times', async () => {
    stubHappyPath({
      punches: [{ check_time_utc: '2026-10-01 00:00:00+00' }],
      existing: [{
        id: 42, emp_id: 'PCGG-001', date: '2026-10-01',
        time_in: '07:55', time_out: '17:00',
        status: 'Present', source: 'Web WFH (Friday)',
      }],
    });

    await ingestPunches([
      { workno: '1001', checktime: '2026-10-01 08:00:00', sn: 'FD3-1' },
    ]);

    // The merge UPDATE keeps existing values; conflict is audited.
    const update = mockClientQuery.mock.calls.find(([sql]) =>
      /UPDATE attendance SET time_in = \$1, time_out = \$2 WHERE id/.test(sql)
    );
    expect(update).toBeTruthy();
    expect(update[1]).toEqual(['07:55', '17:00', 42]);

    const conflictAudit = mockClientQuery.mock.calls.find(([sql, params]) =>
      /INSERT INTO audit_trail/.test(sql) && params?.[1] === 'CROSSCHEX_SOURCE_CONFLICT'
    );
    expect(conflictAudit).toBeTruthy();
  });
});

// --------------------------------------------------------------------------
describe('recomputeDay', () => {
  test('single punch produces time_in only', async () => {
    mockQuery.mockImplementation((sql) => {
      if (/FROM biometric_punches_raw/.test(sql)) {
        return Promise.resolve({
          rows: [{ check_time_utc: '2026-10-01 00:15:00+00' }],
          rowCount: 1,
        });
      }
      if (/FROM employee_shifts/.test(sql)) return Promise.resolve({ rows: [] });
      return Promise.resolve({ rows: [], rowCount: 0 });
    });
    mockClientQuery.mockImplementation((sql) => {
      if (/SELECT \* FROM attendance/.test(sql)) {
        return Promise.resolve({ rows: [], rowCount: 0 });
      }
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    await recomputeDay('PCGG-001', '2026-10-01');

    const insert = mockClientQuery.mock.calls.find(([sql]) =>
      /INSERT INTO attendance/.test(sql)
    );
    expect(insert[1][3]).toBe('08:15');
    expect(insert[1][4]).toBeNull();
  });

  test('reads only non-archived attendance rows', async () => {
    mockQuery.mockImplementation((sql) => {
      if (/FROM biometric_punches_raw/.test(sql)) {
        return Promise.resolve({ rows: [{ check_time_utc: '2026-10-01 00:15:00+00' }] });
      }
      return Promise.resolve({ rows: [], rowCount: 0 });
    });
    mockClientQuery.mockImplementation(() => Promise.resolve({ rows: [], rowCount: 0 }));

    await recomputeDay('PCGG-001', '2026-10-01');

    const sel = mockClientQuery.mock.calls.find(([sql]) => /SELECT \* FROM attendance/.test(sql));
    expect(sel[0]).toContain('archived_at IS NULL');
  });
});
