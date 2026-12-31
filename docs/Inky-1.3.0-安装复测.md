# Inky 1.3.0 安装和升级复测

2026-12-30 · Windows x64 · 安装器事务测试、向导检查及独立复测的双语安装和跨版本升级。下列为通过的复测输出。英文首次退出超时写在[交付报告](Inky-1.3.0-交付报告.md)。

~~~text
PASS disk space guard, locked file rollback, interrupted commit recovery and note retention
PASS English wizard prompt and Welcome to Inky
PASS Open with initially off
PASS 中文(简体) wizard prompt and 欢迎安装 Inky
PASS 打开方式 initially off
PASS Open With enabled=False, both Markdown extensions, unchanged defaults
PASS en installation, locale, version, Start menu shortcut
PASS Open With enabled=True, both Markdown extensions, unchanged defaults
PASS Open With enabled=True, both Markdown extensions, unchanged defaults
PASS Open With enabled=False, both Markdown extensions, unchanged defaults
PASS English sample library, menus and narrow preferences
PASS switching language while editing, cursor position, persistence, duplicate names and conflicts
PASS legacy library, favorites, appearance and unchanged original preferences
PASS Open With enabled=False, both Markdown extensions, unchanged defaults
PASS en uninstall and retention of user-created Markdown
PASS zh-CN installation, locale, version, Start menu shortcut
PASS Open With enabled=False, both Markdown extensions, unchanged defaults
PASS 主题字号与配色、离线字体、字数统计、侧栏快捷键
PASS 图文阅读、大纲、文内查找、任务勾选和 Ctrl+S
PASS 导出 PDF
PASS 相对链接、代码高亮、双击编辑、纯源码切换
PASS 空文件夹、新建目录和文件、中文编辑、自动保存和编辑中查找
PASS 本地图片插入、粘贴 PNG、行内图片预览、模式切换后撤销
PASS 收藏、重命名、正文搜索、确认删除和恢复
PASS 并发修改保留原文件，未保存内容另存
PASS 单文件打开、外部变更重载、关闭保存、重启后主题和文档恢复
PASS 保存目录被移走后保留内容、另存新位置、拒绝同名覆盖
ALL PASSED Windows 发行包
PASS Open With enabled=False, both Markdown extensions, unchanged defaults
PASS zh-CN uninstall and retention of user-created Markdown
PASS Open With enabled=False, both Markdown extensions, unchanged defaults
PASS old installed version, profile, note and attachment
PASS Open With enabled=False, both Markdown extensions, unchanged defaults
PASS rollback installed version, profile, note and attachment
PASS 1.1.0 failed upgrade rolled back all files, registration, notes and profile
Confirmed previous app file is unlocked
PASS Open With enabled=True, both Markdown extensions, unchanged defaults
PASS new installed version, profile, note and attachment
PASS silent downgrade to an older version blocked
PASS Open With enabled=False, both Markdown extensions, unchanged defaults
PASS reinstall installed version, profile, note and attachment
PASS 1.1.0 -> 1.3.0 upgrade, recovery and reinstallation with preserved profile
PASS old installed version, profile, note and attachment
PASS Open With enabled=False, both Markdown extensions, unchanged defaults
PASS rollback installed version, profile, note and attachment
PASS 1.2.0 failed upgrade rolled back all files, registration, notes and profile
Confirmed previous app file is unlocked
PASS Open With enabled=True, both Markdown extensions, unchanged defaults
PASS new installed version, profile, note and attachment
PASS silent downgrade to an older version blocked
PASS Open With enabled=False, both Markdown extensions, unchanged defaults
PASS reinstall installed version, profile, note and attachment
PASS 1.2.0 -> 1.3.0 upgrade, recovery and reinstallation with preserved profile
~~~
