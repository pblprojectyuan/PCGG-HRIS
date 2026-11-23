CREATE TABLE IF NOT EXISTS qmodsim_test_scenarios (
  scenario_id text PRIMARY KEY,
  scenario_version integer NOT NULL CHECK (scenario_version > 0),
  source_kind text NOT NULL CHECK (source_kind = 'synthetic_test_fixture'),
  model_inputs jsonb NOT NULL CHECK (jsonb_typeof(model_inputs) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO qmodsim_test_scenarios (
  scenario_id, scenario_version, source_kind, model_inputs
)
VALUES (
  'pcgg-demo-v2',
  2,
  'synthetic_test_fixture',
  $fixture$
  {
    "seed": 20261124,
    "arrivals": {
      "lam_base": 0.5,
      "amplitude": 20.0,
      "t_cutoff": 480.0,
      "sigma": 8.0,
      "t_start": 450.0,
      "t_end": 480.0
    },
    "service_time": {
      "family": "lognormal",
      "mean_s": 8.0,
      "cv": 0.6,
      "sample_size": 20000
    },
    "queue": {
      "terminals": 4,
      "capacity": 12,
      "synthetic_frr": 0.03
    },
    "attendance": {
      "transition_matrix": [
        [0.80, 0.08, 0.05, 0.02, 0.04, 0.01],
        [0.55, 0.20, 0.15, 0.03, 0.05, 0.02],
        [0.40, 0.15, 0.30, 0.05, 0.07, 0.03],
        [0.55, 0.10, 0.15, 0.08, 0.10, 0.02],
        [0.30, 0.05, 0.03, 0.02, 0.58, 0.02],
        [0.20, 0.05, 0.10, 0.05, 0.10, 0.50]
      ],
      "modeled_employee_count": 60,
      "forecast_workdays": 240,
      "average_daily_pay_php": 1500.0,
      "deduction_policy": {
        "work_minutes_per_day": 480.0,
        "grace_waived": true,
        "mean_grace_minutes": 8.0,
        "mean_tardy_minutes": 30.0,
        "mean_undertime_minutes": 60.0,
        "awol_coefficient": 1.0
      }
    },
    "inspection_game": {
      "gains": [0.0, 2500.0, 4500.0],
      "penalties": [0.0, 8000.0, 20000.0],
      "detection": [
        [0.0, 0.0, 0.0],
        [0.10, 0.92, 0.30],
        [0.05, 0.05, 0.45]
      ],
      "control_costs": [0.0, 150.0, 1500.0]
    },
    "biometrics": {
      "dim": 128,
      "n_identities": 30,
      "samples_per_identity": 4,
      "population_corr": 0.2,
      "noise_norm": 0.8,
      "noise_cv": 0.3,
      "impostor_pairs": 5000,
      "bits_per_dimension": 4,
      "roc_min_threshold": 0.3,
      "roc_max_threshold": 1.6
    },
    "reliability": {
      "buffer_hours": 72.0,
      "stages": [
        {"name": "Synthetic terminal", "mtbf_h": 17520.0, "mttr_h": 8.0},
        {"name": "Synthetic network", "mtbf_h": 43800.0, "mttr_h": 4.0},
        {"name": "Synthetic API", "mtbf_h": 2000.0, "mttr_h": 0.5},
        {"name": "Synthetic cloud service", "mtbf_h": 8760.0, "mttr_h": 1.0},
        {"name": "Synthetic database", "mtbf_h": 26280.0, "mttr_h": 2.0}
      ]
    }
  }
  $fixture$::jsonb
)
ON CONFLICT (scenario_id) DO NOTHING;
