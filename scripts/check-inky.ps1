param([switch]$Quick)

# Check the current source tree and the existing release artifacts separately.
# No packaging, installation, uninstall or changes to the user's profile.
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$rows = [Collections.Generic.List[string]]::new()
$issues = [Collections.Generic.List[string]]::new()
$originalEnv = @{}
$isolation = @('INKY_TEST_EXE','INKY_TEST_LANGUAGE','INKY_TEST_LEGACY')

function Invoke-InkyCheck([string]$Name,[string]$Evidence,[scriptblock]$Test) {
    try {
        & $Test
        $rows.Add("| $Name | 通过 | $Evidence |")
        Write-Host "PASS $Name"
    } catch {
        $detail = $_.Exception.Message -replace '[\r\n|]+',' '
        $rows.Add("| $Name | 失败 | $detail |")
        $issues.Add($Name)
        Write-Host "FAIL $Name  $detail" -ForegroundColor Red
    }
}

Push-Location -LiteralPath $project
try {
    foreach($key in $isolation) {
        $originalEnv[$key] = [Environment]::GetEnvironmentVariable($key)
        [Environment]::SetEnvironmentVariable($key,$null)
    }
    $version = (Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json).version
    $exe = 'release/Inky/Inky.exe'
    $setup = "release/Inky-Setup-$version-x64.exe"
    $zip = 'release/Inky-Windows-x64.zip'
    $out = Join-Path $project '.test-output'
    New-Item -ItemType Directory -Path $out -Force | Out-Null
    $report = Join-Path $out 'Inky-自检报告.md'
    Invoke-InkyCheck '源码类型' 'pnpm typecheck' {
        pnpm typecheck
        if ($LASTEXITCODE -ne 0) {throw 'TypeScript 类型检查失败，详见命令输出'}
    }
    Invoke-InkyCheck '文件操作、Markdown 与更新逻辑' 'pnpm test' {
        pnpm test
        if ($LASTEXITCODE -ne 0) {throw '自动化测试失败，详见命令输出'}
    }
    if (!$Quick) {
        Invoke-InkyCheck '程序及安装包版本' "Inky $version，Windows x64" {
            foreach ($file in @($exe,$setup)) {
                $info = (Get-Item -LiteralPath $file).VersionInfo
                if ($info.ProductName -ne 'Inky' -or $info.ProductVersion -notin @($version,"$version.0")) {
                    throw "$file 的产品名称或版本号与源码不一致"
                }
            }
            $meta = Get-Content -LiteralPath 'release/Inky/resources/app/package.json' -Raw | ConvertFrom-Json
            if($meta.version -ne $version -or $meta.productName -ne 'Inky'){throw '内置应用元数据不匹配'}
        }
        Invoke-InkyCheck '中英文使用说明' '对比项目和免安装版中的两份文档' {
            foreach($name in @('使用说明.md','User Guide.md')){
                if((Get-FileHash -LiteralPath $name).Hash -ne (Get-FileHash -LiteralPath "release/Inky/$name").Hash){
                    throw "$name 与发行包内容不一致"
                }
            }
        }
        Invoke-InkyCheck '免安装压缩包' '逐个核对压缩包内文件的路径、数量和 SHA-256' {
            $base = (Resolve-Path -LiteralPath 'release/Inky').Path
            $archive = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $zip).Path)
            $hash = [Security.Cryptography.SHA256]::Create()
            try {
                $files = @(Get-ChildItem -LiteralPath $base -Recurse -File -Force)
                if ($files.Count -ne $archive.Entries.Count) {throw '压缩包文件数量与免安装目录不一致'}
                foreach ($file in $files) {
                    $path = 'Inky/' + [IO.Path]::GetRelativePath($base,$file.FullName).Replace('\','/')
                    $entry = $archive.GetEntry($path)
                    if (!$entry) {throw "压缩包缺少 $path"}
                    $stream = $entry.Open()
                    try {$digest = [BitConverter]::ToString($hash.ComputeHash($stream)).Replace('-','')}
                    finally {$stream.Dispose()}
                    if ($digest -ne (Get-FileHash -LiteralPath $file.FullName).Hash) {throw "文件内容不一致 $path"}
                }
                Write-Host "Verified $($files.Count) files"
            } finally {$archive.Dispose(); $hash.Dispose()}
        }
        Invoke-InkyCheck '中文桌面流程' 'node tests/desktop.mjs --packaged' {
            node tests/desktop.mjs --packaged
            if($LASTEXITCODE -ne 0){throw '中文桌面测试失败，详见命令输出'}
        }
        Invoke-InkyCheck '英文界面、语言切换和旧配置迁移' 'node tests/languages.mjs' {
            node tests/languages.mjs
            if($LASTEXITCODE -ne 0){throw '双语和迁移测试失败，详见命令输出'}
        }
        Invoke-InkyCheck '强制退出与恢复、备份、文件整理、搜索和诊断' 'node tests/features.mjs 和 node tests/backup-order.mjs' {
            node tests/features.mjs
            if($LASTEXITCODE -ne 0){throw '恢复、文件操作或诊断失败'}
            node tests/backup-order.mjs
            if($LASTEXITCODE -ne 0){throw '连续移动与备份一致性测试失败'}
        }
        Invoke-InkyCheck '离线公式、图表与 HTML、PDF 导出' 'node tests/typesetting.mjs --packaged' {
            node tests/typesetting.mjs --packaged
            if($LASTEXITCODE -ne 0){throw '离线排版或导出失败'}
        }
        Invoke-InkyCheck '安装包与更新清单' 'pnpm run verify-update' {
            pnpm run verify-update
            if($LASTEXITCODE -ne 0){throw '版本、安装包摘要或更新签名验证失败'}
        }
        Invoke-InkyCheck '软件更新面板及升级交接' '本地 HTTPS 隔离源，真实下载，模拟安装交接' {
            node tests/updates.mjs
            if ($LASTEXITCODE -ne 0){throw '更新面板测试失败'}
            node tests/updates.mjs --upgrade
            if ($LASTEXITCODE -ne 0){throw '下载和安装交接测试失败'}
        }
        foreach($path in @($exe,$setup)){
            try {
                $status = (Get-AuthenticodeSignature -LiteralPath $path).Status
                $rows.Add("| $path | 签名状态 | $status |")
                Write-Host "SIGNATURE $path  $status"
            } catch { $rows.Add("| $path | 未验证 | 无法读取签名状态 |") }
        }
    } else {
        $rows.Add('| 发行文件、签名和桌面流程 | 未验证 | 快速模式跳过 |')
    }
    $summary = if($issues.Count){"发现 $($issues.Count) 组失败，详见下表。"}else{'本次运行的自动检查均通过。'}
    @(
        "# Inky $version 自检报告"
        ''
        "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz') · $([Environment]::OSVersion.VersionString) · $summary"
        ''
        '源码与发行包分别检查。此命令不会重建发行包，也不能证明成品来自当前源码。NotSigned 表示文件未签名。'
        ''
        '| 检查内容 | 结果 | 证据或说明 |'
        '| --- | --- | --- |'
        $rows
        ''
        '## 本次未覆盖'
        ''
        '- 安装与卸载请在干净的测试账户运行 tests/wizard.ps1 和 tests/installer.ps1。'
        '- 另行运行 tests/installer-transaction.ps1 和 tests/upgrade.ps1，检查旧版升级及安装回滚。核对笔记、附件、设置和失败恢复。模拟旧配置只覆盖其中一部分。'
        '- 另行检查公网更新源、不同系统版本、高缩放、真实输入法及意外断电恢复。'
    ) | Set-Content -LiteralPath $report -Encoding utf8
    Write-Host "$summary $report"
    if ($issues.Count) {throw "未通过的检查有 $($issues -join '、')"}
} finally {
    foreach($key in $originalEnv.Keys){[Environment]::SetEnvironmentVariable($key,$originalEnv[$key])}
    Pop-Location
}
