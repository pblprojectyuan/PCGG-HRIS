const path = require('path');
const { spawn: defaultSpawn } = require('node:child_process');
const { loadObservations } = require('./qmodsim-observations');

const SCENARIO_ID = 'pcgg-demo-v2';
const MAX_INPUT_BYTES = 64 * 1024;
const MAX_OUTPUT_BYTES = 256 * 1024;
const EXPECTED_MODELS = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'];

function serviceError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function validateInputs(inputs) {
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) {
    throw serviceError('QMODSIM_INVALID_FIXTURE');
  }
  const service = inputs.service_time;
  const queue = inputs.queue;
  const attendance = inputs.attendance;
  const deductionPolicy = attendance && attendance.deduction_policy;
  const reliability = inputs.reliability;
  if (!Number.isInteger(inputs.seed) ||
      !service || !Number.isInteger(service.sample_size) ||
      service.sample_size < 1 || service.sample_size > 100000 ||
      !queue || !Number.isInteger(queue.terminals) || queue.terminals < 1 || queue.terminals > 32 ||
      !Number.isInteger(queue.capacity) || queue.capacity < queue.terminals || queue.capacity > 200 ||
      !attendance || !Array.isArray(attendance.transition_matrix) ||
      attendance.transition_matrix.length !== 6 ||
      attendance.transition_matrix.some(row => !Array.isArray(row) || row.length !== 6 ||
        row.some(value => !Number.isFinite(value) || value < 0 || value > 1) ||
        Math.abs(row.reduce((sum, value) => sum + value, 0) - 1) > 1e-9) ||
      !Number.isInteger(attendance.modeled_employee_count) ||
      attendance.modeled_employee_count < 1 || attendance.modeled_employee_count > 100000 ||
      !Number.isInteger(attendance.forecast_workdays) ||
      attendance.forecast_workdays < 1 || attendance.forecast_workdays > 3660 ||
      !Number.isFinite(attendance.average_daily_pay_php) ||
      attendance.average_daily_pay_php <= 0 || attendance.average_daily_pay_php > 10000000 ||
      !deductionPolicy || !Number.isFinite(deductionPolicy.work_minutes_per_day) ||
      deductionPolicy.work_minutes_per_day <= 0 || deductionPolicy.work_minutes_per_day > 1440 ||
      typeof deductionPolicy.grace_waived !== 'boolean' ||
      !Number.isFinite(deductionPolicy.mean_grace_minutes) ||
      deductionPolicy.mean_grace_minutes < 0 || deductionPolicy.mean_grace_minutes > deductionPolicy.work_minutes_per_day ||
      !Number.isFinite(deductionPolicy.mean_tardy_minutes) ||
      deductionPolicy.mean_tardy_minutes < 0 || deductionPolicy.mean_tardy_minutes > deductionPolicy.work_minutes_per_day ||
      !Number.isFinite(deductionPolicy.mean_undertime_minutes) ||
      deductionPolicy.mean_undertime_minutes < 0 || deductionPolicy.mean_undertime_minutes > deductionPolicy.work_minutes_per_day ||
      !Number.isFinite(deductionPolicy.awol_coefficient) ||
      deductionPolicy.awol_coefficient < 0 || deductionPolicy.awol_coefficient > 1 ||
      !reliability || !Array.isArray(reliability.stages) ||
      reliability.stages.length < 2 || reliability.stages.length > 10 ||
      !Number.isFinite(reliability.buffer_hours) ||
      reliability.buffer_hours < 0 || reliability.buffer_hours > 8760) {
    throw serviceError('QMODSIM_INVALID_FIXTURE');
  }
}

function executeModels(inputs, options = {}) {
  const python = options.python || process.env.QMODSIM_PYTHON ||
    (process.platform === 'win32' ? 'python' : 'python3');
  const qmodsimRoot = options.qmodsimRoot || process.env.QMODSIM_ROOT ||
    path.resolve(__dirname, '..', '..', '..', '..', '..', 'qmodsim');
  const pythonPath = path.dirname(qmodsimRoot);
  const childEnv = {
    ...process.env,
    PYTHONPATH: [pythonPath, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
  };
  const payload = JSON.stringify(inputs);
  if (Buffer.byteLength(payload, 'utf8') > MAX_INPUT_BYTES) {
    return Promise.reject(serviceError('QMODSIM_INPUT_LIMIT'));
  }

  return new Promise((resolve, reject) => {
    let child;
    try {
      child = (options.spawn || defaultSpawn)(
        python,
        ['-m', 'qmodsim.api_runner'],
        { cwd: pythonPath, env: childEnv, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
      );
    } catch {
      reject(serviceError('QMODSIM_RUNTIME_UNAVAILABLE'));
      return;
    }

    let settled = false;
    let stdout = '';
    let stdoutBytes = 0;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(result);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(serviceError('QMODSIM_TIMEOUT'));
    }, options.timeoutMs || 45000);

    child.stdout.on('data', chunk => {
      stdoutBytes += chunk.length;
      if (stdoutBytes > MAX_OUTPUT_BYTES) {
        child.kill();
        finish(serviceError('QMODSIM_OUTPUT_LIMIT'));
        return;
      }
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', () => {});
    child.stdin.on('error', () => finish(serviceError('QMODSIM_RUNTIME_UNAVAILABLE')));
    child.on('error', () => finish(serviceError('QMODSIM_RUNTIME_UNAVAILABLE')));
    child.on('close', code => {
      if (settled) return;
      if (code !== 0) {
        finish(serviceError('QMODSIM_EXECUTION_FAILED'));
        return;
      }
      try {
        const result = JSON.parse(stdout);
        if (!result || EXPECTED_MODELS.some(model => !result[model])) {
          throw new Error('incomplete model result');
        }
        finish(null, result);
      } catch {
        finish(serviceError('QMODSIM_INVALID_OUTPUT'));
      }
    });
    child.stdin.end(payload);
  });
}

function createQmodsimAnalyticsService(pool, options = {}) {
  const runModels = options.runModels || (inputs => executeModels(inputs, options));
  const cacheMs = options.cacheMs ?? 60_000;
  let cached = null;
  let cachedAt = 0;
  let inFlight = null;

  async function loadAnalysis() {
    const { rows } = await pool.query(
      `SELECT scenario_id, scenario_version, source_kind, model_inputs, created_at
       FROM qmodsim_test_scenarios
       WHERE scenario_id = $1 AND source_kind = 'synthetic_test_fixture'
       LIMIT 1`,
      [SCENARIO_ID],
    );
    const fixture = rows[0];
    if (!fixture) throw serviceError('QMODSIM_FIXTURE_NOT_FOUND');
    const configuration = typeof fixture.model_inputs === 'string'
      ? JSON.parse(fixture.model_inputs)
      : fixture.model_inputs;
    const { inputs, provenance } = await loadObservations(pool, configuration);
    validateInputs(inputs);
    const results = await runModels(inputs);
    return {
      scenario: {
        id: fixture.scenario_id,
        version: fixture.scenario_version,
        source: 'database_observations',
        created_at: fixture.created_at,
      },
      provenance,
      model_inputs: inputs,
      results,
    };
  }

  return {
    getAnalysis() {
      if (cached && Date.now() - cachedAt < cacheMs) return Promise.resolve(cached);
      if (inFlight) return inFlight;
      inFlight = loadAnalysis().then(result => {
        cached = result;
        cachedAt = Date.now();
        return result;
      }).finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
  };
}

module.exports = { createQmodsimAnalyticsService, executeModels, validateInputs };
