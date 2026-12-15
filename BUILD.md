# 本机构建和验证

Windows Hello 原生模块依赖 Visual Studio C++ x64 工具及 Windows 11 SDK。打包时自动重新编译。开发运行前需执行 npm run hello。

使用 Windows x64、Node 24、JDK 17、Android SDK 35 与 Build Tools 35.0.0。Android 模块与 Windows 共用 web 目录。运行目录为本文件所在目录。

```powershell
npm ci
npm run hello
node node_modules/electron/install.js
node tools/vendor.cjs
npm test
npm run start
```

关闭开发窗口后运行以下命令。Android 构建读取 JAVA_HOME 和 ANDROID_HOME，优先使用已经缓存的 JDK 17。

```powershell
npm run pack
node tools/desktop-check.cjs "$PWD\dist\Writing\想要写作.exe"
node tools/shelf-check.cjs "$PWD\dist\Writing\想要写作.exe"
python tools/archive.py
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\android.ps1
```

首次构建会生成仅供本地安装升级使用的签名文件及其随机口令，保存在 `%LOCALAPPDATA%\YinmoBuildKeys`，未打包到源代码。请私下备份该目录。升级 Android 时保留应用 ID 和签名并提高 versionCode。Windows 使用便携目录，未购买或附加代码签名证书。

- `node tools/word-fixtures.cjs` 创建含中文的 DOC 和 DOCX 测试样本并验证 DOC 提取。
- `node tools/check-word.cjs "文档目录"` 依赖本地 Python 3 和 Chrome。文件仅在本机处理，按 XML 正文文字比对忽略空白的摘要，再测试批量导入和加密重开。输出仅含汇总结果与失败序号。
- `npm test` 测试口令、篡改检测、回环 TCP 连接、并行版本和账号变更相关的消息认证。
- 旧版迁移验证使用 `node tools/upgrade-check.cjs`，需保留 dist/Yinmo 中的 1.0 程序。
- Android 模拟器验收使用独立 debug 应用，`tools/android-check.cjs` 连接该应用的 WebView 测试端口 19873。正式 APK 关闭该调试接口。
- `node tools/loopback-fixture.cjs` 在 test-results 下创建独立本地联调副本，仅用于无 Tailscale 时的回环测试。以 Gradle 在该副本的 android 目录内构建 debug，安装至空白模拟器。用 adb reverse 将设备 TCP 47231 映射至本机同一端口，用 adb forward 将 19874 映射到该测试应用的 WebView 调试端口，打开应用后运行 `node tools/loopback-check.cjs`。该检查覆盖跨端账号登录、双向同步和冲突处理，无法验证实际 Tailscale 路由与访问授权。交付只使用正式 dist 目录中的构建。
