[CmdletBinding()]
param(
  [string]$Destination = (Join-Path $env:LOCALAPPDATA 'Atlas\Backups'),
  [ValidateRange(1, 3650)]
  [int]$RetentionDays = 30
)

$ErrorActionPreference = 'Stop'
$projectRoot = $PSScriptRoot
$backendRoot = Join-Path $projectRoot 'backend'
$backendEnv = Join-Path $backendRoot '.env'
$composeFile = Join-Path $backendRoot 'docker-compose.yml'
$backupId = [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss')
$containerDump = "/tmp/atlas-$backupId.dump"
$stage = Join-Path $env:TEMP "atlas-backup-$([guid]::NewGuid().ToString('N'))"
$archivePath = Join-Path ([IO.Path]::GetFullPath($Destination)) "atlas-backup-$backupId.atlasbak"
$plainArchivePath = Join-Path $env:TEMP "atlas-backup-plain-$([guid]::NewGuid().ToString('N')).zip"
$logPath = Join-Path ([IO.Path]::GetFullPath($Destination)) "atlas-backup-$([DateTime]::UtcNow.ToString('yyyyMMdd')).log"
$apiWasRunning = $false
$apiStopped = $false
$transcriptStarted = $false
. (Join-Path $PSScriptRoot 'atlas-backup-crypto.ps1')

function Invoke-Docker([string[]]$Arguments) {
  $previousErrorAction = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $output = & docker @Arguments 2>&1
    $exitCode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previousErrorAction
  }
  if ($exitCode -ne 0) {
    $detail = ($output | ForEach-Object { "$($_)".Trim() } | Where-Object { $_ }) -join ' '
    throw "Docker command failed: $detail"
  }
  return $output
}

function Invoke-DockerSql([string]$Container, [string]$Sql) {
  $encodedSql = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Sql))
  $command = "printf '%s' '$encodedSql' | base64 -d | psql -U atlas -d atlas -v ON_ERROR_STOP=1 -At"
  return Invoke-Docker @('exec', $Container, 'sh', '-c', $command)
}

function Get-RelativeFileManifest([string]$Root) {
  $rootPath = [IO.Path]::GetFullPath($Root).TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
  return @(
    Get-ChildItem -LiteralPath $Root -File -Recurse | ForEach-Object {
      [pscustomobject]@{
        path = $_.FullName.Substring($rootPath.Length).Replace('\', '/')
        bytes = $_.Length
        sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
      }
    }
  )
}

function Start-AtlasApiIfNeeded {
  if (-not $script:apiStopped) { return }
  $compose = @('compose', '--env-file', $script:backendEnv, '--profile', 'deployment', '-f', $script:composeFile, 'start', 'api')
  Invoke-Docker $compose | Out-Null
  $deadline = [DateTime]::UtcNow.AddMinutes(2)
  do {
    try {
      $health = Invoke-RestMethod -Uri 'http://localhost:3001/health' -TimeoutSec 3
      if ($health.status -eq 'ok' -and $health.database -eq 'connected') {
        $script:apiStopped = $false
        return
      }
    } catch {
      Start-Sleep -Seconds 2
    }
  } while ([DateTime]::UtcNow -lt $deadline)
  throw 'The Atlas API did not become healthy after the backup snapshot.'
}

if (-not (Test-Path -LiteralPath $backendEnv -PathType Leaf)) {
  throw "Missing Atlas configuration: $backendEnv"
}
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  throw 'Docker Desktop is required to back up Atlas.'
}
if (-not (Test-Path -LiteralPath $Destination -PathType Container)) {
  New-Item -ItemType Directory -Path $Destination -Force | Out-Null
}
New-Item -ItemType Directory -Path $stage -Force | Out-Null
Start-Transcript -Path $logPath -Append -Force | Out-Null
$transcriptStarted = $true
Write-Output "Atlas backup started at $([DateTime]::UtcNow.ToString('o'))."

try {
  Invoke-Docker @('info', '--format', '{{.ServerVersion}}') | Out-Null
  $apiState = (Invoke-Docker @('inspect', 'atlas-backend', '--format', '{{.State.Running}}') | Out-String).Trim()
  $apiWasRunning = $apiState -eq 'true'

  if ($apiWasRunning) {
    $stopArgs = @('compose', '--env-file', $backendEnv, '--profile', 'deployment', '-f', $composeFile, 'stop', 'api')
    $apiStopped = $true
    Invoke-Docker $stopArgs | Out-Null
  }

  Invoke-Docker @('exec', 'atlas-postgres', 'pg_dump', '-U', 'atlas', '-d', 'atlas', '--format=custom', '--no-owner', '--no-acl', '-f', $containerDump) | Out-Null
  Invoke-Docker @('cp', "atlas-postgres:$containerDump", (Join-Path $stage 'database.dump')) | Out-Null
  Invoke-Docker @('cp', 'atlas-backend:/app/uploads/coa', (Join-Path $stage 'coa')) | Out-Null
  Invoke-Docker @('cp', 'atlas-backend:/app/uploads/purchase-invoices', (Join-Path $stage 'purchase-invoices')) | Out-Null

  $tableCountsSql = 'SELECT json_build_object(''Factory'', (SELECT count(*) FROM "Factory"), ''User'', (SELECT count(*) FROM "User"), ''RawMaterial'', (SELECT count(*) FROM "RawMaterial"), ''ProductionBatch'', (SELECT count(*) FROM "ProductionBatch"), ''PurchaseInvoice'', (SELECT count(*) FROM "PurchaseInvoice"), ''SalesInvoice'', (SELECT count(*) FROM "SalesInvoice"), ''AuditLog'', (SELECT count(*) FROM "AuditLog"))::text;'
  $tableCountsText = (Invoke-DockerSql 'atlas-postgres' $tableCountsSql | Out-String).Trim()
  $migrationSql = 'SELECT count(*) || ''|'' || COALESCE(max("migration_name"), '''') FROM "_prisma_migrations" WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL;'
  $migrationText = (Invoke-DockerSql 'atlas-postgres' $migrationSql | Out-String).Trim()
  $migrationParts = $migrationText -split '\|', 2
  if ($migrationParts.Count -ne 2) { throw 'Could not read the applied migration state.' }

  $databaseSha = (Get-FileHash -LiteralPath (Join-Path $stage 'database.dump') -Algorithm SHA256).Hash.ToLowerInvariant()
  $manifest = [ordered]@{
    formatVersion = 1
    encryption = 'AES-256-CBC + HMAC-SHA256; Windows DPAPI CurrentUser'
    createdAtUtc = [DateTime]::UtcNow.ToString('o')
    databaseArchive = 'database.dump'
    databaseSha256 = $databaseSha
    migrationsApplied = [int]$migrationParts[0]
    latestMigration = $migrationParts[1]
    apiQuiescedDuringSnapshot = $apiWasRunning
    tableCounts = ($tableCountsText | ConvertFrom-Json)
    coaFiles = @(Get-RelativeFileManifest (Join-Path $stage 'coa'))
    purchaseInvoiceFiles = @(Get-RelativeFileManifest (Join-Path $stage 'purchase-invoices'))
  }
  $manifestJson = $manifest | ConvertTo-Json -Depth 8
  [IO.File]::WriteAllText((Join-Path $stage 'manifest.json'), $manifestJson, [Text.UTF8Encoding]::new($false))

  Start-AtlasApiIfNeeded

  Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $plainArchivePath -CompressionLevel Optimal
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [IO.Compression.ZipFile]::OpenRead($plainArchivePath)
  try {
    $entries = @($zip.Entries | ForEach-Object { $_.FullName })
    if ('manifest.json' -notin $entries -or 'database.dump' -notin $entries) {
      throw 'The backup archive is missing its manifest or database dump.'
    }
  } finally {
    $zip.Dispose()
  }
  Protect-AtlasBackupArchive $plainArchivePath $archivePath
  $verificationZip = Join-Path $stage 'atlas-backup-verify.zip'
  Unprotect-AtlasBackupArchive $archivePath $verificationZip
  $verified = [IO.Compression.ZipFile]::OpenRead($verificationZip)
  try {
    $verifiedEntries = @($verified.Entries | ForEach-Object { $_.FullName })
    if ('manifest.json' -notin $verifiedEntries -or 'database.dump' -notin $verifiedEntries) {
      throw 'The encrypted backup could not be verified after decryption.'
    }
  } finally {
    $verified.Dispose()
  }
  Remove-Item -LiteralPath $verificationZip -Force
  Remove-Item -LiteralPath $plainArchivePath -Force

  foreach ($legacyArchive in @(Get-ChildItem -LiteralPath $Destination -Filter 'atlas-backup-*.zip' -File)) {
    $encryptedLegacy = [IO.Path]::ChangeExtension($legacyArchive.FullName, '.atlasbak')
    $stagedEncrypted = Join-Path $Destination ".atlas-legacy-$([guid]::NewGuid().ToString('N')).atlasbak"
    $legacyCheckZip = Join-Path $stage "legacy-check-$([guid]::NewGuid().ToString('N')).zip"
    $existingCheckZip = Join-Path $stage "existing-check-$([guid]::NewGuid().ToString('N')).zip"
    try {
      Protect-AtlasBackupArchive $legacyArchive.FullName $stagedEncrypted
      Unprotect-AtlasBackupArchive $stagedEncrypted $legacyCheckZip
      $legacyZip = [IO.Compression.ZipFile]::OpenRead($legacyCheckZip)
      try {
        $legacyEntries = @($legacyZip.Entries | ForEach-Object { $_.FullName })
        if ('manifest.json' -notin $legacyEntries -or 'database.dump' -notin $legacyEntries) {
          throw "Legacy backup is invalid and was left untouched: $($legacyArchive.Name)"
        }
      } finally {
        $legacyZip.Dispose()
      }
      if (Test-Path -LiteralPath $encryptedLegacy -PathType Leaf) {
        Unprotect-AtlasBackupArchive $encryptedLegacy $existingCheckZip
        if ((Get-FileHash -LiteralPath $legacyArchive.FullName -Algorithm SHA256).Hash -ne
            (Get-FileHash -LiteralPath $existingCheckZip -Algorithm SHA256).Hash) {
          throw "An encrypted legacy backup already exists with different contents: $($legacyArchive.Name)"
        }
      } else {
        Move-Item -LiteralPath $stagedEncrypted -Destination $encryptedLegacy
      }
      Remove-Item -LiteralPath $legacyArchive.FullName -Force
      Write-Output "Encrypted and verified legacy backup: $($legacyArchive.Name)."
    } finally {
      Remove-Item -LiteralPath $stagedEncrypted -Force -ErrorAction SilentlyContinue
      Remove-Item -LiteralPath $legacyCheckZip -Force -ErrorAction SilentlyContinue
      Remove-Item -LiteralPath $existingCheckZip -Force -ErrorAction SilentlyContinue
    }
  }

  $cutoff = [DateTime]::UtcNow.AddDays(-$RetentionDays)
  $expiredBackups = @(
    Get-ChildItem -LiteralPath $Destination -Filter 'atlas-backup-*.atlasbak' -File |
      Where-Object { $_.LastWriteTimeUtc -lt $cutoff -and $_.FullName -ne $archivePath }
  )
  foreach ($backup in $expiredBackups) {
    Remove-Item -LiteralPath $backup.FullName -Force
  }
  Get-ChildItem -LiteralPath $Destination -Filter 'atlas-backup-*.log' -File |
    Where-Object { $_.LastWriteTimeUtc -lt $cutoff } |
    ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force }

  $archive = Get-Item -LiteralPath $archivePath
  Write-Output "Atlas backup created: $($archive.FullName) ($($archive.Length) bytes)."
  Write-Output "Retention: $RetentionDays days; migrations: $($manifest.migrationsApplied); encrypted archive integrity verified and database SHA-256 recorded."
} finally {
  try {
    if ($apiStopped) { Start-AtlasApiIfNeeded }
  } finally {
    & docker exec atlas-postgres rm -f $containerDump *> $null
    Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $plainArchivePath -Force -ErrorAction SilentlyContinue
    if ($transcriptStarted) { Stop-Transcript | Out-Null }
  }
}
