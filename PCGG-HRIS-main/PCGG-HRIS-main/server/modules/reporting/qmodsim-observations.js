function insufficient() {
  const error = new Error('QMODSIM_INSUFFICIENT_OBSERVATIONS');
  error.code = 'QMODSIM_INSUFFICIENT_OBSERVATIONS';
  return error;
}

// Fit a non-negative baseline and peak amplitude to five-minute mean counts.
function fitArrivals(bins, days, params) {
  if (bins.length !== 12 || bins.some((row, i) =>
    Number(row.bin_start_minute) !== 420 + i * 5 ||
    Number(row.days) !== days || !Number.isInteger(Number(row.arrivals)) || Number(row.arrivals) < 0)) throw insufficient();
  const points = bins.map(row => {
    const midpoint = Number(row.bin_start_minute) + 2.5;
    return {
      x: Math.exp(-((midpoint - params.t_cutoff) ** 2) / (2 * params.sigma ** 2)),
      y: Number(row.arrivals) / days / 5,
    };
  });
  const n = points.length;
  const sx = points.reduce((s, p) => s + p.x, 0);
  const sy = points.reduce((s, p) => s + p.y, 0);
  const sxx = points.reduce((s, p) => s + p.x * p.x, 0);
  const sxy = points.reduce((s, p) => s + p.x * p.y, 0);
  const determinant = n * sxx - sx * sx;
  if (days < 5 || determinant <= 0 || !Number.isFinite(sy) || sy <= 0 || sy > 12000) throw insufficient();
  const candidates = [
    { base: sy / n, amplitude: 0 },
    { base: 0, amplitude: sxy / sxx },
  ];
  const base = (sy * sxx - sx * sxy) / determinant;
  const amplitude = (n * sxy - sx * sy) / determinant;
  if (base >= 0 && amplitude >= 0) candidates.push({ base, amplitude });
  candidates.sort((a, b) => points.reduce((s, p) => s + (p.y - a.base - a.amplitude * p.x) ** 2, 0)
    - points.reduce((s, p) => s + (p.y - b.base - b.amplitude * p.x) ** 2, 0));
  return { ...params, lam_base: candidates[0].base, amplitude: candidates[0].amplitude };
}

async function loadObservations(pool, original) {
  const queries = [
    `/* qmodsim-arrivals */
     WITH daily AS (
       SELECT DISTINCT ON (emp_id, date) emp_id, date, time_in, status, source
       FROM attendance
       WHERE archived_at IS NULL AND emp_id IS NOT NULL
         AND date BETWEEN (now() AT TIME ZONE 'Asia/Manila')::date - 89
                      AND (now() AT TIME ZONE 'Asia/Manila')::date
       ORDER BY emp_id, date, id DESC
     ), onsite AS (
       SELECT date, substring(time_in, 1, 2)::integer * 60 + substring(time_in, 4, 2)::integer AS minute
       FROM daily WHERE lower(status) IN ('present', 'late')
         AND COALESCE(source, '') NOT ILIKE '%WFH%'
         AND time_in ~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
     ), days AS (SELECT count(DISTINCT date)::integer AS n FROM onsite)
     SELECT b.minute AS bin_start_minute, count(o.minute)::integer AS arrivals, days.n AS days
     FROM generate_series(420, 475, 5) b(minute) CROSS JOIN days
     LEFT JOIN onsite o ON o.minute >= b.minute AND o.minute < b.minute + 5
     GROUP BY b.minute, days.n ORDER BY b.minute`,
    `/* qmodsim-transitions */
     WITH daily AS (
       SELECT DISTINCT ON (emp_id, date) emp_id, date, lower(status) AS status
       FROM attendance
       WHERE archived_at IS NULL AND emp_id IS NOT NULL
         AND date BETWEEN (now() AT TIME ZONE 'Asia/Manila')::date - 89
                      AND (now() AT TIME ZONE 'Asia/Manila')::date
       ORDER BY emp_id, date, id DESC
     ), classified AS (
       SELECT emp_id, date, CASE status WHEN 'present' THEN 0 WHEN 'grace period' THEN 1
         WHEN 'late' THEN 2 WHEN 'tardy' THEN 2 WHEN 'under-time' THEN 3
         WHEN 'leave' THEN 4 WHEN 'on leave' THEN 4 WHEN 'awol' THEN 5 END AS state
       FROM daily
     ), sequenced AS (
       SELECT *, lag(date) OVER (PARTITION BY emp_id ORDER BY date) AS previous_date,
         lag(state) OVER (PARTITION BY emp_id ORDER BY date) AS previous_state
       FROM classified
     )
     SELECT previous_state AS from_state, state AS to_state, count(*)::integer AS observations
     FROM sequenced WHERE state IS NOT NULL AND previous_state IS NOT NULL
       AND (date - previous_date = 1 OR (date - previous_date = 3
            AND extract(isodow FROM previous_date) = 5 AND extract(isodow FROM date) = 1))
     GROUP BY previous_state, state`,
    `/* qmodsim-scans */
     SELECT count(*)::integer AS n, avg(duration_seconds)::float8 AS mean_s,
       stddev_pop(duration_seconds)::float8 AS sd_s,
       avg(false_rejection::integer)::float8 AS frr FROM qmodsim_scan_observations`,
    `/* qmodsim-reliability */
     SELECT stage_name, uptime_hours, repair_hours FROM qmodsim_reliability_observations ORDER BY stage_id LIMIT 11`,
    `/* qmodsim-arrival-fallback */
     SELECT bin_start_minute, sum(arrivals)::integer AS arrivals,
       count(DISTINCT observation_day)::integer AS days
     FROM qmodsim_arrival_observations GROUP BY bin_start_minute ORDER BY bin_start_minute`,
    `/* qmodsim-transition-fallback */
     SELECT from_state, to_state, observations FROM qmodsim_attendance_transition_observations`,
    `/* qmodsim-cohort */
     SELECT count(*)::integer AS active FROM employees WHERE status = 'Active'`,
  ];
  const [arrivals, transitions, scans, reliability, fallbackArrivals, fallbackTransitions, cohort] =
    await Promise.all(queries.map(query => pool.query(query).then(result => result.rows)));
  const inputs = JSON.parse(JSON.stringify(original));
  const realArrivalCount = arrivals.reduce((sum, row) => sum + Number(row.arrivals), 0);
  const useAttendanceArrivals = arrivals.length === 12 && Number(arrivals[0].days) >= 5 && realArrivalCount >= 20;
  const arrivalRows = useAttendanceArrivals ? arrivals : fallbackArrivals;
  inputs.arrivals = fitArrivals(arrivalRows, Number(arrivalRows[0]?.days || 0), inputs.arrivals);

  const transitionCount = rows => rows.reduce((sum, row) => sum + Number(row.observations), 0);
  const useAttendanceTransitions = transitionCount(transitions) >= 20;
  const transitionRows = useAttendanceTransitions ? transitions : fallbackTransitions;
  if (transitionCount(transitionRows) < 20) throw insufficient();
  const counts = Array.from({ length: 6 }, () => Array(6).fill(1));
  for (const row of transitionRows) {
    const from = Number(row.from_state);
    const to = Number(row.to_state);
    const count = Number(row.observations);
    if (!counts[from] || !Number.isInteger(to) || to < 0 || to > 5 || !Number.isInteger(count) || count < 0) throw insufficient();
    counts[from][to] += count;
  }
  inputs.attendance.transition_matrix = counts.map(row => {
    const sum = row.reduce((a, b) => a + b, 0);
    return row.map(value => value / sum);
  });
  if (Number(cohort[0]?.active) > 0) inputs.attendance.modeled_employee_count = Number(cohort[0].active);

  const scan = scans[0];
  if (!scan || scan.n < 20 || !Number.isFinite(scan.mean_s) || !(scan.mean_s > 0) ||
      scan.mean_s > 3600 || !Number.isFinite(scan.sd_s) || !(scan.sd_s > 0) ||
      scan.sd_s / scan.mean_s > 10 || !Number.isFinite(scan.frr) || scan.frr < 0 || scan.frr > 1) throw insufficient();
  inputs.service_time.mean_s = scan.mean_s;
  inputs.service_time.cv = scan.sd_s / scan.mean_s;
  inputs.queue.synthetic_frr = scan.frr;

  delete inputs.biometrics;
  if (reliability.length < 2 || reliability.length > 10) throw insufficient();
  inputs.reliability.stages = reliability.map(row => ({
    name: row.stage_name, mtbf_h: Number(row.uptime_hours), mttr_h: Number(row.repair_hours),
  }));
  if (inputs.reliability.stages.some(stage => !stage.name || !(stage.mtbf_h > 0) || !(stage.mttr_h > 0))) throw insufficient();
  return {
    inputs,
    provenance: {
      window: 'Last 90 Manila calendar days, including today',
      arrivals: useAttendanceArrivals ? 'Attendance clock-in proxy (excludes WFH)' : 'Seeded arrival observations',
      arrival_days: Number(arrivalRows[0].days),
      transitions: useAttendanceTransitions ? 'Attendance records' : 'Seeded transition observations',
      transition_count: transitionCount(transitionRows),
      transition_note: 'Consecutive recorded days only; unknown/Absent is not AWOL. Add-one smoothing includes unobserved states.',
      cohort: Number(cohort[0]?.active) > 0 ? 'Active employee count' : 'Scenario assumption',
      daily_pay: 'Scenario assumption (not payroll)',
      scans: `${scan.n} seeded scan observations`,
      m4: 'Illustrative FAIR risk and control assumptions; not measured security incidents',
      m6: 'Synthetic embeddings and token samples only; no biometric feature samples are loaded',
      reliability: 'Seeded stage uptime and repair observations',
      policy_and_game: 'Scenario assumptions',
    },
  };
}

module.exports = { fitArrivals, loadObservations };
