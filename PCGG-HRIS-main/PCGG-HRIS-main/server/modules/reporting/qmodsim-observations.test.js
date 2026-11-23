const { loadObservations, fitArrivals } = require('./qmodsim-observations');

const config = {
  arrivals: { t_start: 450, t_end: 480, t_cutoff: 480, sigma: 8 },
  service_time: { family: 'gamma', sample_size: 100 },
  queue: { terminals: 2, capacity: 4 },
  attendance: { modeled_employee_count: 60 },
  biometrics: { impostor_pairs: 100 },
  reliability: {},
};

function dataPool() {
  const bins = Array.from({ length: 12 }, (_, i) => ({
    bin_start_minute: 420 + i * 5, arrivals: 20 + i * 5, days: 10,
  }));
  const data = {
    'qmodsim-arrivals': bins,
    'qmodsim-transitions': [{ from_state: 0, to_state: 2, observations: 30 }],
    'qmodsim-scans': [{ n: 100, mean_s: 8, sd_s: 4, frr: 0.05 }],
    'qmodsim-reliability': [
      { stage_name: 'terminal', uptime_hours: 1000, repair_hours: 2 },
      { stage_name: 'cloud', uptime_hours: 500, repair_hours: 4 },
    ],
    'qmodsim-arrival-fallback': bins,
    'qmodsim-transition-fallback': [{ from_state: 2, to_state: 2, observations: 40 }],
    'qmodsim-cohort': [{ active: 12 }],
  };
  return {
    data,
    query: jest.fn(sql => {
      const key = sql.match(/\/\* (qmodsim-[\w-]+) \*\//)[1];
      return Promise.resolve({ rows: data[key] });
    }),
  };
}

test('derives model inputs from observations and reflects changed data', async () => {
  const pool = dataPool();
  const first = await loadObservations(pool, config);
  expect(first.inputs.attendance.modeled_employee_count).toBe(12);
  expect(first.inputs.attendance.transition_matrix[0][2]).toBe(31 / 36);
  expect(first.inputs.service_time.mean_s).toBe(8);
  expect(first.inputs.queue.synthetic_frr).toBe(0.05);
  expect(first.inputs.biometrics).toBeUndefined();
  expect(first.provenance.m6).toContain('deferred');
  expect(pool.query.mock.calls.some(([sql]) => sql.includes('qmodsim_biometric_samples'))).toBe(false);
  expect(first.provenance.transitions).toBe('Attendance records');
  pool.data['qmodsim-scans'][0].mean_s = 10;
  pool.data['qmodsim-scans'][0].frr = 0.1;
  pool.data['qmodsim-reliability'][0].uptime_hours = 2000;
  const second = await loadObservations(pool, config);
  expect(second.inputs.service_time.mean_s).toBe(10);
  expect(second.inputs.queue.synthetic_frr).toBe(0.1);
  expect(second.inputs.reliability.stages[0].mtbf_h).toBe(2000);
  expect(config.service_time.mean_s).toBeUndefined();
});

test('uses seeded observations for insufficient attendance and rejects insufficient telemetry', async () => {
  const pool = dataPool();
  pool.data['qmodsim-arrivals'] = [];
  pool.data['qmodsim-transitions'] = [];
  const result = await loadObservations(pool, config);
  expect(result.provenance.arrivals).toBe('Seeded arrival observations');
  expect(result.provenance.transitions).toBe('Seeded transition observations');
  pool.data['qmodsim-scans'][0].n = 2;
  await expect(loadObservations(pool, config)).rejects.toThrow('QMODSIM_INSUFFICIENT_OBSERVATIONS');
});

test('rejects incomplete or inconsistent arrival windows', () => {
  const bins = dataPool().data['qmodsim-arrivals'];
  bins[0].days = 2;
  expect(() => fitArrivals(bins, 10, config.arrivals)).toThrow('QMODSIM_INSUFFICIENT_OBSERVATIONS');
});
