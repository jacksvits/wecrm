@echo off
REM ===================================================================
REM  WeAGENT - build WeAGENT.exe (PyInstaller onefile)
REM  Run on the BUILD machine (needs Python 3.9+ and pip).
REM  Result: dist\WeAGENT.exe - copy it next to install.bat on target PCs.
REM ===================================================================
echo ==========================================
echo  WeAGENT build (PyInstaller onefile)
echo ==========================================
echo.

set "PY=python"
where python >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python not found in PATH. Install Python 3.9+ on this build machine.
    exit /b 1
)

echo [1/4] Installing build dependencies...
"%PY%" -m pip install --upgrade pip
if errorlevel 1 goto fail
"%PY%" -m pip install --upgrade -r "%~dp0requirements.txt"
if errorlevel 1 goto fail

echo [2/4] Cleaning previous build...
cd /d "%~dp0"
if exist build rmdir /s /q build
if exist dist rmdir /s /q dist
if exist WeAGENT.spec del /q WeAGENT.spec

echo [3/4] Running PyInstaller...
"%PY%" -m PyInstaller --noconfirm --clean --onefile --console --name WeAGENT ^
    --hidden-import=pywintypes --hidden-import=pythoncom --hidden-import=win32timezone --hidden-import=servicemanager ^
    --collect-submodules=win32com ^
    agent.py
if errorlevel 1 goto fail

echo [4/4] Verifying result...
if not exist "dist\WeAGENT.exe" goto fail
echo.
echo ==========================================
echo  Build OK: dist\WeAGENT.exe
echo  Copy WeAGENT.exe next to install.bat on the target PC.
echo ==========================================
exit /b 0

:fail
echo.
echo [ERROR] Build failed. See messages above.
exit /b 1
