[CmdletBinding()]
param(
  [ValidateRange(0, 65535)]
  [int]$Port = 0,
  [string]$PostgresImage = 'postgres:17'
)

$ErrorActionPreference = 'Stop'
$containerName = "atlas-e2e-$([guid]::NewGuid().ToString('N'))"
$testPassword = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
$containerCreated = $false
$backendRoot = Split-Path -Parent $PSScriptRoot
$oldEnvironment = @{
  DATABASE_URL = $env:DATABASE_URL
  E2E_DATABASE_URL = $env:E2E_DATABASE_URL
  JWT_SECRET = $env:JWT_SECRET
  ATLAS_E2E_DISPOSABLE = $env:ATLAS_E2E_DISPOSABLE
}

function Invoke-Docker([string[]]$Arguments) {
  $output = & docker @Arguments 2>&1
  $exitCode = $LASTEXITCODE
  if ($exitCode -ne 0) {
    $detail = ($output | ForEach-Object { "$($_)".Trim() } | Where-Object { $_ }) -join ' '
    throw "Docker command failed: $detail"
  }
  return $output
}

function Test-PortAvailable([int]$Candidate) {
  $listener = $null
  try {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Candidate)
    $listener.Start()
    return $true
  } catch {
    return $false
  } finally {
    if ($listener) { $listener.Stop() }
  }
}

try {
  Invoke-Docker @('info', '--format', '{{.ServerVersion}}') | Out-Null
  if ($Port -eq 0) {
    $random = [System.Random]::new()
    for ($attempt = 0; $attempt -lt 100; $attempt++) {
      $candidate = $random.Next(20000, 60000)
      if (Test-PortAvailable $candidate) {
        $Port = $candidate
        break
      }
    }
  }
  if ($Port -lt 1024 -or -not (Test-PortAvailable $Port)) {
    throw 'Could not reserve a local port for the isolated E2E database.'
  }

  $databaseUrl = "postgresql://e2e:$testPassword@127.0.0.1:$Port/atlas_e2e?schema=public"
  $env:DATABASE_URL = $databaseUrl
  $env:E2E_DATABASE_URL = $databaseUrl
  $env:JWT_SECRET = 'atlas-isolated-e2e-only-secret-value-2026'
  $env:ATLAS_E2E_DISPOSABLE = 'true'

  Invoke-Docker @(
    'run', '-d', '--name', $containerName,
    '-e', 'POSTGRES_USER=e2e',
    '-e', "POSTGRES_PASSWORD=$testPassword",
    '-e', 'POSTGRES_DB=atlas_e2e',
    '-p', "127.0.0.1:${Port}:5432",
    $PostgresImage
  ) | Out-Null
  $containerCreated = $true

  $ready = $false
  $deadline = [DateTime]::UtcNow.AddMinutes(2)
  do {
    & docker exec $containerName pg_isready -U e2e -d atlas_e2e *> $null
    if ($LASTEXITCODE -eq 0) {
      $ready = $true
      break
    }
    Start-Sleep -Seconds 2
  } while ([DateTime]::UtcNow -lt $deadline)
  if (-not $ready) { throw 'The isolated E2E PostgreSQL did not become ready.' }

  Push-Location $backendRoot
  try {
    Write-Output 'Applying Atlas migrations to the disposable atlas_e2e database...'
    & npx.cmd prisma migrate deploy
    if ($LASTEXITCODE -ne 0) { throw 'Prisma migrations failed on the isolated E2E database.' }

    Write-Output 'Running the backend E2E suite against the disposable database...'
    & npm.cmd run test:e2e -- --runInBand
    if ($LASTEXITCODE -ne 0) { throw 'The backend E2E suite failed.' }
  } finally {
    Pop-Location
  }

  Write-Output 'Isolated Atlas E2E suite passed; the disposable database contains no user data.'
} finally {
  if ($containerCreated) {
    & docker rm -f $containerName *> $null
  }
  foreach ($name in $oldEnvironment.Keys) {
    [Environment]::SetEnvironmentVariable($name, $oldEnvironment[$name], 'Process')
  }
}
