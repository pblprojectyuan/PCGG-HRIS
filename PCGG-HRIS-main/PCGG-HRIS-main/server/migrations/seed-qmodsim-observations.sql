-- Explicit, repeatable demo seed. It does not insert HR, payroll, or real biometric records.
INSERT INTO qmodsim_scan_observations (observation_id, duration_seconds, false_rejection)
SELECT i, 4.0 + (i % 13) * 0.6, i % 33 = 0
FROM generate_series(1, 200) AS i
ON CONFLICT DO NOTHING;

INSERT INTO qmodsim_biometric_samples (identity_id, sample_no, embedding)
SELECT identity_id, sample_no,
       array_agg(round((sin(identity_id * 1.7 + dimension * 0.43)
                    + 0.25 * sin(identity_id * dimension * 0.17 + sample_no * 1.3 + dimension))::numeric, 5)::double precision
                 ORDER BY dimension)
FROM generate_series(1, 10) AS identity_id
CROSS JOIN generate_series(1, 4) AS sample_no
CROSS JOIN generate_series(1, 16) AS dimension
GROUP BY identity_id, sample_no
ON CONFLICT DO NOTHING;

INSERT INTO qmodsim_reliability_observations (stage_id, stage_name, uptime_hours, repair_hours)
VALUES (1, 'Test terminal', 17520, 8),
       (2, 'Test network', 43800, 4),
       (3, 'Test API', 2000, 0.5),
       (4, 'Test cloud service', 8760, 1),
       (5, 'Test database', 26280, 2)
ON CONFLICT DO NOTHING;

INSERT INTO qmodsim_arrival_observations (observation_day, bin_start_minute, arrivals)
SELECT d, minute,
       GREATEST(0, round(5 * (0.5 + 20 * exp(-power((minute + 2.5 - 480) / 8.0, 2) / 2))
                    + ((d + minute) % 5 - 2))::integer)
FROM generate_series(1, 30) AS d
CROSS JOIN generate_series(420, 475, 5) AS minute
ON CONFLICT DO NOTHING;

INSERT INTO qmodsim_attendance_transition_observations (from_state, to_state, observations)
SELECT from_state - 1, to_state - 1, round((value #>> '{}')::numeric * 100)::integer
FROM qmodsim_test_scenarios s
CROSS JOIN LATERAL jsonb_array_elements(s.model_inputs->'attendance'->'transition_matrix')
  WITH ORDINALITY AS rows(row_value, from_state)
CROSS JOIN LATERAL jsonb_array_elements(rows.row_value)
  WITH ORDINALITY AS cells(value, to_state)
WHERE s.scenario_id = 'pcgg-demo-v2'
ON CONFLICT DO NOTHING;
