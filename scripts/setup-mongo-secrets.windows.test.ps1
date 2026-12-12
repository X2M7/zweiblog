# Run on Windows with an NTFS temp directory. No Docker or real deployment is used.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
  throw 'This integration test requires Windows ACL support.'
}
$setup = Join-Path $PSScriptRoot '..\docker-compose\setup-mongo-secrets.ps1'
$sandbox = Join-Path ([IO.Path]::GetTempPath()) ('zweiblog-acl-' + [Guid]::NewGuid().ToString('N'))
$expected = @(
  [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  'S-1-5-18'
  'S-1-5-32-544'
) | Select-Object -Unique

try {
  $failedRoot = Join-Path $sandbox 'failed'
  $denied = $false
  try {
    & {
      # Simulate a filesystem that ignores the last ACL change. Even the first
      # two files must still be empty when the third one is being protected.
      function Set-Acl {
        [CmdletBinding()]
        param([string]$LiteralPath, $AclObject)
        if ([IO.Path]::GetFileName($LiteralPath) -eq 'mongo-app-uri') {
          $files = @(Get-ChildItem -LiteralPath ([IO.Path]::GetDirectoryName($LiteralPath)) -File)
          if ($files.Count -ne 3 -or @($files | Where-Object { $_.Length -ne 0 }).Count) {
            throw 'Credential data was written before all ACL checks.'
          }
          return
        }
        Microsoft.PowerShell.Security\Set-Acl @PSBoundParameters
      }
      & $setup $failedRoot
    }
  }
  catch {
    if ($_.Exception.Message -notlike '*Could not verify the private ACL*') { throw }
    $denied = $true
  }
  if (-not $denied -or @(Get-ChildItem -LiteralPath (Join-Path $failedRoot 'secrets') -Force).Count) {
    throw 'An ACL failure did not stop setup and clean up new files.'
  }

  $root = Join-Path $sandbox 'working'
  & $setup $root
  $directory = Join-Path $root 'secrets'
  $files = @(Get-ChildItem -LiteralPath $directory -File)
  if ($files.Count -ne 3) { throw 'Expected a complete MongoDB credential set.' }
  $before = @{}
  foreach ($item in @((Get-Item -LiteralPath $directory)) + $files) {
    $acl = Get-Acl -LiteralPath $item.FullName
    $rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
    $actual = @($rules | ForEach-Object { $_.IdentityReference.Value })
    if (-not $acl.AreAccessRulesProtected -or (Compare-Object $expected $actual)) {
      throw 'Unexpected credential ACL principals or inheritance.'
    }
    foreach ($rule in $rules) {
      if ($rule.AccessControlType -ne 'Allow' -or $rule.FileSystemRights -ne 'FullControl') {
        throw 'Missing full access for the deployment owner, System or Administrators.'
      }
    }
    if (-not $item.PSIsContainer) {
      $before[$item.FullName] = (Get-FileHash -LiteralPath $item.FullName).Hash
    }
  }
  & $setup $root
  foreach ($file in $files) {
    if ((Get-FileHash -LiteralPath $file.FullName).Hash -ne $before[$file.FullName]) {
      throw 'A repeat setup rotated existing credentials.'
    }
  }
}
finally {
  if (Test-Path -LiteralPath $sandbox) { Remove-Item -LiteralPath $sandbox -Force -Recurse }
}
