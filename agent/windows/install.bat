@echo off
REM ===================================================================
REM  WeCRM Agent (WeAGENT) - Windows service installer (Windows 10)
REM  Run as Administrator!
REM  Usage: install.bat [serverUrl] [contactId] - params skip prompts
REM  Requires WeAGENT.exe (build it with build-exe.bat) in this folder.
REM  No Python needed on the target PC.
REM ===================================================================
echo ==========================================
echo  WeAGENT - WeCRM Agent installer (portable exe)
echo  Run as Administrator!
echo ==========================================
echo.

net session >nul 2>&1
if errorlevel 1 goto need_admin
goto setup

:need_admin
echo [ERROR] Administrator rights required.
echo Right click install.bat - Run as administrator.
pause
exit /b 1

:setup
set "SERVER=%~1"
set "CONTACT=%~2"
set "TARGET=%ProgramFiles%\WeAGENT"

if "%SERVER%"=="" set /p "SERVER=WeCRM server URL [https://welans.cc]: "
if "%SERVER%"=="" set "SERVER=https://welans.cc"

if "%CONTACT%"=="" set /p "CONTACT=Contact ID from client card, format 000-000-000: "
echo %CONTACT%|findstr /r "^[0-9][0-9][0-9]-[0-9][0-9][0-9]-[0-9][0-9][0-9]$" >nul
if errorlevel 1 goto bad_id

if not exist "%~dp0WeAGENT.exe" goto no_exe

echo.
echo Server:   %SERVER%
echo Contact:  %CONTACT%
echo Target:   %TARGET%
echo.

echo [1/6] Removing old WecrmAgent service (if present)...
sc query WecrmAgent >nul 2>&1
if not errorlevel 1 (
    if exist "%TARGET%\WeAGENT.exe" "%TARGET%\WeAGENT.exe" stop >nul 2>&1
    if exist "%TARGET%\WeAGENT.exe" "%TARGET%\WeAGENT.exe" remove >nul 2>&1
    timeout /t 3 /nobreak >nul
)

echo [2/6] Copying WeAGENT.exe to %TARGET%...
if not exist "%TARGET%" mkdir "%TARGET%"
copy /y "%~dp0WeAGENT.exe" "%TARGET%\WeAGENT.exe" >nul
if errorlevel 1 goto fail

echo [3/6] Writing config to registry...
reg add "HKLM\SOFTWARE\WeCRM\Agent" /v ServerUrl /t REG_SZ /d "%SERVER%" /f >nul
if errorlevel 1 goto fail
reg add "HKLM\SOFTWARE\WeCRM\Agent" /v ContactKey /t REG_SZ /d "%CONTACT%" /f >nul
if errorlevel 1 goto fail
echo Desktop shortcut created.
set "SHORTCUT=%PUBLIC%\Desktop\WeLANS Tech Support.url"
> "%SHORTCUT%" echo [InternetShortcut]
>> "%SHORTCUT%" echo URL=%SERVER%
>> "%SHORTCUT%" echo IconFile=%SERVER%/favicon.ico
>> "%SHORTCUT%" echo IconIndex=0

echo [4/6] Installing WecrmAgent service...
cd /d "%TARGET%"
"%TARGET%\WeAGENT.exe" install
if errorlevel 1 goto fail

echo [5/6] Auto-restart on failure + autostart...
sc failure WecrmAgent reset= 0 actions= restart/5000/restart/10000/restart/30000
sc config WecrmAgent start= auto
sc description WecrmAgent "Reports computer and system information to WeCRM"
"%TARGET%\WeAGENT.exe" start
if errorlevel 1 goto svc_fail

echo [6/6] Sending first test report...
"%TARGET%\WeAGENT.exe" debug
if errorlevel 1 goto svc_fail

echo.
echo ==========================================
echo  Done! Service WecrmAgent is running.
echo  Desktop shortcut created.
echo  Check the Devices tab on contact %CONTACT%
echo  in CRM in about a minute.
echo ==========================================
pause
exit /b 0

:svc_fail
echo.
echo [ERROR] Service was installed but did not start or report.
echo Diagnostics:
echo   1) sc query WecrmAgent
echo   2) "%TARGET%\WeAGENT.exe" debug   (shows the exact error)
echo   3) Event Viewer - Windows Logs - Application
echo   4) Log: C:\ProgramData\WeCRM\agent.log
pause
exit /b 1

:bad_id
echo [ERROR] Contact ID must look like 000-000-000
pause
exit /b 1

:no_exe
echo [ERROR] WeAGENT.exe not found next to install.bat.
echo Build it on the build machine: build-exe.bat (needs Python).
echo Then copy dist\WeAGENT.exe here and run install.bat again.
pause
exit /b 1

:fail
echo [ERROR] Installation failed. See messages above.
pause
exit /b 1
