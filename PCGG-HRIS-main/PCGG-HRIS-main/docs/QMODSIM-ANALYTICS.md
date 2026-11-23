# QMODSIM test analytics

The Workforce Analytics page has a separate QMODSIM simulation area directly
below the predictive retirement forecast. It is available to HR Administrators
and Super Administrators. Its read-only API combines aggregate attendance and
active employee counts with scenario assumptions and dedicated test observations.
It does not read payroll or biometric feature samples.

The startup migration `add-qmodsim-test-scenario.sql` creates the fixture table
and inserts a versioned test scenario without overwriting an existing version.
The API derives model inputs from this configuration and database observations,
then invokes the existing QMODSIM
Python package. Model output is cached in-process for one minute and concurrent
requests share one run. Input, output, matrix/sample sizes, and runtime are
bounded. The endpoint returns `503` if the Python runtime, fixture, or model
runner is unavailable; it never substitutes default results.

## Synthetic-data restrictions

Seed values and results are illustrations. Attendance aggregates are used as
proxies; attendance states are not forecasts for individual staff, strategy
weights are not fraud prevalence, and reliability values do not verify deployed
infrastructure. M1 and M2 use fabricated scan observations. Do not use outputs
for employment, disciplinary, payroll, biometric, security, or policy decisions.

M6 (biometric feature entropy and ROC) remains in scope but is deferred because
the biometric scanner was unavailable when recommendations were made to the
group. The dashboard shows no M6 result, and the endpoint no longer reads its
feature samples. Existing test data and standalone M6 model code are retained.

## Local development

From `PCGG-HRIS-main/PCGG-HRIS-main`, run:

```powershell
.\scripts\setup-qmodsim.ps1
```

The script installs a per-user embedded Python 3.12 runtime and the pinned
packages from `qmodsim/requirements.txt` under `%LOCALAPPDATA%`. It sets the
`QMODSIM_PYTHON` user environment variable; restart the backend after setup.
No project `.env` file or system-wide Python installation is modified.

## Container deployments

The root Docker build context includes the canonical `qmodsim/` package, pins
its Python dependencies, and runs Node and Python in the same image. Compose
and Render use the repository root as the build context. The deployment image
does not include database dumps, `.env` files, QMODSIM tests, or generated
simulation output.

The backend uses `QMODSIM_PYTHON` and `QMODSIM_ROOT` when set. A non-container
deployment must provide a compatible Python 3 runtime and install
`qmodsim/requirements.txt`; missing dependencies are reported as an unavailable
test-analytics service rather than hidden with success-shaped fallback data.
