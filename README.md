# Token 活动档案 · Windows 本地版

在自己的电脑查看 Codex 本地会话的 Token、项目、模型和用量趋势。无需提供账户密码或 API 密钥。本站不读取云端账号汇总，价格表沿用 2026-12-13 版本，仅供 API 等价估算，不能用来核对订阅账单。

## 首次运行

1. Windows 10/11，Windows PowerShell 5.1、[Node.js 24](https://nodejs.org/) 和近期 Chrome 或 Edge。压缩归档还需 [Python 3.14](https://www.python.org/downloads/) 的标准库 compression.zstd。确保终端能运行 node -v 和 python -I -c "from compression import zstd"。无需 npm、pip 或管理员权限。
2. 将 Release ZIP 完整解压到本机可写、非同步、非共享的文件夹。不要在压缩包内直接运行。
3. 双击 **Demo.cmd** 可先试用。它生成 14 天合成日志，在独立的 .demo 目录采集并打开标有「合成示例」的页面。示例 JSON 在 .demo/example.json。勿在该目录存放自己的文件。
4. 在有 Codex 会话的 Windows 用户下双击 **Start.cmd**。每次运行会读取当前用户主目录的 .codex/sessions 和 .codex/archived_sessions，刷新后用默认浏览器打开。无需启动服务器或注册计划任务。直接打开 workbuddysite/index.html 只看上次快照。
5. 在「导出与设置」录入会费和订阅周期，默认仅按自然月参考。浏览器本地存储优先。可在首次使用前把 workbuddysite/user-config.example.js 复制成同目录 user-config.js 并修改初始值。不要填任何密钥。

## 数据边界和排错

- 按上海时间重扫近 14 天。首次运行只建立当前日和有可确认用量的历史日。未知不等于零。迟到记录须通过完整性、分组一致性和不减少检查。窗口外的缺失或其他设备的用量无法自动补齐。
- 缺日志目录、损坏或截断的 zstd 帧、无法解析的记录会导致更新失败。检查窗口报错、Python 版本、磁盘空间和文件权限，修复后再运行。首次失败可先运行 Demo.cmd。已有快照可能已过期，注意页面时间。
- 本机保存 private-data（含项目名和每日首份存档）、daily-data（汇总及状态）、workbuddysite/snapshot.js（含明细）、user-config.js 和 .cache（索引及临时解压文件）。意外中断可能留下临时日志。退出采集后可移除 .cache。不要公开服务目录、上传运行后的文件夹或发送完整导出。摘要和分享图片仍有统计信息。
- 汇率功能会向 Frankfurter 请求 USD/CNY 参考汇率，包含日期和币种，服务端可见网络地址。离线仍可看本地数据。采集器不上传日志、不调用模型。
- 升级时关闭旧版，保留原目录。解压到新文件夹，先复制原 private-data、daily-data 与可选的 workbuddysite/user-config.js，再运行 Start.cmd。不要混用不同用户的目录。浏览器设置随文件位置或浏览器变化可能需要重新录入。核对累计和日期后再停用旧版。

## 开发与发布

真实入口在 workbuddysite。sites/token-activity-ledger/tools 为采集和加锁更新脚本，dist 中的 ledger.js 用于采集，其余文件仅供旧版导入回归测试。请同时维护两份 ledger。使用 Node.js 24、Python 3.14 和 Chrome 运行以下命令。非默认 Chrome 路径请设置 CHROME_PATH，缺少 Chrome 时浏览器测试会跳过。

    node --test "sites/token-activity-ledger/tests/*.test.cjs"

只从审核过的干净标签生成发行包，勿直接压缩工作区。

    git archive --format=zip --prefix=token-activity-ledger/ -o ../token-activity-ledger-v1.0.0.zip v1.0.0

## 使用范围

仅供获得仓库访问授权的使用者下载到本人电脑本地运行。未授予公开再分发许可。第三方运行环境与素材说明见 NOTICE.md。
