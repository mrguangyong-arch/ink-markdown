param()
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$version = (Get-Content -LiteralPath (Join-Path $project 'package.json') -Raw | ConvertFrom-Json).version
$release = Join-Path $project 'release'
$archive = Join-Path $release 'Inky-Windows-x64.zip'
$name = "Inky-$version-Portable-x64"
$zip = Join-Path $release "$name.zip"
$launcher = Join-Path $release "$name.exe"
$compiler = Join-Path $project '.tools/nsis-3.11/makensis.exe'
if (!(Test-Path -LiteralPath $compiler)) {throw 'NSIS 3.11 required. Use the same NSIS toolchain as scripts/installer.mjs.'}
if ((Test-Path -LiteralPath $launcher) -or (Test-Path -LiteralPath $zip)) {throw 'Archive previous one-click outputs first.'}

# Use the existing, clean release ZIP rather than packing a used application directory.
$report = Join-Path $project "docs/Inky-$version-交付报告.md"
$hash = (Get-FileHash -LiteralPath $archive).Hash
if ((Test-Path -LiteralPath $report) -and !(Get-Content -LiteralPath $report -Raw -Encoding utf8).Contains($hash)) {
    throw 'The source ZIP does not match the verified release.'
}
$stage = Join-Path $project ('.test-output/portable-build-' + [guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($stage) | Out-Null
$payload = Join-Path $stage 'Inky'
$exe = Join-Path $stage "$name.exe"
$output = Join-Path $stage "$name.zip"
[IO.Compression.ZipFile]::ExtractToDirectory($archive,$stage,[Text.Encoding]::UTF8)
$pkg = Get-Content -LiteralPath (Join-Path $payload 'resources/app/package.json') -Raw | ConvertFrom-Json
if ($pkg.version -ne $version -or $pkg.productName -ne 'Inky') {throw 'Incorrect payload version'}
& $compiler '/V3' '/INPUTCHARSET' 'UTF8' "/DVERSION=$version" "/DPAYLOAD=$payload" "/DOUTPUT=$exe" (Join-Path $PSScriptRoot 'one-click.nsi')
if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $exe)) {throw 'Portable launcher compilation failed'}
$bundle = [IO.Compression.ZipFile]::Open($output,[IO.Compression.ZipArchiveMode]::Create)
try {
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($bundle,$exe,'Inky.exe',[IO.Compression.CompressionLevel]::NoCompression) | Out-Null
} finally { $bundle.Dispose() }
[IO.File]::Move($exe,$launcher)
[IO.File]::Move($output,$zip)
Write-Output "Ready $zip"
