$classes = 'HKCU:\Software\Classes'
$prog = 'Inky.Markdown'
function Get-InkyDefaults {
    foreach ($ext in '.md','.markdown') {
        $item = Get-Item -LiteralPath "$classes\$ext" -ErrorAction SilentlyContinue
        $user = Get-ItemProperty -LiteralPath "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\$ext\UserChoice" -ErrorAction SilentlyContinue
        "$ext|$(if ($item) {$item.GetValue('')})|$($user.ProgId)"
    }
}
$defaults = (Get-InkyDefaults) -join ','
function Assert-InkyAssociation([bool]$enabled,[string]$location) {
    if (((Get-InkyDefaults) -join ',') -ne $defaults) {throw 'Changed a default Markdown handler'}
    if ((Test-Path -LiteralPath "$classes\$prog") -ne $enabled) {throw 'Unexpected Inky Open With registration. Use a clean test account.'}
    foreach ($ext in '.md','.markdown') {
        $items=Get-Item -LiteralPath "$classes\$ext\OpenWithProgids" -ErrorAction SilentlyContinue
        if (($items.Property -contains $prog) -ne $enabled) {throw "Unexpected $ext Open With entry. Use a clean test account."}
    }
    if ($enabled) {
        $command = (Get-Item -LiteralPath "$classes\$prog\shell\open\command").GetValue('')
        if ($command -ne ('"' + $location + '\Inky.exe" "%1"')) {throw "Incorrect open command $command"}
    }
    Write-Output "PASS Open With enabled=$enabled, both Markdown extensions, unchanged defaults"
}
Assert-InkyAssociation $false ''
