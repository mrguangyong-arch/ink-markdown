# Inky 1.3.0

Inky 是一款支持简体中文与 English 的本地 Markdown 阅读器和编辑器。使用左侧文件树或大纲导航，双击正文可编辑，文件以标准 Markdown 格式保存在本地。

[Windows x64 安装版](https://github.com/mrguangyong-arch/ink-markdown/releases/latest/download/Inky-Setup-1.3.0-x64.exe) · [免安装压缩包](https://github.com/mrguangyong-arch/ink-markdown/releases/latest/download/Inky-Windows-x64.zip) · [单文件便携版](https://github.com/mrguangyong-arch/ink-markdown/releases/latest/download/Inky-1.3.0-Portable-x64.exe) · [GitHub Releases](https://github.com/mrguangyong-arch/ink-markdown/releases/latest)

双击安装程序，选择简体中文或 English，按向导完成安装。安装后通过「主题 → 界面语言」切换，设置会自动保留。免安装版请完整解压后运行 Inky.exe。

1.3.0 支持本地草稿、最近 30 个版本与文档库备份。打开「文件 → 历史版本与备份」即可恢复。可直接拖入文件，或在左侧目录拖动文档。支持批量清理回收站、全文搜索分页、离线公式、Mermaid 图表、HTML 和 PDF 导出。「帮助 → 诊断与反馈」只生成本地报告。

从 1.1.0 或尚未配好更新源的 1.2.0 升级，退出旧版后手动运行安装包。本版本已内置官方 GitHub Releases 默认更新源（`https://github.com/mrguangyong-arch/ink-markdown`），默认每日至多自动检查一次新版本，可在「帮助 → 检查更新…」随时手动检查、更改来源或清空以保持完全离线。参见 [1.3.0 交付报告](docs/Inky-1.3.0-交付报告.md) 和 [在线更新发布指南](docs/在线更新发布指南.md)。

Inky works offline on Windows x64. Choose English during setup, or open **Theme → Language** at any time. The app remembers your choice without changing your notes. For the portable build, extract the entire archive before running Inky.exe.

[使用说明](使用说明.md) · [User Guide](User%20Guide.md) · [测试记录](测试记录.md) · [示例插图](插图生成记录.md)

![中文阅读界面](docs/Inky-中文.png)

![English reading view](docs/Inky-English.png)

## 源码开发

### 开发与交付自检

新项目可复用 [软件开发与交付清单](docs/软件开发模板/AGENTS.md)。复制到项目根目录即可作为开发助手的工作说明。已有同名文件时合并内容，保留原有规则。

Inky 项目可在 Windows 的 PowerShell 7 环境运行 `pnpm run check`，一次检查源码、两种语言的桌面流程、版本、签名状态和免安装包完整性。结果写入 `.test-output/Inky-自检报告.md`。仅检查源码时用 `pnpm run check -Quick`。完整检查会启动现有免安装程序，测试使用独立目录，不会安装或卸载软件。

发布前另在独立测试账户验证安装、老版本覆盖升级和卸载。检查方法见下表及 [测试记录](测试记录.md)。

### 构建与测试

本机构建用 Node.js 24 和 pnpm 11。依赖版本及解析结果由 package.json 和 pnpm-lock.yaml 固定，第一次安装和下载 Electron 运行时需联网。

```powershell
pnpm install --frozen-lockfile
pnpm start
```

| 命令 | 用途 |
| --- | --- |
| pnpm typecheck | TypeScript 严格类型检查 |
| pnpm test | 临时目录中的文件服务与 Markdown 解析测试 |
| pnpm build | 类型检查、前端打包、桌面主进程与预加载脚本编译、生成图标 |
| pnpm e2e | 针对已构建程序的 Playwright 桌面测试 |
| pnpm run pack | 在 Windows x64 上构建免安装目录 |
| node tests/desktop.mjs --packaged | 从发行目录启动、执行桌面回归、重启校验 |
| node tests/features.mjs | 在隔离目录强制结束测试实例，验证恢复、备份、拖放、回收站、分页、诊断和单实例 |
| node tests/typesetting.mjs --packaged | 验证离线排版与导出，移开原图后重读 HTML |
| pnpm exec tsx --test tests/library-benchmark.ts | 分别测试 100、1,000、5,000 篇文档的性能 |
| `& .\tests\installer-transaction.ps1` | 独立文件测试，模拟低空间、文件占用及安装中断 |
| node tests/languages.mjs | 英文界面、编辑时切换语言、重启及旧版设置迁移 |
| pnpm run installer | 构建免安装程序及双语安装包，并用本机发布密钥签署更新清单。首次运行会下载并校验 NSIS 3.11 |
| `& .\scripts\portable.ps1` | 对刚生成的免安装目录打包，保留旧 ZIP |
| pnpm run verify-update | 检查更新清单、版本、签名和安装包摘要 |
| `& .\tests\upgrade.ps1` | 在干净的测试账户上实测 1.1.0 和 1.2.0 跨版安装、失败回滚、卸载、重装与降级保护 |
| `& .\tests\wizard.ps1` | 检查实际安装向导的语言选择和两种欢迎页，然后取消 |
| `& .\tests\installer.ps1` | 在没有现有 Inky 安装的 Windows 测试账户上，分别安装中英文版，运行桌面测试并卸载 |
| node tests/preview.mjs | 从开发构建生成不同主题和尺寸的检查截图 |

## 目录

- `desktop` 管理主进程、文件服务和安全通信。
- `src` 包含 React 界面、Markdown 渲染、CodeMirror 编辑器和工作区状态。
- `samples` 和 `samples-en` 是首次启动时复制到独立目录的示例文档。应用升级不会覆盖已经存在的笔记目录。
- `scripts` 编译桌面程序、生成图标、整理运行库和许可证。
- `tests` 包含单元测试和端到端测试，测试专用环境变量 INKY_PROFILE 指向独立目录，不改动日常文档库。
- `release` 存放安装程序、免安装程序和压缩包。打包前请关闭正在运行的发行版本。

编辑和阅读使用同一份 Markdown 原文。编辑模式突出光标所在行的语法，其他行弱化部分标记。阅读模式独立渲染，表格等复杂结构的完整排版可在阅读模式查看。

## 开源协议

本项目采用 [MIT License](LICENSE) 开源。
