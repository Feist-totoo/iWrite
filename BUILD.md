# 本机构建和验证

Windows 桌面端已迁移至 **Rust + 原生 WebView2**（`desktop-wv2/`），直接复用 Windows 10/11 系统常驻 Evergreen WebView2 Runtime，单文件绿色便携输出（约 1.5 MB），并内置原生 WinRT Windows Hello 验证与旧版 Electron `safeStorage`（OSCrypt `v10`）书库无缝兼容解密。

## 环境依赖

- **Windows 桌面端**：Windows 10/11 x64、Rust 工具链（`stable-x86_64-pc-windows-msvc`）与 Visual Studio C++ 构建工具、Node 22+（用于测试与打包编排）、Python 3（用于 ZIP 归档校验）。
- **Android 端**：JDK 17、Android SDK 35 与 Build Tools 35.0.0。Android 模块与 Windows 共用 `web/` 目录。

## 快速构建与打包

```powershell
npm ci
node tools/vendor.cjs
npm test
cargo test --manifest-path desktop-wv2/Cargo.toml
npm run pack
python tools/archive.py
```

打包完成后生成：
- 便携程序：`dist\Writing\想要写作.exe`（单文件原生可执行程序，前端资源编译期内嵌）与 `dist\Writing\使用说明.md`
- 发布压缩包：`dist\Writing-Windows-x64.zip`

## Windows 安装包和便携包

安装 Inno Setup 6.5 或更高的 6.x 版本。非默认路径可用环境变量 `ISCC` 指向 `ISCC.exe`。运行 `npm run pack:windows` 生成同一版本的两个成品。

- `dist/iWrite-v<版本>-Windows-x64-Setup.exe` 是简体中文安装向导，按当前用户安装，默认位置为 `%LOCALAPPDATA%\Programs\iWrite`。安装和卸载均保留 `%LOCALAPPDATA%\YinmoWriter` 中的书库。
- `dist/iWrite-v<版本>-Windows-x64.zip` 是便携包，解压后直接运行里面的「想要写作.exe」。

首次构建时，脚本下载并核验简体中文语言文件和微软签名的 [WebView2 引导程序](https://learn.microsoft.com/microsoft-edge/webview2/concepts/distribution)，缓存到 `build/setup`。安装时若已检测到运行时则跳过，缺少时经用户确认后联网安装。

在已安装 WebView2、尚未安装「想要写作」的 Windows 测试账户运行 `npm run test:installer`。它用临时目录和独立测试书库检查安装、启动、写稿、覆盖安装、卸载、注册项移除和便携版重开。已存在正式安装记录时测试会退出。

## 自动化端到端验收

WebView2 宿主在未设置测试环境变量时默认关闭调试端口；端到端测试脚本通过 `YINMO_CDP_PORT` 自动拉起临时 CDP 调试端口并复用 Playwright 进行全量校验：

```powershell
node tools/desktop-check.cjs "$PWD\dist\Writing\想要写作.exe"
node tools/shelf-check.cjs "$PWD\dist\Writing\想要写作.exe"
node tools/migrate-v10-check.cjs "$PWD\dist\Writing\想要写作.exe"
node tools/context-check.cjs "$PWD\dist\Writing\想要写作.exe"
node tools/txt-check.cjs "<旧版加密书库程序路径>" "$PWD\dist\Writing\想要写作.exe"
```

## Android 构建

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\android.ps1
```

首次构建会生成仅供本地安装升级使用的签名文件及其随机口令，保存在 `%LOCALAPPDATA%\YinmoBuildKeys`，未打包到源代码。请私下备份该目录。升级 Android 时保留应用 ID 和签名并提高 `versionCode`。Windows 使用便携可执行文件，未购买或附加代码签名证书。

## 其他专项校验

- `node tools/word-fixtures.cjs` 创建含中文的 DOC 和 DOCX 测试样本并验证 DOC 提取。
- `node tools/check-word.cjs "文档目录"` 依赖本地 Python 3 和 Chrome，验证批量 Word 导入与加密重开。
- `npm test` 测试口令、篡改检测、回环 TCP 连接、并行版本和账号变更相关的消息认证。
- `node tools/loopback-fixture.cjs` 与 `node tools/loopback-check.cjs` 用于在无 Tailscale 环境下验证跨端回环双向同步和冲突合并。

## 1.8.0 存稿迁移、主题、分屏和写作目标

以下命令生成带版本号的独立目录、ZIP 和安装包。在临时书库中检查 1.7.2 升级、双栏写入、合集 TXT、统计、配色、私密书籍及数据库损坏后的独立备份恢复。迁移用例需提前准备旧版可执行程序。

```powershell
npm run pack:windows
npm run test:installer
$exe = "$PWD\dist\Writing-1.8.0\想要写作.exe"
node tools/studio-check.cjs "$PWD\dist\Writing-1.7.2\想要写作.exe" $exe
node tools/txt-check.cjs "1.7.1 原版 EXE 的完整路径" $exe
node tools/browse-check.cjs $exe
node tools/editor-check.cjs $exe
node tools/practice-check.cjs $exe
```

构建 Android 后，可用 Chrome 加载 APK 里的前端资源，模拟原生接口，检查触控、横竖屏、分屏、键盘与写作记录。原生接口仍需在设备或模拟器上验证。

```powershell
node tools/apk-editor-check.cjs dist/iWrite-v1.8.0-Android.apk
node tools/practice-check.cjs dist/iWrite-v1.8.0-Android.apk
```

## 聊天、主题与导入验证

使用隔离的测试书库。先生成含表格的 DOCX 和旧版 DOC 样本，再运行 WebView2 集成测试。测试在进程内模拟模型返回，检查逐次请求预览、MCP 工具调用与主题确认，不需要个人 API Key。

```powershell
npm test
node tools/word-fixtures.cjs
node tools/chat-upgrade.cjs "旧版 EXE 路径" "新版 EXE 路径"
node tools/chat-check.cjs "完整的测试 EXE 路径"
node tools/desktop-check.cjs "完整的测试 EXE 路径"
node tools/shelf-check.cjs "完整的测试 EXE 路径"
node tools/zip-check.cjs "完整的测试 EXE 路径"
```

Android 在空白模拟器安装 debug 构建，转发 WebView 调试端口到本机 19873，先执行 `node tools/android-check.cjs editor`。运行 `node tools/chat-android.cjs initial`，重启后重新转发到新进程，执行 `node tools/chat-android.cjs restart`。将上面两个测试文档放进“测试/故事/第一卷”，运行 `node tools/chat-android.cjs pick`，在系统选择器授予“测试”目录，运行 `node tools/chat-android.cjs verify`。仅在测试模拟器运行，验证后移除端口转发。
