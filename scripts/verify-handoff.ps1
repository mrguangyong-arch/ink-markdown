param()
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$manifest = Join-Path $root 'SHA256SUMS.txt'
$count = 0
$failures = [Collections.Generic.List[string]]::new()
foreach ($line in Get-Content -LiteralPath $manifest -Encoding utf8) {
    if ($line -notmatch '^([a-fA-F0-9]{64})  (.+)$') { throw 'Invalid SHA256SUMS.txt entry.' }
    $expected = $Matches[1]
    $name = $Matches[2]
    if ($name -match '(^|/)\.\.?(/|$)|^/|[:\\]') { throw "Unsafe entry $name" }
    $target = [IO.Path]::GetFullPath((Join-Path $root $name))
    if (!$target.StartsWith($root + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) {
        throw "File is outside the snapshot $name"
    }
    $count++
    if (!(Test-Path -LiteralPath $target -PathType Leaf) -or (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -ne $expected) {
        $failures.Add($name)
    }
}
if (!$count) { throw 'Empty SHA256SUMS.txt' }
if ($failures.Count) { throw ('Missing or changed files' + [Environment]::NewLine + ($failures -join [Environment]::NewLine)) }
Write-Output "PASS  $count files match the Inky handoff manifest."
