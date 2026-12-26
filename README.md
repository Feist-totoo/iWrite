# 想要写作 · iWrite

面向同人文作者和个人写作者的本地写作工具。Windows 和 Android 都可离线写作，通过局域网或 Tailscale 同步书库。支持批量导入 Word 和 TXT，DeepSeek 按需启用。

[下载 v1.7.2](https://github.com/Feist-totoo/iWrite/releases/tag/v1.7.2) · [使用手册](docs/guide.md) · [构建与测试](BUILD.md)

![想要写作的 Windows 编辑器与 Android 续写界面](docs/preview.jpg)

## 下载与升级

| 平台 | 安装 |
| --- | --- |
| [Windows 10 / 11 x64 · EXE 安装版](https://github.com/Feist-totoo/iWrite/releases/download/v1.7.2/iWrite-v1.7.2-Windows-x64-Setup.exe) | 退出旧版，按向导安装。缺少 WebView2 时会提示联网安装。 |
| [Windows 10 / 11 x64 · ZIP 便携版](https://github.com/Feist-totoo/iWrite/releases/download/v1.7.2/iWrite-v1.7.2-Windows-x64.zip) | 解压后运行 `Writing/想要写作.exe`。需要系统 WebView2 运行时。 |
| [Android 9 及以上 · APK](https://github.com/Feist-totoo/iWrite/releases/download/v1.7.2/iWrite-v1.7.2-Android.apk) | 直接覆盖安装。请保留原应用和数据。 |

Windows 两个版本共用当前用户的书库，任选其一。程序及安装包未进行代码签名，Windows 可能提示未知发布者。

> **从旧版升级 Windows**　先在旧版点「TXT → 加密备份 · YM」，单独保管备份口令。新版首次打开旧库时点「迁移并打开」，原加密库保留为 `library.before-txt.ym`。
>
> Windows 会将每章正文保存为 **UTF-8 明文 TXT**，包括从 Android 同步来的章节。能访问 `%LOCALAPPDATA%\YinmoWriter\书稿` 的人可直接阅读。Android 本机书库仍加密保存。

## 1.7.2 更新

- **Windows 存稿**　点「TXT → 打开书稿目录」，按书和卷找到章节。用其他编辑器原位保存后，切回窗口或按 Ctrl+S 读入改动。两边都改过的章节会保留分支。
- **封面**　右键或长按书籍，选择素纸、松墨、暮蓝、陶土四款书名封面。也可从本机选图，拖动裁剪、缩放和旋转后保存。自选图不叠加书名。
- **编辑**　正文上方支持加粗、撤回、恢复、查找和一键排版。连续输入按停顿和句末标点分组撤回。加粗信息随书库同步，TXT 仅保存纯文本。正文中按 Ctrl+B 加粗，Ctrl+Shift+B 切换书架。
- **写作统计**　点击正文右上角字数，按需设定净增字数和分钟目标。手动开启后可暂停、重置、继续或结束，当前进度和最近 30 轮留在本机。累计时长随书库同步。
- **平板键盘**　在正文按 Ctrl+/ 查看快捷键。Ctrl+PgUp 和 Ctrl+PgDn 切章，Ctrl+Shift+D 打开目录，Ctrl+Shift+M 打开角色与素材，Ctrl+Shift+E 查看统计。
- **排版**　更多 → 设置，可调整左右缩进、行距、回车排版和一键排版规则。

## 开始写作

- **新建**　输入书名，自动创建第一卷和第一章。点标题改名，在下方写正文。
- **切书**　写作页按返回进入封面切书页，再按返回回到主书架。拖动正文右侧滑块快速定位长文。
- **目录**　默认收起，点左上角「目录」查看本书卷章。点书名或卷、章旁的「…」编辑简介。选「在文件管理器中打开」，Windows 定位章节原文件，Android 导出明文副本。
- **迁移**　打开「更多 → 导入 → 按目录导入」，选择含 DOC、DOCX、TXT 的文件夹。默认首层目录为书，子目录为卷。核对分章和重复项，确认后写入。原文件不变。
- **同步**　电脑点云朵，选择局域网或 Tailscale 私网，创建同步账号。手机点云朵扫码并输入同步密码。电脑需开着应用。绑定设备会同步整个书库，包含历史和回收站。同章冲突保留分支，可手动合并。
- **备份**　换机或卸载前，点「TXT → 加密备份 · YM」，另存备份口令。TXT、PNG 和 Windows 的 ZIP 备份都是明文。

## DeepSeek 用法与隐私

本机写作、按目录导入和设备同步都不需要 API Key。**使用 DeepSeek 会通过公网发送数据，并按用量计费。** 书库的局域网限制不适用于这些请求。

1. 在 [DeepSeek 开放平台](https://platform.deepseek.com/api_keys) 创建专用密钥。点顶栏聊天气泡 → 钥匙，阅读提示，勾选同意，点「在本机保存」。
2. 在「助手」点「＋ 引用」，或把章节拖入会话。先用一章测试，例如询问「找出这章里前后不一致的时间，列出原句」。核对结果后再保存为素材。
3. 下次提问需要重新引用原稿。近期对话仍可能含有上次的摘录，切换作品时建议新建会话。

| 操作 | 可能发给 DeepSeek 的内容 |
| --- | --- |
| 助手问答 | 消息、近期对话、备忘、引用标识及按需读取的标题和正文。哈希链接只用于定位，无法隐去原文。 |
| 角色聊天 | 该角色的设定、备忘和近期聊天。角色无书库工具权限。主动消息默认关闭，开启后应用在前台时可自动发起付费请求。 |
| 分类建议 | 单独确认后发送勾选文件的相对目录、文件名和序号。文件名也可能含私人信息。 |

密钥由 Windows DPAPI 或 Android Keystore 保护。对话单独加密存于本机，密钥和对话均不随书库同步或导出。能使用已解锁设备的人仍可查看内容。

不要发送保密稿件、他人隐私或密码。点钥匙 →「移除本机密钥并关闭主动消息」可停用功能。怀疑泄露时请到开放平台撤销密钥。删除本地记录无法撤回已发送的数据。

[接口说明](https://api-docs.deepseek.com/zh-cn/) · [计费规则](https://api-docs.deepseek.com/zh-cn/quick_start/pricing) · [服务商隐私政策](https://cdn.deepseek.com/policies/zh-CN/deepseek-privacy-policy.html)
