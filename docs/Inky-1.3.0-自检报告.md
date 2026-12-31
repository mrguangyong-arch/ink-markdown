# Inky 1.3.0 自检报告

2026-12-30 20:59:04 +08:00 · Microsoft Windows NT 10.0.26300.0 · 本次运行的自动检查均通过。

源码与发行包分别检查。此命令不会重建发行包，也不能证明成品来自当前源码。NotSigned 表示文件未签名。

| 检查内容 | 结果 | 证据或说明 |
| --- | --- | --- |
| 源码类型 | 通过 | pnpm typecheck |
| 文件操作、Markdown 与更新逻辑 | 通过 | pnpm test |
| 程序及安装包版本 | 通过 | Inky 1.3.0，Windows x64 |
| 中英文使用说明 | 通过 | 对比项目和免安装版中的两份文档 |
| 免安装压缩包 | 通过 | 逐个核对压缩包内文件的路径、数量和 SHA-256 |
| 中文桌面流程 | 通过 | node tests/desktop.mjs --packaged |
| 英文界面、语言切换和旧配置迁移 | 通过 | node tests/languages.mjs |
| 强制退出与恢复、备份、文件整理、搜索和诊断 | 通过 | node tests/features.mjs 和 node tests/backup-order.mjs |
| 离线公式、图表与 HTML、PDF 导出 | 通过 | node tests/typesetting.mjs --packaged |
| 安装包与更新清单 | 通过 | pnpm run verify-update |
| 软件更新面板及升级交接 | 通过 | 本地 HTTPS 隔离源，真实下载，模拟安装交接 |
| release/Inky/Inky.exe | 签名状态 | NotSigned |
| release/Inky-Setup-1.3.0-x64.exe | 签名状态 | NotSigned |

## 本次未覆盖

- 安装与卸载请在干净的测试账户运行 tests/wizard.ps1 和 tests/installer.ps1。
- 另行运行 tests/installer-transaction.ps1 和 tests/upgrade.ps1，检查旧版升级及安装回滚。核对笔记、附件、设置和失败恢复。模拟旧配置只覆盖其中一部分。
- 另行检查公网更新源、不同系统版本、高缩放、真实输入法及意外断电恢复。
