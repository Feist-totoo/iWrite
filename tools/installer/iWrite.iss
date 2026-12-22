#ifndef AppVersion
  #error Use tools\installer\build.ps1
#endif
#define Product "想要写作"
#define ExeName Product + ".exe"
#define AppSource "..\..\dist\Writing-" + AppVersion + "\" + ExeName
#define Assets "..\..\build\setup\"

[Setup]
AppId={{CB979E64-CB61-4E37-9D52-2D83E0EBB902}
AppName={#Product}
AppVersion={#AppVersion}
AppVerName={#Product} {#AppVersion}
AppPublisher=Feist-totoo
AppPublisherURL=https://github.com/Feist-totoo/iWrite
AppSupportURL=https://github.com/Feist-totoo/iWrite/issues
VersionInfoVersion={#AppVersion}.0
VersionInfoProductName={#Product}
VersionInfoDescription={#Product} 安装程序
VersionInfoCompany=Feist-totoo
MinVersion=10.0
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\iWrite
DefaultGroupName={#Product}
DisableDirPage=no
DisableProgramGroupPage=yes
AllowNoIcons=yes
DisableReadyPage=yes
DisableWelcomePage=yes
WizardStyle=modern
SetupIconFile=..\..\desktop-wv2\resources\app.ico
UninstallDisplayName={#Product}
UninstallDisplayIcon={app}\{#ExeName}
OutputDir=..\..\dist
OutputBaseFilename=iWrite-v{#AppVersion}-Windows-x64-Setup
Compression=lzma2/max
SolidCompression=yes
CloseApplications=yes
RestartApplications=no
ChangesAssociations=no
SetupLogging=no

[Languages]
Name: "zhcn"; MessagesFile: "{#Assets}ChineseSimplified.isl"

[Messages]
SetupWindowTitle=%1 安装向导
SelectDirLabel3=将 [name/ver] 安装到当前 Windows 账户。
SelectDirBrowseLabel=书库与程序分开保存。升级或卸载程序会保留原有书稿。%n要更换安装位置，请点击「浏览」。
SelectTasksDesc=快捷方式
SelectTasksLabel2=安装完成后，可从开始菜单打开「想要写作」。
FinishedLabel=已安装 [name/ver]。下次可以从开始菜单打开。
ConfirmUninstall=确定卸载 %1 吗？书库和备份将保留在本机。
UninstalledAll=已卸载 %1。书库和备份仍保存在本机。

[Tasks]
Name: "desktopicon"; Description: "在桌面创建快捷方式"; Flags: unchecked

[Files]
Source: "{#Assets}MicrosoftEdgeWebview2Setup.exe"; Flags: dontcopy
Source: "{#AppSource}"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#Product}"; Filename: "{app}\{#ExeName}"; WorkingDir: "{app}"
Name: "{userdesktop}\{#Product}"; Filename: "{app}\{#ExeName}"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#ExeName}"; Description: "启动「想要写作」"; WorkingDir: "{app}"; Flags: nowait postinstall skipifsilent

[Code]
function HasRuntime(Root: Integer): Boolean;
var
  Version: String;
begin
  Result := RegQueryStringValue(Root,
    'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version)
    and (Version <> '') and (Version <> '0.0.0.0');
end;

function RuntimeReady: Boolean;
begin
  Result := HasRuntime(HKLM32) or HasRuntime(HKCU32);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  Result := '';
  if RuntimeReady then Exit;
  Result := '需要 Microsoft Edge WebView2 运行时。请联网安装该组件，再重试。';
  if SuppressibleMsgBox('这台电脑缺少 WebView2 运行时，写作界面需要这个组件。' + #13#10 +
    '要从微软联网下载并安装吗？', mbConfirmation, MB_YESNO, IDNO) <> IDYES then Exit;
  WizardForm.PreparingLabel.Caption := '正在安装 Microsoft Edge WebView2 运行时…';
  ExtractTemporaryFile('MicrosoftEdgeWebview2Setup.exe');
  if Exec(ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe'), '/silent /install', '',
          SW_HIDE, ewWaitUntilTerminated, Code) and RuntimeReady then
    Result := ''
  else
    Log(Format('WebView2 setup failed, code %d', [Code]));
end;
