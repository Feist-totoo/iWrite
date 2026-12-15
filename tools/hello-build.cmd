@echo off
setlocal
cd /d "%~dp0.."
for /f "usebackq delims=" %%i in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VS=%%i"
if not defined VS exit /b 2
call "%VS%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
if not exist build mkdir build
cl /nologo /LD /EHsc /std:c++20 /O2 /MT /utf-8 /I node_modules\node-api-headers\include desktop\hello.cpp /Fo:build\hello.obj /link /OUT:build\hello.node /IMPLIB:build\hello.lib windowsapp.lib user32.lib