try {
  Add-Type -AssemblyName System.Security.Cryptography.ProtectedData -ErrorAction Stop
} catch {
  # Windows PowerShell 5.1 ships ProtectedData inside System.Security.
  Add-Type -AssemblyName System.Security -ErrorAction Stop
}

function Get-AtlasBackupEntropy {
  return [Text.Encoding]::UTF8.GetBytes('Atlas backup envelope v1')
}

function Get-AtlasBackupMac([string]$Path, [byte[]]$Key, [long]$Length) {
  $stream = [IO.File]::OpenRead($Path)
  $hmac = [Security.Cryptography.HMACSHA256]::new($Key)
  $buffer = [byte[]]::new(1024 * 1024)
  try {
    $remaining = $Length
    while ($remaining -gt 0) {
      $readSize = [int][Math]::Min($buffer.Length, $remaining)
      $read = $stream.Read($buffer, 0, $readSize)
      if ($read -ne $readSize) { throw 'The encrypted Atlas backup ended unexpectedly.' }
      $hmac.TransformBlock($buffer, 0, $read, $buffer, 0) | Out-Null
      $remaining -= $read
    }
    $hmac.TransformFinalBlock([byte[]]@(), 0, 0) | Out-Null
    return $hmac.Hash
  } finally {
    $stream.Dispose()
    $hmac.Dispose()
  }
}

function Test-AtlasBackupTag([byte[]]$Expected, [byte[]]$Actual) {
  if ($Expected.Length -ne $Actual.Length) { return $false }
  $difference = 0
  for ($index = 0; $index -lt $Expected.Length; $index++) {
    $difference = $difference -bor ($Expected[$index] -bxor $Actual[$index])
  }
  return $difference -eq 0
}

function Protect-AtlasBackupArchive([string]$InputPath, [string]$OutputPath) {
  $aesKey = [byte[]]::new(32)
  $macKey = [byte[]]::new(32)
  $iv = [byte[]]::new(16)
  $key = [byte[]]::new(64)
  $random = [Security.Cryptography.RandomNumberGenerator]::Create()
  $aes = [Security.Cryptography.Aes]::Create()
  $input = $null
  $output = $null
  $crypto = $null
  $succeeded = $false
  $outputCreated = $false
  try {
    $random.GetBytes($aesKey)
    $random.GetBytes($macKey)
    $random.GetBytes($iv)
    [Array]::Copy($aesKey, 0, $key, 0, 32)
    [Array]::Copy($macKey, 0, $key, 32, 32)
    $protectedKey = [Security.Cryptography.ProtectedData]::Protect(
      $key,
      (Get-AtlasBackupEntropy),
      [Security.Cryptography.DataProtectionScope]::CurrentUser
    )

    $aes.Key = $aesKey
    $aes.IV = $iv
    $aes.Mode = [Security.Cryptography.CipherMode]::CBC
    $aes.Padding = [Security.Cryptography.PaddingMode]::PKCS7
    $input = [IO.File]::OpenRead($InputPath)
    $output = [IO.File]::Open($OutputPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    $outputCreated = $true
    $writer = [IO.BinaryWriter]::new($output, [Text.Encoding]::UTF8, $true)
    $writer.Write([Text.Encoding]::ASCII.GetBytes('ATLASBK1'))
    $writer.Write([int]$protectedKey.Length)
    $writer.Write($protectedKey)
    $writer.Write($iv)
    $writer.Flush()

    $crypto = [Security.Cryptography.CryptoStream]::new(
      $output,
      $aes.CreateEncryptor(),
      [Security.Cryptography.CryptoStreamMode]::Write,
      $true
    )
    $input.CopyTo($crypto)
    $crypto.FlushFinalBlock()
    $crypto.Dispose()
    $crypto = $null
    $output.Flush($true)
    $output.Dispose()
    $output = $null
    $input.Dispose()
    $input = $null

    $tag = Get-AtlasBackupMac $OutputPath $macKey ([IO.FileInfo]::new($OutputPath).Length)
    $append = [IO.File]::Open($OutputPath, [IO.FileMode]::Append, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try { $append.Write($tag, 0, $tag.Length) } finally { $append.Dispose() }
    $succeeded = $true
  } catch {
    throw
  } finally {
    if ($crypto) { $crypto.Dispose() }
    if ($input) { $input.Dispose() }
    if ($output) { $output.Dispose() }
    $random.Dispose()
    $aes.Dispose()
    [Array]::Clear($key, 0, $key.Length)
    [Array]::Clear($aesKey, 0, $aesKey.Length)
    [Array]::Clear($macKey, 0, $macKey.Length)
    if (-not $succeeded -and $outputCreated) { Remove-Item -LiteralPath $OutputPath -Force -ErrorAction SilentlyContinue }
  }
}

function Unprotect-AtlasBackupArchive([string]$InputPath, [string]$OutputPath) {
  $stream = [IO.File]::OpenRead($InputPath)
  $reader = [IO.BinaryReader]::new($stream, [Text.Encoding]::UTF8, $true)
  $aes = [Security.Cryptography.Aes]::Create()
  $output = $null
  $decryptor = $null
  $succeeded = $false
  $outputCreated = $false
  try {
    $magic = $reader.ReadBytes(8)
    if ([Text.Encoding]::ASCII.GetString($magic) -ne 'ATLASBK1') {
      throw 'This file is not an encrypted Atlas backup.'
    }
    $keyLength = $reader.ReadInt32()
    if ($keyLength -lt 32 -or $keyLength -gt 16384) {
      throw 'The encrypted Atlas backup header is invalid.'
    }
    $protectedKey = $reader.ReadBytes($keyLength)
    $iv = $reader.ReadBytes(16)
    if ($protectedKey.Length -ne $keyLength -or $iv.Length -ne 16) {
      throw 'The encrypted Atlas backup header is incomplete.'
    }
    $headerLength = $stream.Position
    if ($stream.Length -le ($headerLength + 32)) {
      throw 'The encrypted Atlas backup has no payload.'
    }

    try {
      $key = [Security.Cryptography.ProtectedData]::Unprotect(
        $protectedKey,
        (Get-AtlasBackupEntropy),
        [Security.Cryptography.DataProtectionScope]::CurrentUser
      )
    } catch {
      throw 'This backup is tied to a different Windows user profile and cannot be decrypted here.'
    }
    if ($key.Length -ne 64) { throw 'The encrypted Atlas backup key is invalid.' }
    $aesKey = [byte[]]::new(32)
    $macKey = [byte[]]::new(32)
    [Array]::Copy($key, 0, $aesKey, 0, 32)
    [Array]::Copy($key, 32, $macKey, 0, 32)

    $tagLength = 32
    $authenticatedLength = $stream.Length - $tagLength
    $computedTag = Get-AtlasBackupMac $InputPath $macKey $authenticatedLength
    $stream.Position = $authenticatedLength
    $providedTag = $reader.ReadBytes($tagLength)
    if (-not (Test-AtlasBackupTag $computedTag $providedTag)) {
      throw 'The encrypted Atlas backup failed its integrity check.'
    }

    $cipherLength = $authenticatedLength - $headerLength
    if ($cipherLength -le 0 -or $cipherLength % 16 -ne 0) {
      throw 'The encrypted Atlas backup payload length is invalid.'
    }
    $aes.Key = $aesKey
    $aes.IV = $iv
    $aes.Mode = [Security.Cryptography.CipherMode]::CBC
    $aes.Padding = [Security.Cryptography.PaddingMode]::PKCS7
    $decryptor = $aes.CreateDecryptor()
    $stream.Position = $headerLength
    $output = [IO.File]::Open($OutputPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    $outputCreated = $true
    $buffer = [byte[]]::new(1024 * 1024)
    $plainBuffer = [byte[]]::new($buffer.Length + 16)
    $remaining = $cipherLength
    while ($remaining -gt 0) {
      $readSize = [int][Math]::Min($buffer.Length, $remaining)
      $read = $stream.Read($buffer, 0, $readSize)
      if ($read -ne $readSize) { throw 'The encrypted Atlas backup payload ended unexpectedly.' }
      $written = $decryptor.TransformBlock($buffer, 0, $read, $plainBuffer, 0)
      if ($written -gt 0) { $output.Write($plainBuffer, 0, $written) }
      $remaining -= $read
    }
    $lastBlock = $decryptor.TransformFinalBlock([byte[]]@(), 0, 0)
    if ($lastBlock.Length -gt 0) { $output.Write($lastBlock, 0, $lastBlock.Length) }
    $output.Flush($true)
    $succeeded = $true
  } catch {
    throw
  } finally {
    if ($decryptor) { $decryptor.Dispose() }
    if ($output) { $output.Dispose() }
    $aes.Dispose()
    $reader.Dispose()
    $stream.Dispose()
    if ($key) { [Array]::Clear($key, 0, $key.Length) }
    if ($aesKey) { [Array]::Clear($aesKey, 0, $aesKey.Length) }
    if ($macKey) { [Array]::Clear($macKey, 0, $macKey.Length) }
    if (-not $succeeded -and $outputCreated) { Remove-Item -LiteralPath $OutputPath -Force -ErrorAction SilentlyContinue }
  }
}
