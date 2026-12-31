# Test the production NSIS file transaction, without running setup or touching HKCU.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$fixture = Join-Path $root ('.test-output\installer-dev\' + [guid]::NewGuid().ToString('N'))
$dest = Join-Path $fixture 'sandbox'
New-Item -ItemType Directory -Path (Join-Path $dest 'dir') | Out-Null
[IO.File]::WriteAllText("$fixture\new.txt", 'new')
foreach ($name in @('Inky.exe','dir\locked.txt','笔记.md')) {[IO.File]::WriteAllText("$dest\$name", 'old')}
& "$root\.tools\nsis-3.11\makensis.exe" /V2 /INPUTCHARSET UTF8 "/DFIXTURE=$fixture" "$PSScriptRoot\installer-transaction.nsi"
if ($LASTEXITCODE) {throw 'NSIS fixture build failed'}
function Invoke-InkyFileTest([int]$expected) {
  $result = Start-Process -FilePath "$fixture\test.exe" -Wait -WindowStyle Hidden -PassThru
  if ($result.ExitCode -ne $expected) {throw "Expected $expected, got $($result.ExitCode)"}
  if ([IO.File]::ReadAllText("$dest\笔记.md") -ne 'old') {throw 'User note changed'}
}
function Assert-OriginalFiles {
  if (Test-Path -LiteralPath "$dest\extra") {throw 'New install directories remain after rollback'}
  if ((Test-Path -LiteralPath "$dest\.inky-update") -or (Test-Path -LiteralPath "$dest\added.txt")) {throw 'Incomplete rollback'}
  foreach ($name in @('Inky.exe','dir\locked.txt')) {
    if ([IO.File]::ReadAllText("$dest\$name") -ne 'old') {throw "Incorrect previous $name"}
  }
}
[IO.File]::WriteAllText("$dest\no-space",'')
Invoke-InkyFileTest 9
Assert-OriginalFiles
Remove-Item -LiteralPath "$dest\no-space"
$handle=[IO.File]::Open("$dest\dir\locked.txt",'Open','ReadWrite','None')
try {Invoke-InkyFileTest 9} finally {$handle.Dispose()}
Assert-OriginalFiles
[IO.File]::WriteAllText("$dest\interrupt",'')
Invoke-InkyFileTest 0
if ([IO.File]::ReadAllText("$dest\Inky.exe") -ne 'new' -or [IO.File]::ReadAllText("$dest\.inky-update\old\Inky.exe") -ne 'old') {throw 'Replacement was not staged'}
[IO.File]::WriteAllText("$dest\recover-only",'')
$handle=[IO.File]::Open("$dest\dir\locked.txt",'Open','ReadWrite','None')
try {Invoke-InkyFileTest 9} finally {$handle.Dispose()}
if (!(Test-Path -LiteralPath "$dest\.inky-update\old\dir\locked.txt")) {throw 'Failed recovery lost its backup'}
Invoke-InkyFileTest 0
Assert-OriginalFiles
Remove-Item -LiteralPath "$dest\interrupt","$dest\recover-only"
Invoke-InkyFileTest 0
foreach ($name in @('Inky.exe','dir\locked.txt','added.txt')) {
  if ([IO.File]::ReadAllText("$dest\$name") -ne 'new') {throw "Incorrect installed $name"}
}
if (Test-Path -LiteralPath "$dest\.inky-update") {throw 'Stale journal'}
Write-Output 'PASS disk space guard, locked file rollback, interrupted commit recovery and note retention'
