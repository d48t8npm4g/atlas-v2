param(
  [switch]$BuildBackend
)

$ErrorActionPreference = "Stop"

$projectRoot = $PSScriptRoot
$backendEnv = Join-Path $projectRoot "backend\.env"
$composeFile = Join-Path $projectRoot "backend\docker-compose.yml"
$frontendRoot = Join-Path $projectRoot "frontend"

if (-not (Test-Path -LiteralPath $backendEnv -PathType Leaf)) {
  throw "Atlas backend configuration is missing: $backendEnv"
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  throw "Docker Desktop is required. Start Docker Desktop, then run this command again."
}

$dockerReady = $false
$dockerInfo = $null
$dockerInfoLines = @()
for ($attempt = 0; $attempt -lt 15; $attempt++) {
  $dockerInfo = & docker info --format '{{.ServerVersion}}' 2>&1
  $dockerInfoLines = @(
    $dockerInfo |
      ForEach-Object { "$_".Trim() } |
      Where-Object { $_ }
  )
  if ($LASTEXITCODE -eq 0 -and $dockerInfo) {
    $dockerReady = $true
    break
  }
  if ($dockerInfoLines -match '(?i)permission denied|access is denied') {
    break
  }
  if ($attempt -lt 14) {
    Start-Sleep -Seconds 2
  }
}

if (-not $dockerReady) {
  $detail = if ($dockerInfoLines.Count -gt 0) {
    $dockerInfoLines[0]
  } else {
    "Docker Engine did not respond."
  }
  throw "Docker Desktop's Linux Engine is not ready or is inaccessible. Wait until Docker Desktop shows that the Engine is running, then run .\start-atlas.ps1 again. You do not need to start Atlas containers one by one.`n$detail"
}

$composeArgs = @(
  "compose",
  "--env-file", $backendEnv,
  "--profile", "deployment",
  "-f", $composeFile,
  "up", "-d"
)

if ($BuildBackend) {
  $composeArgs += "--build"
}

$composeArgs += "api"

Write-Host "Starting Atlas API and PostgreSQL..."
& docker @composeArgs
if ($LASTEXITCODE -ne 0) {
  throw "Docker Compose could not start Atlas. Check Docker Desktop and backend/.env."
}

$backendReady = $false
for ($attempt = 0; $attempt -lt 60; $attempt++) {
  try {
    $health = Invoke-RestMethod -Uri "http://localhost:3001/health" -TimeoutSec 3
    if ($health.status -eq "ok" -and $health.database -eq "connected") {
      $backendReady = $true
      break
    }
  } catch {
    Start-Sleep -Seconds 2
  }
}

if (-not $backendReady) {
  throw "Atlas API did not become healthy. Check the atlas-backend and atlas-postgres containers in Docker Desktop."
}

function Test-AtlasFrontend {
  try {
    $response = Invoke-WebRequest -Uri "http://localhost:3000/" -UseBasicParsing -TimeoutSec 3
    return $response.StatusCode -eq 200 -and $response.Content.Contains("ATLAS")
  } catch {
    return $false
  }
}

if (-not (Test-AtlasFrontend)) {
  if (-not (Test-Path -LiteralPath (Join-Path $frontendRoot "package.json") -PathType Leaf)) {
    throw "Atlas frontend files are missing: $frontendRoot"
  }

  $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
  if (-not $nodeCommand) {
    throw "Node.js 20.19.0 or newer is required to start the frontend. Install Node.js and reopen PowerShell."
  }

  $nodeVersionOutput = & $nodeCommand.Source --version 2>&1
  if (
    $LASTEXITCODE -ne 0 -or
    "$nodeVersionOutput" -notmatch '^v?(?<version>\d+\.\d+\.\d+)'
  ) {
    throw "Could not read the Node.js version. Reinstall Node.js 20.19.0 or newer, then reopen PowerShell."
  }
  $nodeVersion = [version]$Matches.version
  if ($nodeVersion -lt [version]"20.19.0") {
    throw "Node.js 20.19.0 or newer is required to start the frontend. Current version: $nodeVersion"
  }

  if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    throw "npm.cmd was not found on PATH. Repair the Node.js installation, then reopen PowerShell."
  }

  $frontendListenerPids = @()
  try {
    $frontendListenerPids = @(
      Get-NetTCPConnection -State Listen -LocalPort 3000 -ErrorAction Stop |
        Select-Object -ExpandProperty OwningProcess -Unique
    )
  } catch {
    $frontendListenerPids = @()
  }

  $frontendListenerDetails = @(
    $frontendListenerPids |
      Where-Object { $_ -gt 0 -and $_ -ne $PID } |
      ForEach-Object {
        $listenerProcessId = $_
        $listenerProcess = Get-Process -Id $listenerProcessId -ErrorAction SilentlyContinue
        if ($listenerProcess) {
          "$($listenerProcess.ProcessName) (PID $listenerProcessId)"
        } else {
          "PID $listenerProcessId"
        }
      }
  )
  if ($frontendListenerDetails.Count -gt 0) {
    $owners = $frontendListenerDetails -join ", "
    throw "Port 3000 is already in use by $owners, and it is not serving Atlas. Stop that process manually, then run .\start-atlas.ps1 again. No process was stopped."
  }

  $frontendLog = Join-Path $env:TEMP "atlas-frontend.log"
  $frontendErrorLog = Join-Path $env:TEMP "atlas-frontend-error.log"
  Write-Host "Starting Atlas frontend..."
  Start-Process `
    -FilePath "npm.cmd" `
    -ArgumentList @("run", "dev", "--", "--port", "3000") `
    -WorkingDirectory $frontendRoot `
    -WindowStyle Hidden `
    -RedirectStandardOutput $frontendLog `
    -RedirectStandardError $frontendErrorLog | Out-Null
}

$frontendReady = $false
for ($attempt = 0; $attempt -lt 60; $attempt++) {
  if (Test-AtlasFrontend) {
    $frontendReady = $true
    break
  }
  Start-Sleep -Seconds 1
}

if (-not $frontendReady) {
  $frontendErrorLog = Join-Path $env:TEMP "atlas-frontend-error.log"
  $detail = if (Test-Path -LiteralPath $frontendErrorLog) {
    (Get-Content -LiteralPath $frontendErrorLog -Tail 20) -join [Environment]::NewLine
  } else {
    "No frontend error log was created."
  }
  throw "Atlas frontend did not become ready on port 3000.`n$detail"
}

Write-Host "Atlas is ready: http://localhost:3000"
Write-Host "API health: http://localhost:3001/health (database connected)"
if ($BuildBackend) {
  Write-Host "The backend image was rebuilt."
}
