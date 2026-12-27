[CmdletBinding()]
param([string]$Compiler = $env:ISCC)
$ErrorActionPreference = 'Stop'
# A PowerShell 7 parent may omit the Windows PowerShell module directory.
if ($PSVersionTable.PSEdition -eq 'Desktop') {
    $env:PSModulePath = "$PSHOME\Modules;$env:PSModulePath"
}
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
$version = (Get-Content -Raw -Encoding UTF8 "$root\package.json" | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a numeric release version.' }
$app = Get-Item -LiteralPath "$root\dist\Writing-$version\想要写作.exe"
if ($app.VersionInfo.FileVersion -ne $version) { throw "Expected a Windows build of $version." }
if (!$Compiler) {
    $inno = @("$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe",
              "$([Environment]::GetFolderPath('ProgramFilesX86'))\Inno Setup 6\ISCC.exe")
    $Compiler = $inno | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
}
if (!$Compiler) { $Compiler = (Get-Command ISCC.exe -CommandType Application -ErrorAction Stop).Source }

$cache = New-Item -ItemType Directory -Force -Path "$root\build\setup"
$language = Join-Path $cache.FullName 'ChineseSimplified.isl'
# Inno Setup Chinese Simplified by Kira. Pin the translation used for this installer.
$translation = 'https://raw.githubusercontent.com/kira-96/Inno-Setup-Chinese-Simplified-Translation/1ff90acc4ed4aee82b1cda43253243deee3daed4/ChineseSimplified.isl'
if (!(Test-Path -LiteralPath $language)) {
    Invoke-WebRequest -UseBasicParsing -Uri $translation -OutFile $language -TimeoutSec 60
}
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $language).Hash -ne 'BF0751FA176569C6FAA2F6E17ED2734617BEF325D5CC06EAE030FDD0258EE778') {
    throw "Unexpected translation. Check $language."
}
$bootstrap = Join-Path $cache.FullName 'MicrosoftEdgeWebview2Setup.exe'
if (!(Test-Path -LiteralPath $bootstrap)) {
    Invoke-WebRequest -UseBasicParsing -Uri 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $bootstrap -TimeoutSec 90
}
$sig = Get-AuthenticodeSignature -FilePath $bootstrap
if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '^CN=Microsoft Corporation,') {
    throw 'The Microsoft WebView2 bootstrapper signature could not be verified.'
}
& $Compiler /Q "/DAppVersion=$version" "$PSScriptRoot\iWrite.iss"
if ($LASTEXITCODE) { throw "ISCC failed with exit code $LASTEXITCODE." }
Get-Item -LiteralPath "$root\dist\iWrite-v$version-Windows-x64-Setup.exe" | Select-Object FullName, Length
