[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidateScript({ Test-Path -LiteralPath $_ -PathType Leaf })]
  [string]$BackupFile
)

$ErrorActionPreference = 'Stop'
$backupPath = (Resolve-Path -LiteralPath $BackupFile).Path
$work = Join-Path $env:TEMP "atlas-restore-check-$([guid]::NewGuid().ToString('N'))"
$containerName = "atlas-restore-check-$([guid]::NewGuid().ToString('N'))"
$databaseVolume = "atlas-restore-db-$([guid]::NewGuid().ToString('N'))"
$coaVolume = "atlas-restore-coa-$([guid]::NewGuid().ToString('N'))"
$invoiceVolume = "atlas-restore-invoices-$([guid]::NewGuid().ToString('N'))"
$createdVolumes = [System.Collections.Generic.List[string]]::new()
$containerCreated = $false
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

function Assert-FileManifest([string]$Root, [object[]]$Files) {
  if ($null -eq $Files -or $Files.Count -eq 0) { return }
  foreach ($file in $Files) {
    if ($null -eq $file) { continue }
    if ($file.path -match '(^/|(^|/)\.\.(?:/|$)|^\\|(^|\\)\.\.(?:\\|$))') {
      throw "Invalid path in backup manifest: $($file.path)"
    }
    $path = Join-Path $Root ($file.path.Replace('/', [IO.Path]::DirectorySeparatorChar))
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
      throw "A backed-up upload is missing: $($file.path)"
    }
    $info = Get-Item -LiteralPath $path
    $hash = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($info.Length -ne [long]$file.bytes -or $hash -ne $file.sha256) {
      throw "A backed-up upload failed its checksum: $($file.path)"
    }
  }
}

try {
  Invoke-Docker @('info', '--format', '{{.ServerVersion}}') | Out-Null
  New-Item -ItemType Directory -Path $work -Force | Out-Null
  $decryptedArchive = Join-Path $work 'atlas-backup.zip'
  Unprotect-AtlasBackupArchive $backupPath $decryptedArchive
  Expand-Archive -LiteralPath $decryptedArchive -DestinationPath $work -Force
  Remove-Item -LiteralPath $decryptedArchive -Force
  $manifestPath = Join-Path $work 'manifest.json'
  $dumpPath = Join-Path $work 'database.dump'
  if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf) -or -not (Test-Path -LiteralPath $dumpPath -PathType Leaf)) {
    throw 'The backup must contain manifest.json and database.dump.'
  }
  $manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
  $dumpHash = (Get-FileHash -LiteralPath $dumpPath -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($dumpHash -ne $manifest.databaseSha256) {
    throw 'The database dump checksum does not match the backup manifest.'
  }
  $coaFiles = @($manifest.coaFiles | Where-Object { $null -ne $_ })
  $purchaseFiles = @($manifest.purchaseInvoiceFiles | Where-Object { $null -ne $_ })
  Assert-FileManifest (Join-Path $work 'coa') $coaFiles
  Assert-FileManifest (Join-Path $work 'purchase-invoices') $purchaseFiles

  foreach ($volume in @($databaseVolume, $coaVolume, $invoiceVolume)) {
    Invoke-Docker @('volume', 'create', $volume) | Out-Null
    $createdVolumes.Add($volume)
  }

  $password = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
  Invoke-Docker @(
    'run', '-d', '--name', $containerName,
    '-e', 'POSTGRES_USER=atlas',
    '-e', "POSTGRES_PASSWORD=$password",
    '-e', 'POSTGRES_DB=atlas',
    '-v', "${databaseVolume}:/var/lib/postgresql/data",
    '-v', "${coaVolume}:/restore/coa",
    '-v', "${invoiceVolume}:/restore/purchase-invoices",
    'postgres:17'
  ) | Out-Null
  $containerCreated = $true

  $ready = $false
  $deadline = [DateTime]::UtcNow.AddMinutes(2)
  do {
    & docker exec $containerName pg_isready -U atlas -d atlas *> $null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 2
  } while ([DateTime]::UtcNow -lt $deadline)
  if (-not $ready) { throw 'The isolated restore database did not become ready.' }

  Invoke-Docker @('cp', $dumpPath, "${containerName}:/tmp/atlas-restore.dump") | Out-Null
  Invoke-Docker @('exec', $containerName, 'pg_restore', '--no-owner', '--no-acl', '--exit-on-error', '-U', 'atlas', '-d', 'atlas', '/tmp/atlas-restore.dump') | Out-Null
  Invoke-Docker @('exec', $containerName, 'mkdir', '-p', '/restore/coa', '/restore/purchase-invoices') | Out-Null
  if ($coaFiles.Count -gt 0) {
    Invoke-Docker @('cp', (Join-Path $work 'coa\.'), "${containerName}:/restore/coa/") | Out-Null
  }
  if ($purchaseFiles.Count -gt 0) {
    Invoke-Docker @('cp', (Join-Path $work 'purchase-invoices\.'), "${containerName}:/restore/purchase-invoices/") | Out-Null
  }

  $tableCountsSql = 'SELECT json_build_object(''Factory'', (SELECT count(*) FROM "Factory"), ''User'', (SELECT count(*) FROM "User"), ''RawMaterial'', (SELECT count(*) FROM "RawMaterial"), ''ProductionBatch'', (SELECT count(*) FROM "ProductionBatch"), ''PurchaseInvoice'', (SELECT count(*) FROM "PurchaseInvoice"), ''SalesInvoice'', (SELECT count(*) FROM "SalesInvoice"), ''AuditLog'', (SELECT count(*) FROM "AuditLog"))::text;'
  $restoredCountsText = (Invoke-DockerSql $containerName $tableCountsSql | Out-String).Trim()
  $restoredCounts = $restoredCountsText | ConvertFrom-Json
  foreach ($property in $manifest.tableCounts.PSObject.Properties) {
    if ([long]$restoredCounts.($property.Name) -ne [long]$property.Value) {
      throw "Restored table count differs for $($property.Name)."
    }
  }

  $migrationSql = 'SELECT count(*) || ''|'' || COALESCE(max("migration_name"), '''') FROM "_prisma_migrations" WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL;'
  $restoredMigrationText = (Invoke-DockerSql $containerName $migrationSql | Out-String).Trim()
  if ($restoredMigrationText -ne "$($manifest.migrationsApplied)|$($manifest.latestMigration)") {
    throw 'The restored database migration state does not match the backup manifest.'
  }

  foreach ($group in @(
    @{ name = 'coa'; files = $coaFiles; destination = '/restore/coa' },
    @{ name = 'purchase-invoices'; files = $purchaseFiles; destination = '/restore/purchase-invoices' }
  )) {
    foreach ($file in $group.files) {
      $relative = $file.path.Replace('\', '/')
      $containerPath = "$($group.destination)/$relative"
      $hashOutput = (Invoke-Docker @('exec', $containerName, 'sha256sum', '--', $containerPath) | Out-String).Trim()
      $actualHash = ($hashOutput -split '\s+', 2)[0].ToLowerInvariant()
      if ($actualHash -ne $file.sha256) {
        throw "Restored $($group.name) file checksum differs: $relative"
      }
    }
  }

  Write-Output "Isolated restore succeeded: database tables, $($manifest.migrationsApplied) migrations, and upload checksums match."
} finally {
  if ($containerCreated) {
    & docker rm -f $containerName *> $null
  }
  foreach ($volume in $createdVolumes) {
    & docker volume rm $volume *> $null
  }
  Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
