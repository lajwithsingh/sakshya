<#
.SYNOPSIS
  Starts the whole MLC Voice app locally: Docker Desktop, the local
  PostgreSQL database, the API (port 3000) and the web app (port 5173), then opens the browser.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\start-local.ps1
  powershell -ExecutionPolicy Bypass -File scripts\start-local.ps1 -Stop
  powershell -ExecutionPolicy Bypass -File scripts\start-local.ps1 -NoBrowser

.NOTES
  The API and web app run in two new PowerShell windows titled "MLC Voice API" and
  "MLC Voice Web". Close them, or run this script with -Stop, to shut everything down.
  Antara's live voice calls still need the Google Cloud setup described in the README.
#>
param(
  [switch]$Stop,
  [switch]$NoBrowser,
  [int]$ApiPort = 3000,
  [int]$WebPort = 5173
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Write-Step([string]$text) { Write-Host "==> $text" -ForegroundColor Cyan }

# Stops only Node processes listening on our two ports, so nothing else is touched.
function Stop-AppPorts {
  foreach ($port in @($ApiPort, $WebPort)) {
    $owners = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
      Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($id in $owners) {
      $process = Get-Process -Id $id -ErrorAction SilentlyContinue
      if ($process -and $process.ProcessName -eq 'node') {
        Write-Host "    stopping node (pid $id) on port $port"
        Stop-Process -Id $id -Force
      } elseif ($process) {
        throw "Port $port is used by '$($process.ProcessName)' (pid $id). Close it, or pass -ApiPort/-WebPort."
      }
    }
  }
}

function Wait-ForUrl([string]$url, [int]$seconds) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    try { Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 3 | Out-Null; return $true } catch { Start-Sleep -Milliseconds 800 }
  }
  return $false
}

if ($Stop) {
  Write-Step 'Stopping the API and web app'
  Stop-AppPorts
  Write-Host 'Stopped. The demo database container keeps running inside Docker Desktop.' -ForegroundColor Green
  exit 0
}

# 1. Tools
Write-Step 'Checking Node.js and npm'
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js 22.18 or newer is required: https://nodejs.org' }
$nodeVersion = [version]((node --version).TrimStart('v'))
if ($nodeVersion -lt [version]'22.18.0') { throw "Node.js $nodeVersion is too old; install 22.18 or newer." }
Write-Host "    node $nodeVersion"
if (-not (Test-Path (Join-Path $root 'node_modules'))) {
  Write-Step 'Installing dependencies (npm ci)'
  npm ci
  if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' }
}

# 2. Docker Desktop
# In Windows PowerShell 5.1 a native command's error output becomes a terminating error under
# ErrorActionPreference 'Stop', so the check runs with 'Continue' and reads the exit code instead.
function Test-DockerEngine {
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { docker info --format '{{.ServerVersion}}' *> $null; return $LASTEXITCODE -eq 0 }
  catch { return $false }
  finally { $ErrorActionPreference = $previous }
}
Write-Step 'Checking Docker Desktop'
if (-not (Test-DockerEngine)) {
  $candidates = @(
    (Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\Docker Desktop.exe'),
    (Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe')
  )
  $dockerApp = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
  if (-not $dockerApp) { throw 'Docker Desktop is not running and was not found. Install or start it, then run this again.' }
  Write-Host '    starting Docker Desktop…'
  Start-Process -FilePath $dockerApp
  $deadline = (Get-Date).AddMinutes(5)
  do {
    Start-Sleep -Seconds 3
    $ready = Test-DockerEngine
  } until ($ready -or (Get-Date) -gt $deadline)
  if (-not $ready) { throw 'Docker Desktop did not start within 5 minutes.' }
}
Write-Host '    Docker engine is ready'

# 3. Local database (creates or restarts the container and applies the schema)
Write-Step 'Starting the local database'
npm run db:local
if ($LASTEXITCODE -ne 0) { throw 'npm run db:local failed.' }

# 4. Free the ports from any earlier run
Write-Step "Freeing ports $ApiPort and $WebPort"
Stop-AppPorts

# 5. API
Write-Step "Starting the API on port $ApiPort"
$api = "`$host.UI.RawUI.WindowTitle = 'MLC Voice API'; Set-Location '$root'; `$env:PORT = '$ApiPort'; node server/index.ts"
Start-Process powershell -ArgumentList '-NoExit', '-NoProfile', '-Command', $api | Out-Null
if (-not (Wait-ForUrl "http://127.0.0.1:$ApiPort/api/workspace" 60)) { throw "The API did not answer on port $ApiPort. Check the 'MLC Voice API' window." }
Write-Host '    API is ready'

# 6. Web app (PORT tells the Vite proxy where the API is)
Write-Step "Starting the web app on port $WebPort"
$web = "`$host.UI.RawUI.WindowTitle = 'MLC Voice Web'; Set-Location '$root'; `$env:PORT = '$ApiPort'; npx vite --config app/vite.config.ts --port $WebPort --strictPort"
Start-Process powershell -ArgumentList '-NoExit', '-NoProfile', '-Command', $web | Out-Null
$appUrl = "http://localhost:$WebPort/"
if (-not (Wait-ForUrl $appUrl 60)) { throw "The web app did not answer on port $WebPort. Check the 'MLC Voice Web' window." }
Write-Host '    Web app is ready'

if (-not $NoBrowser) { Start-Process $appUrl }

Write-Host ''
Write-Host "MLC Voice is running at $appUrl." -ForegroundColor Green
Write-Host 'Switch between Medical officer, Admin and ASHA profiles from the avatar menu at the top right.'
Write-Host 'To stop: close the two windows, or run  scripts\start-local.ps1 -Stop'
