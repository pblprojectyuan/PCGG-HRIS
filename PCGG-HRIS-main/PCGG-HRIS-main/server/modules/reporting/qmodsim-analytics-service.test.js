const { EventEmitter } = require('node:events');
const path = require('node:path');
const { PassThrough } = require('node:stream');
jest.mock('./qmodsim-observations', () => ({ loadObservations: jest.fn() }));
const { loadObservations } = require('./qmodsim-observations');
const {
  createQmodsimAnalyticsService,
  executeModels,
  validateInputs,
} = require('./qmodsim-analytics-service');

const inputs = {
  seed: 1,
  service_time: { sample_size: 10 },
  queue: { terminals: 2, capacity: 4 },
  attendance: {
    transition_matrix: [
      [0.80, 0.08, 0.05, 0.02, 0.04, 0.01],
      [0.55, 0.20, 0.15, 0.03, 0.05, 0.02],
      [0.40, 0.15, 0.30, 0.05, 0.07, 0.03],
      [0.55, 0.10, 0.15, 0.08, 0.10, 0.02],
      [0.30, 0.05, 0.03, 0.02, 0.58, 0.02],
      [0.20, 0.05, 0.10, 0.05, 0.10, 0.50],
    ],
    modeled_employee_count: 60,
    forecast_workdays: 240,
    average_daily_pay_php: 1500,
    deduction_policy: {
      work_minutes_per_day: 480,
      grace_waived: true,
      mean_grace_minutes: 8,
      mean_tardy_minutes: 30,
      mean_undertime_minutes: 60,
      awol_coefficient: 1,
    },
  },
  reliability: { stages: [{}, {}], buffer_hours: 72 },
};
const results = { m1: {}, m2: {}, m3: {}, m4: {}, m5: {}, m6: {}, m7: {} };

function createChild(output = results, exitCode = 0) {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = jest.fn();
  child.stdin.on('finish', () => {
    if (output !== null) child.stdout.end(JSON.stringify(output));
    child.emit('close', exitCode);
  });
  return child;
}

test('runs all models without loading biometric samples', async () => {
  const pool = { query: jest.fn().mockResolvedValue({ rows: [{
    scenario_id: 'pcgg-demo-v2',
    scenario_version: 2,
    source_kind: 'synthetic_test_fixture',
    model_inputs: inputs,
    created_at: '2026-11-24T00:00:00.000Z',
  }] }) };
  const runModels = jest.fn().mockResolvedValue(results);
  const observed = { ...inputs };
  loadObservations.mockResolvedValue({ inputs: observed, provenance: { scans: 'test observations' } });
  const service = createQmodsimAnalyticsService(pool, { runModels });

  const response = await service.getAnalysis();
  expect(response.scenario).toMatchObject({ id: 'pcgg-demo-v2', version: 2, source: 'database_observations' });
  expect(response.model_inputs.biometrics).toBeUndefined();
  expect(response.results.m6).toBeDefined();
  expect(response.provenance.scans).toBe('test observations');
  expect(response.results).toBe(results);
  expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('qmodsim_test_scenarios'), ['pcgg-demo-v2']);
  expect(runModels).toHaveBeenCalledWith(observed);
  await service.getAnalysis();
  expect(pool.query).toHaveBeenCalledTimes(1);
});

test('shares concurrent work and rejects invalid fixture workloads', async () => {
  const pool = { query: jest.fn().mockResolvedValue({ rows: [{
    scenario_id: 'pcgg-demo-v2',
    scenario_version: 2,
    source_kind: 'synthetic_test_fixture',
    model_inputs: inputs,
  }] }) };
  let finish;
  loadObservations.mockResolvedValue({ inputs, provenance: {} });
  const runModels = jest.fn(() => new Promise(resolve => { finish = resolve; }));
  const service = createQmodsimAnalyticsService(pool, { runModels });
  const first = service.getAnalysis();
  const second = service.getAnalysis();
  expect(pool.query).toHaveBeenCalledTimes(1);
  await new Promise(resolve => setImmediate(resolve));
  finish(results);
  await expect(first).resolves.toMatchObject({ results });
  await expect(second).resolves.toMatchObject({ results });

  expect(() => validateInputs({
    ...inputs,
    attendance: { ...inputs.attendance, forecast_workdays: 100000 },
  })).toThrow('QMODSIM_INVALID_FIXTURE');
});

test('fails explicitly when the model runtime exits unsuccessfully', async () => {
  const spawn = jest.fn(() => createChild(null, 1));
  await expect(executeModels(inputs, {
    spawn,
    timeoutMs: 1000,
  })).rejects.toThrow('QMODSIM_EXECUTION_FAILED');
  const expectedQmodsimRoot = path.resolve(__dirname, '..', '..', '..', '..', '..', 'qmodsim');
  expect(spawn.mock.calls[0][2].cwd).toBe(path.dirname(expectedQmodsimRoot));
});

test('accepts all model results but rejects a missing model', async () => {
  await expect(executeModels(inputs, { spawn: () => createChild(results) })).resolves.toEqual(results);
  const { m6, ...incomplete } = results;
  await expect(executeModels(inputs, { spawn: () => createChild(incomplete) }))
    .rejects.toThrow('QMODSIM_INVALID_OUTPUT');
});
