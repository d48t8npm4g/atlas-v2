[CmdletBinding()]
param(
  [ValidatePattern('^([01]\d|2[0-3]):[0-5]\d$')]
  [string]$At = '02:00',
  [ValidateNotNullOrEmpty()]
  [string]$Destination
)

$ErrorActionPreference = 'Stop'
$taskName = 'Atlas Daily Database and Upload Backup'
$backupScript = Join-Path $PSScriptRoot 'backup-atlas.ps1'
if (-not (Test-Path -LiteralPath $backupScript -PathType Leaf)) {
  throw "Atlas backup script was not found: $backupScript"
}

$powerShellPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
if (-not (Test-Path -LiteralPath $powerShellPath -PathType Leaf)) {
  $powerShellPath = Join-Path $PSHOME 'pwsh.exe'
}
if (-not (Test-Path -LiteralPath $powerShellPath -PathType Leaf)) {
  throw 'A Windows PowerShell executable is required for the scheduled backup.'
}

$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing) {
  $expectedPath = [IO.Path]::GetFullPath($backupScript)
  $sameTask = @($existing.Actions | Where-Object {
    $_.Arguments -and $_.Arguments.IndexOf($expectedPath, [StringComparison]::OrdinalIgnoreCase) -ge 0
  }).Count -gt 0
  if (-not $sameTask) {
    throw "A different scheduled task already uses the name '$taskName'; it was left unchanged."
  }
}

$quotedScript = '"' + [IO.Path]::GetFullPath($backupScript) + '"'
$actionArguments = "-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $quotedScript"
if ($PSBoundParameters.ContainsKey('Destination')) {
  $quotedDestination = '"' + [IO.Path]::GetFullPath($Destination) + '"'
  $actionArguments += " -Destination $quotedDestination"
}
$action = New-ScheduledTaskAction -Execute $powerShellPath -Argument $actionArguments
$triggerTime = [DateTime]::Today.Add([TimeSpan]::Parse($At))
$trigger = New-ScheduledTaskTrigger -Daily -At $triggerTime
$principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 1)
Register-ScheduledTask `
  -TaskName $taskName `
  -Action $action `
  -Trigger $trigger `
  -Principal $principal `
  -Settings $settings `
  -Description 'Daily Atlas PostgreSQL and uploaded-document backup. Runs when the Windows user is logged in and Docker Desktop is available.' `
  -Force | Out-Null

$task = Get-ScheduledTask -TaskName $taskName
if (-not $task -or $task.State -eq 'Disabled') {
  throw 'The Atlas backup task was not enabled by Task Scheduler.'
}
$storageDescription = if ($PSBoundParameters.ContainsKey('Destination')) {
  [IO.Path]::GetFullPath($Destination)
} else {
  '%LOCALAPPDATA%\Atlas\Backups'
}
Write-Output "Daily Atlas backup scheduled at $At for the current Windows user. Missed runs start when the user signs in; backups are stored at $storageDescription."
