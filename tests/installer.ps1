$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$version = (Get-Content -Raw -LiteralPath (Join-Path $root 'package.json') | ConvertFrom-Json).version
$setup = (Resolve-Path -LiteralPath (Join-Path $root "release\Inky-Setup-$version-x64.exe")).Path
$uninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\InkyMarkdown'
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'Inky.lnk'
if ((Test-Path -LiteralPath $uninstallKey) -or (Test-Path -LiteralPath $shortcut)) {throw 'Existing Inky installation detected. Run in a clean test account.'}
. (Join-Path $PSScriptRoot 'installer-association.ps1')
$testRoot = Join-Path $root '.test-output'
New-Item -ItemType Directory -Path $testRoot -Force | Out-Null
$previousExe = $env:INKY_TEST_EXE
$previousLanguage = $env:INKY_TEST_LANGUAGE
foreach($locale in @('en','zh-CN')){
  $langId = if ($locale -eq 'en') {'1033'} else {'2052'}
  $dest = Join-Path $testRoot ('安装测试 Inky-' + [guid]::NewGuid().ToString('N'))
  if(Test-Path -LiteralPath $dest){throw 'Unexpected existing directory'}
  $exe = Join-Path $dest 'Inky.exe'
  $uninstaller = Join-Path $dest 'Uninstall.exe'
  $note = Join-Path $dest 'retain-this-note.md'
  try {
    $option=if($locale -eq 'en'){'/OPENWITH=1'}else{''}
    $result = Start-Process -FilePath $setup -ArgumentList "/S /LANG=$langId $option /D=$dest" -Wait -WindowStyle Hidden -PassThru
    if ($result.ExitCode -ne 0) {throw "Installation failed with code $($result.ExitCode)"}
    $registration = Get-ItemProperty -LiteralPath $uninstallKey
    if ($registration.InstallLocation -ne $dest -or $registration.DisplayVersion -ne $version){throw 'Incorrect installation registration'}
    if (!(Test-Path -LiteralPath $exe) -or !(Test-Path -LiteralPath $shortcut)){throw 'Missing executable or Start menu entry'}
    if ((Get-Content -LiteralPath (Join-Path $dest 'Inky.language') -Raw).Trim() -ne $locale){throw 'Wrong setup language'}
    Write-Output "PASS $locale installation, locale, version, Start menu shortcut"
    Assert-InkyAssociation ($locale -eq 'en') $dest
    Set-Content -LiteralPath $note -Value 'user content' -Encoding utf8
    if ($locale -eq 'en') {
      foreach ($arg in @('', '/OPENWITH=0')) {
        $repair = Start-Process -FilePath $setup -ArgumentList "/S /LANG=$langId $arg /D=$dest" -Wait -WindowStyle Hidden -PassThru
        if ($repair.ExitCode -ne 0) {throw "Repair failed with code $($repair.ExitCode)"}
        Assert-InkyAssociation ($arg -eq '') $dest
        if ((Get-Content -LiteralPath $note -Raw).Trim() -ne 'user content') {throw 'Repair removed user content'}
      }
    }
    $env:INKY_TEST_EXE = $exe
    $env:INKY_TEST_LANGUAGE = $null
    if($locale -eq 'en'){node tests/languages.mjs}else{node tests/desktop.mjs --packaged}
    if($LASTEXITCODE -ne 0){throw 'Desktop tests failed'}
  } finally {
    $env:INKY_TEST_EXE = $previousExe
    $env:INKY_TEST_LANGUAGE = $previousLanguage
    if ((Test-Path -LiteralPath $uninstaller) -and (Test-Path -LiteralPath $uninstallKey) -and
        ((Get-ItemProperty -LiteralPath $uninstallKey).InstallLocation -eq $dest) -and
        ((Resolve-Path -LiteralPath $dest).Path.StartsWith($testRoot + '\'))){
      $uninstall = Start-Process -FilePath $uninstaller -ArgumentList '/S' -WindowStyle Hidden -PassThru -Wait
      if($uninstall.ExitCode -ne 0) {throw "Uninstall returned $($uninstall.ExitCode)"}
    }
  }
  if ((Test-Path -LiteralPath $uninstallKey) -or (Test-Path -LiteralPath $exe) -or (Test-Path -LiteralPath $shortcut)){throw 'Uninstall left application files or registration'}
  if ((Get-Content -LiteralPath $note -Raw).Trim() -ne 'user content') {throw 'Uninstall removed a user file'}
  Assert-InkyAssociation $false $dest
  Write-Output "PASS $locale uninstall and retention of user-created Markdown"
}
