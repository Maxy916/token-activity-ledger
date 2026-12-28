# Token 活动档案 · Windows 本地版

想知道今天用了多少 Token、哪个项目用得最多，或者换一种模型大概会花多少钱？这个工具把电脑上的 Codex 会话日志整理成一份可以用浏览器打开的本地档案。

**[直接下载 Windows 版 ZIP](https://github.com/Maxy916/token-activity-ledger/releases/download/v1.0.0/token-activity-ledger-v1.0.0.zip)**　·　[查看版本说明](https://github.com/Maxy916/token-activity-ledger/releases/tag/v1.0.0)

无需登录 GitHub、安装 Git 或填写 API 密钥。运行前请准备 Node.js 24。读取压缩日志还需要 Python 3.14。

## 第一次使用

1. **准备环境。** 在 Windows 10 / 11 上安装 [Node.js 24](https://nodejs.org/en/download)。要看自己的记录，建议同时安装 [Python 3.14](https://www.python.org/downloads/windows/)，确保命令行能找到 Python。使用系统自带的 Windows PowerShell 和新版 Edge 或 Chrome 即可，无需运行 npm 或 pip。
2. **完整解压。** 下载后右键 ZIP，选择“全部解压”，放到自己能写入、不会自动同步或共享的文件夹。打开里面的 `token-activity-ledger` 文件夹。
3. **按用途双击一个文件。** Windows 隐藏扩展名时，文件名可能只显示为 `Demo` 和 `Start`。

| 想做什么 | 双击哪个文件 | 打开后会看到什么 |
| --- | --- | --- |
| 先体验，没有 Codex 日志也能用 | **Demo.cmd** | 右上角标有“合成示例”的看板，包含 14 天模拟记录。示例保存在独立的 `.demo` 目录 |
| 看自己电脑上的使用情况 | **Start.cmd** | 等采集完成后浏览器自动打开。进入总览，检查采集时间，再点“查看最近记录”查看最新一天 |
| 只看上次保存的结果 | `workbuddysite/index.html` | 读取已有快照。第一次使用请先运行 Start.cmd |

**以后想更新数据，重新双击 Start.cmd。** 刷新浏览器只会重新显示已保存的数据。桌面端可以跳过开场，直接进入档案。

![总览截图，全部数据由 Demo.cmd 合成](docs/overview.png)

## 可以用它看什么

| 你关心的问题 | 打开栏目 | 操作与读法 |
| --- | --- | --- |
| 哪几天用得多？ | 总览、今日档案、使用统计 | 切换 7 天、30 天、90 天或本年，点选日期看分项。任务运行时间会合并重叠区间，不能当作本人工作时长 |
| 哪个项目消耗最多？ | 项目活动 | 选择统计期间，比较不同项目的 Token 和运行时长。项目按工作目录末级名称归类，同名目录可能合并 |
| 输入、缓存、输出各占多少？ | 模型用量 | 按模型和档位看明细，查清用量构成 |
| 换个模型大概要花多少？ | 费用换算、计价过程、官方单价 | 选择目标模型，或调整模型配比。混合估算按记录中的模型计算，换算值按指定模型重算。内置价格表日期为 2026-12-13，结果仅供比较，不能当作实际账单 |
| 怎样按自己的订阅期统计？ | 导出与设置、重置时间 | 录入起止日期和会费。未设置时按自然月参考，无法读取账号实际限额或重置时间。“会员折现率”显示 Luna 等价估值除以会费的倍数 |
| 怎样保存或分享？ | 个人资料、导出与设置 | 查看资料卡，导出 JSON、CSV 或摘要 PNG。完整导出可能含项目名。分享前先检查摘要中的数字 |

## 为什么和账号显示不同？

只统计当前 Windows 用户主目录下 `.codex/sessions` 和 `.codex/archived_sessions` 里的本机可见日志，按上海时间归日。没有写入这些目录的网页聊天、其他电脑上的用量无法统计。

每次启动重扫最近 14 天，已保存的历史会保留。迟到记录需要通过完整性、分组一致性和分项不减少检查。超过窗口的缺失记录无法保证补回。**“—”表示暂无覆盖，不能按 0 理解。** 当天的记录可能还在增加。

## 遇到问题

| 现象 | 处理方法 |
| --- | --- |
| 双击后提示找不到 Node.js | 安装 Node.js 24 后重新打开终端，执行 `node -v`，确认显示 v24，再双击脚本 |
| Demo 正常，Start 失败 | 如果看到 PowerShell EPERM，表示系统拒绝启动 PowerShell，请检查应用执行权限或联系管理员。确认用当前 Windows 用户运行过 Codex，并检查上面的会话目录。若有 `.jsonl.zst`，运行 `python -I -c "from compression import zstd"`，正常时没有输出 |
| 提示采集失败或历史冲突 | 先看启动窗口提示和日期。检查磁盘空间、写入权限和日志是否完整。失败时可能显示旧快照，有冲突的历史会保留。不要删除旧存档来消除提示 |
| 页面仍显示“合成示例” | 关闭示例页，回到解压目录运行 Start.cmd。示例不会自动导入个人档案 |
| 换浏览器或换位置后设置丢失 | 设置优先保存在浏览器本地。可重新录入，或在首次打开前复制 `workbuddysite/user-config.example.js` 为同目录的 `user-config.js`，填写初始值 |

## 隐私与升级

采集在本机完成，不上传会话日志，不调用模型。汇率功能向 Frankfurter 查询美元兑人民币的参考汇率，请求包含日期和币种，离线也能查看本地统计。

**不要把运行后的整个目录发给别人。** `private-data` 含项目明细和每日首份存档，`daily-data` 含汇总和状态，`workbuddysite/snapshot.js` 含快照，`.cache` 在意外中断后可能留有临时解压日志。给朋友分享工具请发上方下载链接。

升级时先关闭程序并保留旧目录。把新版解压到新目录，将旧版的 `private-data`、`daily-data` 和可选的 `workbuddysite/user-config.js` 复制到对应位置。运行 Start.cmd，核对日期和累计用量。不同用户的数据请分开保存。

## 开发与发布

网页入口在 `workbuddysite/index.html`。sites/token-activity-ledger/tools 为采集和加锁更新脚本，dist 中的 ledger.js 用于采集，其余文件仅供旧版导入回归测试。请同时维护两份 ledger。使用 Node.js 24、Python 3.14 和 Chrome 运行以下命令。非默认 Chrome 路径请设置 CHROME_PATH，缺少 Chrome 时浏览器测试会跳过。

    node --test "sites/token-activity-ledger/tests/*.test.cjs"

只从审核过的干净标签生成发行包，勿直接压缩工作区。

    git archive --format=zip --prefix=token-activity-ledger/ -o ../token-activity-ledger-v1.0.0.zip v1.0.0

## 使用范围

任何人均可免登录下载并在自己的电脑上运行。未授予公开再分发许可。第三方运行环境与素材说明见 NOTICE.md。
