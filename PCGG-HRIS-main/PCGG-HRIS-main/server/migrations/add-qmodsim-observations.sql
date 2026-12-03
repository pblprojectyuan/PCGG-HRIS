CREATE TABLE IF NOT EXISTS qmodsim_scan_observations (
  observation_id integer PRIMARY KEY,
  duration_seconds double precision NOT NULL CHECK (duration_seconds > 0),
  false_rejection boolean NOT NULL
);

CREATE TABLE IF NOT EXISTS qmodsim_biometric_samples (
  identity_id integer NOT NULL,
  sample_no integer NOT NULL,
  embedding double precision[] NOT NULL CHECK (cardinality(embedding) BETWEEN 8 AND 256),
  PRIMARY KEY (identity_id, sample_no)
);

CREATE TABLE IF NOT EXISTS qmodsim_reliability_observations (
  stage_id integer PRIMARY KEY,
  stage_name text NOT NULL,
  uptime_hours double precision NOT NULL CHECK (uptime_hours > 0),
  repair_hours double precision NOT NULL CHECK (repair_hours > 0)
);

CREATE TABLE IF NOT EXISTS qmodsim_arrival_observations (
  observation_day integer NOT NULL,
  bin_start_minute integer NOT NULL CHECK (bin_start_minute BETWEEN 420 AND 475 AND bin_start_minute % 5 = 0),
  arrivals integer NOT NULL CHECK (arrivals >= 0),
  PRIMARY KEY (observation_day, bin_start_minute)
);

CREATE TABLE IF NOT EXISTS qmodsim_attendance_transition_observations (
  from_state integer NOT NULL CHECK (from_state BETWEEN 0 AND 5),
  to_state integer NOT NULL CHECK (to_state BETWEEN 0 AND 5),
  observations integer NOT NULL CHECK (observations >= 0),
  PRIMARY KEY (from_state, to_state)
);
