@echo off
REM ===================================================================
REM  WeCRM Agent (WeAGENT) - service removal. Run as Administrator!
REM  No Python needed: uses the installed WeAGENT.exe.
REM ===================================================================
echo WeCRM Agent - service removal
net session >nul 2>&1
if errorlevel 1 goto need_admin

set "TARGET=%ProgramFiles%\WeAGENT"

echo Stopping service...
if exist "%TARGET%\WeAGENT.exe" "%TARGET%\WeAGENT.exe" stop >nul 2>&1
timeout /t 3 /nobreak >nul

echo Removing service...
if exist "%TARGET%\WeAGENT.exe" (
    cd /d "%TARGET%"
    "%TARGET%\WeAGENT.exe" remove
) else (
    sc delete WecrmAgent >nul 2>&1
)

echo Removing files...
if exist "%TARGET%" rmdir /s /q "%TARGET%"
del /q "%PUBLIC%\Desktop\WeLANS Tech Support.url" >nul 2>&1

echo Service removed. Registry config HKLM\SOFTWARE\WeCRM\Agent is kept.
pause
exit /b 0

:need_admin
echo Run uninstall.bat as Administrator.
pause
exit /b 1
