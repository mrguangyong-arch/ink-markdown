$ErrorActionPreference = 'Stop'
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$version=(Get-Content -Raw -LiteralPath (Join-Path $root 'package.json')|ConvertFrom-Json).version
$key='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\InkyMarkdown'
$shortcut=Join-Path ([Environment]::GetFolderPath('Programs')) 'Inky.lnk'
if ((Test-Path -LiteralPath $key) -or (Test-Path -LiteralPath $shortcut)) {throw 'Existing user installation, use a clean test account.'}
. (Join-Path $PSScriptRoot 'installer-association.ps1')
$testRoot=Join-Path $root '.test-output'
$base=Join-Path $testRoot ('升级验证-'+[guid]::NewGuid().ToString('N'))
if(Test-Path -LiteralPath $base){throw 'Unexpected existing folder'}
function Install-InkySample([string]$ver,[string]$option='') {
  $package=Join-Path $root "release\Inky-Setup-$ver-x64.exe"
  if(Test-Path -LiteralPath (Join-Path $dest 'Inky.exe')) {
    $handle=[IO.File]::Open((Join-Path $dest 'Inky.exe'),[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
    $handle.Dispose()
    Write-Output 'Confirmed previous app file is unlocked'
  }
  $result=Start-Process -FilePath $package -ArgumentList "/S /LANG=2052 $option /D=$dest" -WindowStyle Hidden -Wait -PassThru
  if ($result.ExitCode -ne 0) {throw "Installation failed $ver code $($result.ExitCode) after $($result.ExitTime-$result.StartTime)"}
  $registration=Get-ItemProperty -LiteralPath $key
  if ($registration.InstallLocation -ne $dest -or $registration.DisplayVersion -ne $ver -or !(Test-Path -LiteralPath $shortcut)) {throw 'Registration mismatch'}
}
function Remove-InkySample {
  $uninstaller=Join-Path $dest 'Uninstall.exe'
  if ((Test-Path -LiteralPath $uninstaller) -and (Test-Path -LiteralPath $key) -and
      ((Get-ItemProperty -LiteralPath $key).InstallLocation -eq $dest) -and
      ((Resolve-Path -LiteralPath $dest).Path.StartsWith($testRoot+'\'))){
      $result=Start-Process -FilePath $uninstaller -ArgumentList '/S' -WindowStyle Hidden -Wait -PassThru
      if($result.ExitCode -ne 0 -or (Test-Path -LiteralPath $key) -or (Test-Path -LiteralPath $shortcut) -or (Test-Path -LiteralPath (Join-Path $dest 'Inky.exe'))) {throw 'Test uninstallation failed'}
  }
}
function Test-InkyProfile([string]$stage){
 node tests/upgrade-profile.mjs (Join-Path $dest 'Inky.exe') $profile $stage
 if($LASTEXITCODE){throw "Profile check failed $stage"}
}
function Test-FailedUpgrade([string]$old) {
  $package=Join-Path $root "release\Inky-Setup-$version-x64.exe"
  $inside=Join-Path $dest 'retain-user-file.md'
  [IO.File]::WriteAllText($inside,'retained')
  $before=Get-ChildItem -LiteralPath $dest -File -Recurse | Get-FileHash | Sort-Object Path
  # Lock a late payload file, after replacement of the first files and backup of Inky.exe.
  $lock=[IO.File]::Open("$dest\resources\app\dist\index.html",'Open','ReadWrite','None')
  try {
    $result=Start-Process -FilePath $package -ArgumentList "/S /LANG=1033 /OPENWITH=1 /D=$dest" -WindowStyle Hidden -Wait -PassThru
  } finally {$lock.Dispose()}
  if ($result.ExitCode -ne 12) {throw "Expected rollback exit code 12, got $($result.ExitCode)"}
  if ((Get-ItemProperty -LiteralPath $key).DisplayVersion -ne $old -or (Test-Path -LiteralPath "$dest\.inky-update")) {throw 'Old installation was not restored'}
  $after=Get-ChildItem -LiteralPath $dest -File -Recurse | Get-FileHash | Sort-Object Path
  if (Compare-Object $before $after -Property Path,Hash) {throw 'Rollback changed previous files'}
  Assert-InkyAssociation $false $dest
  Test-InkyProfile 'rollback'
  if ([IO.File]::ReadAllText($inside) -ne 'retained') {throw 'User-created note was lost'}
  Remove-Item -LiteralPath $inside
  Write-Output "PASS $old failed upgrade rolled back all files, registration, notes and profile"
}
foreach ($old in '1.1.0','1.2.0') {
 $dest=Join-Path $base "Inky Windows $old"
 $profile=Join-Path $base "profile-$old"
 New-Item -ItemType Directory -Path $profile | Out-Null
 try {
 Install-InkySample $old
 Test-InkyProfile 'old'
 Test-FailedUpgrade $old
 Install-InkySample $version '/OPENWITH=1'
 Assert-InkyAssociation $true $dest
 Test-InkyProfile 'new'
 if((Get-ItemProperty -LiteralPath $key).InstallLocation -ne $dest) {throw 'Test registration mismatch'}
 try {
   Set-ItemProperty -LiteralPath $key -Name DisplayVersion -Value '99.0.0'
   $package=Join-Path $root "release\Inky-Setup-$version-x64.exe"
   $result=Start-Process -FilePath $package -ArgumentList "/S /D=$dest" -WindowStyle Hidden -Wait -PassThru
   if ($result.ExitCode -eq 0 -or (Get-ItemProperty -LiteralPath $key).DisplayVersion -ne '99.0.0') {throw 'Downgrade not blocked'}
   Write-Output 'PASS silent downgrade to an older version blocked'
 }finally{
   if((Get-ItemProperty -LiteralPath $key).InstallLocation -eq $dest){Set-ItemProperty -LiteralPath $key -Name DisplayVersion -Value $version}
 }
 Remove-InkySample
 Assert-InkyAssociation $false $dest
 $remaining=@(Get-ChildItem -LiteralPath $dest -Force -Recurse -File -ErrorAction SilentlyContinue)
 if($remaining.Count){throw "Unexpected residual files after upgrade: $($remaining.Name -join ', ')"}
 $dest=Join-Path $base "Inky Reinstall $old"
 Install-InkySample $version
 Test-InkyProfile 'reinstall'
 } finally {Remove-InkySample}
 Write-Output "PASS $old -> $version upgrade, recovery and reinstallation with preserved profile"
}
