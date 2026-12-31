param([string]$Archive)
$ErrorActionPreference = 'Stop'
$base = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$version = (Get-Content -LiteralPath (Join-Path $base 'package.json') -Raw | ConvertFrom-Json).version
if (!$Archive) { $Archive = Join-Path $base "release/Inky-$version-Portable-x64.zip" }
if (!(Test-Path -LiteralPath $Archive -PathType Leaf)) { throw "Missing single-file ZIP $Archive" }
$zip = [IO.Compression.ZipFile]::OpenRead($Archive)
try {
    if ($zip.Entries.Count -ne 1 -or $zip.Entries[0].FullName -cne 'Inky.exe') {
        throw "Expected just Inky.exe at ZIP root, got $($zip.Entries.Count) entries"
    }
} finally { $zip.Dispose() }

$test = Join-Path $base ('.test-output/单文件 验收-' + [guid]::NewGuid().ToString('N'))
$unpack = Join-Path $test '解压后'
$temp = Join-Path $test '运行临时目录'
$profile = Join-Path $test '独立配置'
$docs = Join-Path $test '我的文档'
foreach ($dir in @($unpack,$temp,$profile,$docs)) { [IO.Directory]::CreateDirectory($dir) | Out-Null }
[IO.Compression.ZipFile]::ExtractToDirectory($Archive,$unpack)
$exe = Join-Path $unpack 'Inky.exe'
$info = (Get-Item -LiteralPath $exe).VersionInfo
if ($info.ProductName -ne 'Inky' -or $info.ProductVersion -notin @($version,"$version.0")) { throw 'Launcher version mismatch' }
Write-Output "PASS Inky $version, one executable at ZIP root"
$note = Join-Path $docs '中文 测试笔记.md'
[IO.File]::WriteAllText($note,"# Hello Inky")
$original = (Get-FileHash -LiteralPath $note).Hash
$rootKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\InkyMarkdown'
$link = Join-Path ([Environment]::GetFolderPath('Programs')) 'Inky.lnk'
function Get-InkyRegistration {
    $key = Get-ItemProperty -LiteralPath $rootKey -ErrorAction SilentlyContinue
    return "$($key.InstallLocation)/$($key.DisplayVersion)/$(Test-Path -LiteralPath $link)"
}
$before = Get-InkyRegistration
$saved = @{}
foreach ($name in @('INKY_PROFILE','INKY_TEST_LANGUAGE','TEMP','TMP')) {
    $saved[$name] = [Environment]::GetEnvironmentVariable($name)
}
function Test-InkyLaunch([string]$expected,[string]$file='',[switch]$CheckFiles) {
    $options = @{ FilePath = $exe; WorkingDirectory = $unpack; WindowStyle = 'Hidden'; PassThru = $true }
    if ($file) { $options.ArgumentList = '"'+$file+'"' }
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $launcher = Start-Process @options
    $window = $null
    try {
        while ($timer.Elapsed.TotalSeconds -lt 65) {
            if ($launcher.HasExited) {throw "Launcher stopped before opening the note ($($launcher.ExitCode))"}
            $window = Get-Process -Name Inky -ErrorAction SilentlyContinue | Where-Object {
                $_.Id -ne $launcher.Id -and $_.Path -and $_.Path.StartsWith($temp+'\',[StringComparison]::OrdinalIgnoreCase) -and $_.MainWindowHandle
            } | Select-Object -First 1
            if ($window -and $window.MainWindowTitle -eq "$expected - Inky") { break }
            Start-Sleep -Milliseconds 180
        }
        if (!$window -or $window.MainWindowTitle -ne "$expected - Inky") {
            throw "Did not open $expected, got $($window.MainWindowTitle)"
        }
        Write-Output "PASS $($window.MainWindowTitle) after $($timer.ElapsedMilliseconds) ms"
        $runtime = Split-Path -Parent $window.Path
        if ($CheckFiles) {
            $payload = [IO.Compression.ZipFile]::OpenRead((Join-Path $base 'release/Inky-Windows-x64.zip'))
            try {
                foreach ($entry in $payload.Entries) {
                    if (!$entry.FullName.StartsWith('Inky/')) { throw "Bad entry $($entry.FullName)" }
                    $path = Join-Path $runtime $entry.FullName.Substring(5)
                    $stream = $entry.Open()
                    try { $hash=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream)) }
                    finally { $stream.Dispose() }
                    if ((Get-FileHash -LiteralPath $path).Hash -ne $hash) { throw "Runtime mismatch $path" }
                }
                Write-Output "PASS $($payload.Entries.Count) embedded runtime files verified"
            } finally { $payload.Dispose() }
        }
    } finally {
        if ($window -and !$window.HasExited) { $null=$window.CloseMainWindow() }
        if (!$launcher.WaitForExit(30000)) { throw "Launcher did not exit. Test PID $($launcher.Id)" }
    }
    if ($launcher.ExitCode -ne 0) {throw "Unexpected exit code $($launcher.ExitCode)"}
    if (Test-Path -LiteralPath $runtime) {throw "Temporary runtime still exists $runtime"}
}
try {
    $env:INKY_PROFILE = $profile
    $env:INKY_TEST_LANGUAGE = 'zh-CN'
    $env:TEMP = $temp
    $env:TMP = $temp
    Test-InkyLaunch '山野漫游笔记' -CheckFiles
    Test-InkyLaunch '中文 测试笔记' $note
    Test-InkyLaunch '中文 测试笔记'
    if ((Get-FileHash -LiteralPath $note).Hash -ne $original) {throw 'User document changed'}
    if ((Get-InkyRegistration) -ne $before) {throw 'Installer registration changed'}
    if (@(Get-ChildItem -LiteralPath $unpack -Force).Count -ne 1) {throw 'Unexpected extra files alongside the launcher'}
    Write-Output 'PASS restart, cleanup, unmodified note, no change to installation entry or shortcut'
} finally {
    foreach ($name in $saved.Keys) { [Environment]::SetEnvironmentVariable($name,$saved[$name]) }
}
