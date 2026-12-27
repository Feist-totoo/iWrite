param([switch]$Offline)
$ErrorActionPreference='Stop'
Set-Location "$PSScriptRoot\..\android"
if(!$env:ANDROID_HOME){ $env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk" }
$jdkPath="$env:USERPROFILE\.gradle\jdks\eclipse_adoptium-17-amd64-windows.2"
if(Test-Path "$jdkPath\bin\java.exe"){ $env:JAVA_HOME=$jdkPath }
$env:YINMO_SIGNING="$env:LOCALAPPDATA\YinmoBuildKeys"
if(!(Test-Path "$env:YINMO_SIGNING\yinmo.p12")){
  New-Item -ItemType Directory -Force -Path $env:YINMO_SIGNING | Out-Null
  $bytes=New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  [IO.File]::WriteAllText("$env:YINMO_SIGNING\signing.txt",[Convert]::ToBase64String($bytes))
  & "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -storetype PKCS12 -keystore "$env:YINMO_SIGNING\yinmo.p12" -storepass:file "$env:YINMO_SIGNING\signing.txt" -alias yinmo -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=Yinmo Local'
  if($LASTEXITCODE){throw 'keytool failed'}
}
$flags=@(':app:assembleRelease','--console=plain')
if($Offline){$flags+='--offline'}
& .\gradlew.bat @flags
if($LASTEXITCODE){throw 'Gradle build failed'}
New-Item -ItemType Directory -Force -Path ..\dist | Out-Null
Copy-Item -LiteralPath app\build\outputs\apk\release\app-release.apk -Destination ..\dist\Writing-Android.apk
if ($PSVersionTable.PSEdition -eq 'Desktop') { $env:PSModulePath = "$PSHOME\Modules;$env:PSModulePath" }
$version = (Get-Content -LiteralPath ..\package.json -Raw -Encoding UTF8 | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a numeric release version.' }
Copy-Item -LiteralPath ..\dist\Writing-Android.apk -Destination "..\dist\iWrite-v$version-Android.apk"
