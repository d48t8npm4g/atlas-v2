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
