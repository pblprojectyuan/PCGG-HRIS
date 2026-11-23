$ErrorActionPreference = 'Stop'

$pythonVersion = '3.12.10'
$installRoot = Join-Path $env:LOCALAPPDATA 'PCGG-HRIS\qmodsim-python312'
$python = Join-Path $installRoot 'python.exe'
$zip = Join-Path $installRoot "python-$pythonVersion-embed-amd64.zip"
$bootstrap = Join-Path $installRoot 'get-pip.py'
$requirements = Join-Path $PSScriptRoot '..\..\qmodsim\requirements.txt'

New-Item -ItemType Directory -Force -Path $installRoot | Out-Null
if (-not (Test-Path -LiteralPath $python)) {
  Invoke-WebRequest `
    -Uri "https://www.python.org/ftp/python/$pythonVersion/python-$pythonVersion-embed-amd64.zip" `
    -OutFile $zip
  Expand-Archive -LiteralPath $zip -DestinationPath $installRoot -Force

  $pythonPathFile = Join-Path $installRoot 'python312._pth'
  $pythonPathContents = Get-Content -LiteralPath $pythonPathFile -Raw
  $pythonPathContents = $pythonPathContents -replace '(?m)^#import site\s*$', 'import site'
  [System.IO.File]::WriteAllText($pythonPathFile, $pythonPathContents, [System.Text.Encoding]::ASCII)
}

if (-not (Test-Path -LiteralPath (Join-Path $installRoot 'Lib\site-packages\pip'))) {
  Invoke-WebRequest -Uri 'https://bootstrap.pypa.io/get-pip.py' -OutFile $bootstrap
  & $python $bootstrap --no-warn-script-location
  if ($LASTEXITCODE -ne 0) { throw 'Could not install pip for the local QMODSIM runtime.' }
}

& $python -m pip install --no-warn-script-location -r (Resolve-Path $requirements).Path
if ($LASTEXITCODE -ne 0) { throw 'Could not install the pinned QMODSIM dependencies.' }

[Environment]::SetEnvironmentVariable('QMODSIM_PYTHON', $python, 'User')
$env:QMODSIM_PYTHON = $python
Write-Host "QMODSIM runtime is ready. Restart the HRIS backend to load QMODSIM_PYTHON=$python"
