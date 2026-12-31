$ErrorActionPreference='Stop'
$base=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\release')).Path
$root=Join-Path $base 'Inky'
$version=(Get-Content -LiteralPath (Join-Path $root 'resources\app\package.json') -Raw | ConvertFrom-Json).version
$zip=Join-Path $base 'Inky-Windows-x64.zip'
$tmp=Join-Path $base ('Inky-'+[guid]::NewGuid().ToString('N')+'.zip')
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($root,$tmp,[IO.Compression.CompressionLevel]::Optimal,$true,[Text.Encoding]::UTF8)
if(Test-Path -LiteralPath $zip) {
  $prior=Join-Path $base ('Inky-Windows-x64-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'.zip')
  Move-Item -LiteralPath $zip -Destination $prior
}
Move-Item -LiteralPath $tmp -Destination $zip
Write-Output "Portable ZIP $version ready $zip"
