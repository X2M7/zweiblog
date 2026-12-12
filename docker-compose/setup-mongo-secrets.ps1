[CmdletBinding()]
param(
  [Parameter(Position = 0)]
  [string]$InstallRoot = $PSScriptRoot
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function New-SecureHex {
  $bytes = [byte[]]::new(32)
  $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $generator.GetBytes($bytes)
  }
  finally {
    $generator.Dispose()
  }
  return ([BitConverter]::ToString($bytes)).Replace('-', '').ToLowerInvariant()
}

function Test-ReparsePoint([string]$LiteralPath) {
  if (-not (Test-Path -LiteralPath $LiteralPath)) {
    return $false
  }
  $item = Get-Item -LiteralPath $LiteralPath -Force
  return [bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)
}

$trustedSids = @(
  [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  'S-1-5-18'      # Local System
  'S-1-5-32-544'  # Built-in Administrators
) | Select-Object -Unique

function Test-SecretAcl($Acl, [Security.AccessControl.InheritanceFlags]$Inheritance) {
  if (-not $Acl.AreAccessRulesProtected -or
      $Acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin $trustedSids) {
    return $false
  }
  $grants = @{}
  foreach ($rule in $Acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
    $sid = $rule.IdentityReference.Value
    if ($sid -notin $trustedSids -or $rule.IsInherited -or $rule.AccessControlType -ne 'Allow') {
      return $false
    }
    if ($rule.FileSystemRights -eq 'FullControl' -and $rule.InheritanceFlags -eq $Inheritance -and
        $rule.PropagationFlags -eq 'None') {
      $grants[$sid] = $true
    }
  }
  return $grants.Count -eq $trustedSids.Count
}

function Protect-Secret([string]$LiteralPath, [bool]$IsDirectory = $false) {
  $item = Get-Item -LiteralPath $LiteralPath -Force
  if ($item.PSIsContainer -ne $IsDirectory -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw "Invalid secret path: $LiteralPath"
  }
  $inheritance = [Security.AccessControl.InheritanceFlags]::None
  if ($IsDirectory) {
    $inheritance = [Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit'
  }
  $acl = Get-Acl -LiteralPath $LiteralPath
  if (Test-SecretAcl $acl $inheritance) { return }
  if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin $trustedSids) {
    throw "Untrusted owner of '$LiteralPath'. Check ownership before setting up MongoDB."
  }

  # Remove inherited and unrelated explicit grants. Apply the new DACL in one operation.
  $acl.SetAccessRuleProtection($true, $false)
  foreach ($rule in $acl.GetAccessRules($true, $false, [Security.Principal.SecurityIdentifier])) {
    $acl.RemoveAccessRuleSpecific($rule)
  }
  foreach ($sid in $trustedSids) {
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
      [Security.Principal.SecurityIdentifier]::new($sid), 'FullControl', $inheritance, 'None', 'Allow'
    ))
  }
  Set-Acl -LiteralPath $LiteralPath -AclObject $acl -ErrorAction Stop
  if (-not (Test-SecretAcl (Get-Acl -LiteralPath $LiteralPath) $inheritance)) {
    throw "Could not verify the private ACL on '$LiteralPath'. Use an NTFS volume."
  }
}

$resolvedRoot = [IO.Path]::GetFullPath($InstallRoot)
$pathRoot = [IO.Path]::GetPathRoot($resolvedRoot)
if (-not $resolvedRoot -or $resolvedRoot -eq $pathRoot) {
  throw "Refusing unsafe installation root: $resolvedRoot"
}

if (-not (Test-Path -LiteralPath $resolvedRoot)) {
  [void](New-Item -ItemType Directory -Path $resolvedRoot)
}
if (Test-ReparsePoint $resolvedRoot) {
  throw "Refusing reparse-point installation root: $resolvedRoot"
}

$secretDirectory = Join-Path $resolvedRoot 'secrets'
$dataDirectory = Join-Path $resolvedRoot 'data'
$mongoDataDirectory = Join-Path $dataDirectory 'mongo'
$caddyDirectory = Join-Path $resolvedRoot 'caddy'
$runtimeDirectories = @(
  (Join-Path $dataDirectory 'static'),
  (Join-Path $resolvedRoot 'log'),
  (Join-Path $caddyDirectory 'config'),
  (Join-Path $caddyDirectory 'data')
)
$rootPasswordFile = Join-Path $secretDirectory 'mongo-root-password'
$appPasswordFile = Join-Path $secretDirectory 'mongo-app-password'
$appUriFile = Join-Path $secretDirectory 'mongo-app-uri'
$secretFiles = @($rootPasswordFile, $appPasswordFile, $appUriFile)

foreach ($file in $secretFiles) {
  if (Test-ReparsePoint $file) {
    throw "Refusing reparse-point secret path: $file"
  }
}

foreach ($directory in @($secretDirectory, $dataDirectory, $mongoDataDirectory, $caddyDirectory) + $runtimeDirectories) {
  if (Test-ReparsePoint $directory) {
    throw "Refusing reparse-point deployment path: $directory"
  }
}

foreach ($directory in @($secretDirectory, $mongoDataDirectory) + $runtimeDirectories) {
  if (-not (Test-Path -LiteralPath $directory)) {
    [void](New-Item -ItemType Directory -Path $directory)
  }
}

$existingFiles = @($secretFiles | Where-Object { Test-Path -LiteralPath $_ })
if ($existingFiles.Count -ne 0 -and $existingFiles.Count -ne $secretFiles.Count) {
  throw 'MongoDB secret set is incomplete; refusing to replace or regenerate it.'
}

$hasMongoData = (Test-Path -LiteralPath $mongoDataDirectory) -and
  $null -ne (Get-ChildItem -LiteralPath $mongoDataDirectory -Force | Select-Object -First 1)
if ($existingFiles.Count -eq 0 -and $hasMongoData) {
  throw "Existing MongoDB data detected at '$mongoDataDirectory'. Run the migration before adding authentication."
}

Protect-Secret $secretDirectory $true
$utf8WithoutBom = [Text.UTF8Encoding]::new($false)
if ($existingFiles.Count -eq 0) {
  $created = @()
  try {
    # Check all three files while empty. CreateNew never replaces an existing credential.
    foreach ($file in $secretFiles) {
      [IO.File]::Open($file, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write).Dispose()
      $created += $file
      Protect-Secret $file
    }
    $rootPassword = New-SecureHex
    $appPassword = New-SecureHex
    $encodedPassword = [Uri]::EscapeDataString($appPassword)
    $appUri = "mongodb://zweiblog:${encodedPassword}@mongo:27017/zweiBlog?authSource=admin"

    [IO.File]::WriteAllText($rootPasswordFile, $rootPassword, $utf8WithoutBom)
    [IO.File]::WriteAllText($appPasswordFile, $appPassword, $utf8WithoutBom)
    [IO.File]::WriteAllText($appUriFile, $appUri, $utf8WithoutBom)
  }
  catch {
    foreach ($file in $created) {
      Remove-Item -LiteralPath $file -Force -ErrorAction Continue
    }
    throw
  }
}
else {
  foreach ($file in $secretFiles) {
    Protect-Secret $file
  }
}

$rootPassword = [IO.File]::ReadAllText($rootPasswordFile, $utf8WithoutBom)
$appPassword = [IO.File]::ReadAllText($appPasswordFile, $utf8WithoutBom)
$appUri = [IO.File]::ReadAllText($appUriFile, $utf8WithoutBom)
if ($rootPassword -cnotmatch '^[0-9a-f]{64}$' -or $appPassword -cnotmatch '^[0-9a-f]{64}$') {
  throw 'MongoDB password files have an invalid format.'
}

$expectedUri = "mongodb://zweiblog:$([Uri]::EscapeDataString($appPassword))@mongo:27017/zweiBlog?authSource=admin"
if ($appUri -cne $expectedUri) {
  throw 'MongoDB application URI does not match the application password.'
}

Write-Host "MongoDB credentials are ready in '$secretDirectory' (existing values were not rotated)."
