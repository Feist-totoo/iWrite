# 想要写作 · iWrite

Windows 和 Android 本地写作工具。支持离线编辑、Word / TXT 批量导入、局域网或 Tailscale 增量同步。DeepSeek 助手按需启用。

[版本说明](https://github.com/Feist-totoo/iWrite/releases/tag/v1.8.0) · [使用手册](docs/guide.md) · [构建与测试](BUILD.md)

## 下载 v1.8.0

| 平台 | 下载 | 安装方式 |
| --- | --- | --- |
| Windows 10 / 11 x64 | [EXE 安装版](https://github.com/Feist-totoo/iWrite/releases/download/v1.8.0/iWrite-v1.8.0-Windows-x64-Setup.exe) | 退出旧版后安装。缺少 WebView2 时按提示安装运行时。 |
| Windows 10 / 11 x64 | [ZIP 便携版](https://github.com/Feist-totoo/iWrite/releases/download/v1.8.0/iWrite-v1.8.0-Windows-x64.zip) | 需 WebView2。解压后运行 `Writing/想要写作.exe`。 |
| Android 9 及以上 | [APK](https://github.com/Feist-totoo/iWrite/releases/download/v1.8.0/iWrite-v1.8.0-Android.apk) | 保留原应用，直接覆盖安装。 |

Windows 两个版本共用当前用户的书库。程序和安装包未签名，系统可能提示未知发布者。

> **升级前**　在每台设备分别点「TXT → 加密备份 · YM」，分开保管备份和口令。1.8.0 会迁移书库索引。升级后请勿用旧版打开同一书库。

![Windows 编辑器与 Android 续写界面](docs/preview.jpg)

## 写作与导出

| 功能 | 入口与操作 |
| --- | --- |
| 批量导入 | 更多 → 导入 → 按目录导入。支持 DOC、DOCX、TXT。核对书、卷、章后导入，保留原文件。 |
| 分屏 | 更多 → 分屏，或按 `Ctrl+Shift+L`。可同时编辑两章，或只读对照同章、角色和素材。窄屏上下排列。 |
| 合集 TXT | TXT → 合集 · 合并导出 TXT。跨书选篇、调序，合并为一个文件。保存篇序后可按最新正文再次导出。 |
| 写作统计 | 点正文右上角字数设置本轮目标。长期统计可按作品、周、月、年查看净增和时长，明细从 1.8.0 起在本机记录。 |
| 双色主题 | 更多 → 主题。内置 12 款，可自定义纸色、字色，预览正文对比度。 |

## 设备同步

1. 电脑点云朵，选择局域网或 Tailscale，创建同步账号。手机连接同一网络，点云朵查找电脑或扫码，输入同步密码绑定。
2. 保持电脑唤醒并运行应用。Windows 可开启「关闭窗口时最小化并继续同步」。手机启动或返回前台时尝试同步。同章冲突保留分支，可手动合并。
3. 主账号同步普通书库，含历史与回收站。新共享账号默认无权读写，需在电脑点「书籍权限」授权。旧账号沿用原权限。变更授权后重新绑定，已同步的副本仍会保留。

## 存储与恢复

- Windows 普通章节按书、卷保存为 **UTF-8 明文 TXT**，路径为 `%LOCALAPPDATA%\YinmoWriter\书稿`。从手机同步的普通章节也会写入该目录。Android 本机书库加密保存。
- 「更多 → 设置 → 隐私与私密书籍」可创建独立口令书籍。私密书籍不自动生成 TXT，不参与同步或助手引用。复制为私密书籍后，原稿和旧备份仍在。独立口令无法找回。
- 版本数据加密写入 SQLite。「TXT → 书库空间 → 自动恢复点」可恢复最近 7 个写作日的单本书副本。另保留最多 7 份本机加密备份。换机请手动导出 YM。同步和整库备份上限为 128 MiB。
- 手动导出的 TXT、长图及 Windows 存稿 ZIP 均为明文。

## DeepSeek 用法与隐私

**调用 DeepSeek 会通过公网发送数据并按用量计费。** 离线编辑、常规导入、手动配色和设备同步均无需 API Key。

1. 在 [DeepSeek 开放平台](https://platform.deepseek.com/api_keys) 创建密钥，点「聊天 → 钥匙 → 在本机保存」。
2. 助手通过「＋ 引用」读取本轮授权的书、卷或章。引用标识仅用于定位，工具可能发送标题和正文。可在「隐私与私密书籍」禁止引用指定书籍，或开启逐次预览助手请求。
3. 定制主题时，新建会话输入「设计一款青瓷色纸张、深青色文字的主题」。助手通过内置 MCP 工具 `suggest_theme` 提议配色，无需引用书稿。点「预览配色 → 保存并使用」后生效。

近期消息和备忘可能包含原稿摘录。角色聊天会发送角色设定和对话，开启主动消息可能自动产生费用。分类建议经确认后发送相对路径和文件名。请勿发送保密内容。

密钥由 Windows DPAPI 或 Android Keystore 保护。密钥和本机对话不随书库同步或导出。删除本机记录无法撤回已发请求。密钥泄露时请在开放平台撤销。

[接口说明](https://api-docs.deepseek.com/zh-cn/) · [计费规则](https://api-docs.deepseek.com/zh-cn/quick_start/pricing) · [服务商隐私政策](https://cdn.deepseek.com/policies/zh-CN/deepseek-privacy-policy.html)
