@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"
title TableHub FirstPOS Sync Installer

echo ============================================================
echo  TableHub FirstPOS Auto Sync - Windows Task Scheduler Setup
echo ============================================================

echo.
echo [1/4] Checking Python...
set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY (
  where python >nul 2>nul && set "PY=python"
)
if not defined PY (
  echo [ERROR] Python 3 not found.
  echo Install from https://www.python.org/downloads/
  echo Make sure to check "Add python.exe to PATH".
  pause
  exit /b 1
)
%PY% --version
set "PYEXE="
for /f "delims=" %%i in ('%PY% -c "import sys;print(sys.executable)"') do set "PYEXE=%%i"
if not defined PYEXE (
  echo [ERROR] Could not resolve Python executable path.
  pause
  exit /b 1
)

echo.
echo [2/4] Installing required packages...
%PY% -m pip install --upgrade -r requirements.txt
if errorlevel 1 (
  echo [ERROR] Package install failed. Check internet connection.
  pause
  exit /b 1
)

if exist ".env" (
  findstr /b /c:"FIRSTPOS_USE_BROWSER=1" ".env" >nul 2>nul && (
    echo Installing Playwright...
    %PY% -m pip install playwright
    %PY% -m playwright install chromium
  )
) else (
  copy /y ".env.example" ".env" >nul
  echo Created .env file.
  echo Fill in FIRSTPOS_LOGIN_PW and TABLEHUB_POS_SYNC_TOKEN in Notepad, then SAVE and close Notepad.
  start "" notepad ".env"
  pause
)
if not exist "inbox" mkdir "inbox"

echo.
echo [3/4] Registering Windows Scheduled Tasks (daily 23:30 and 02:00)...
schtasks /Create /TN "TableHub FirstPOS Sync 2330" /TR "\"%PYEXE%\" \"%~dp0sync_firstpos.py\"" /SC DAILY /ST 23:30 /F
if errorlevel 1 (
  echo [ERROR] Task registration failed. Right-click install_windows_task.bat and select Run as administrator.
  pause
  exit /b 1
)
schtasks /Create /TN "TableHub FirstPOS Sync 0200" /TR "\"%PYEXE%\" \"%~dp0sync_firstpos.py\"" /SC DAILY /ST 02:00 /F
if errorlevel 1 (
  echo [ERROR] Task registration failed. Right-click install_windows_task.bat and select Run as administrator.
  pause
  exit /b 1
)

echo.
echo [4/4] Verifying tasks...
schtasks /Query /TN "TableHub FirstPOS Sync 2330" >nul 2>nul && echo   OK - daily 23:30  TableHub FirstPOS Sync 2330
schtasks /Query /TN "TableHub FirstPOS Sync 0200" >nul 2>nul && echo   OK - daily 02:00  TableHub FirstPOS Sync 0200
echo.
echo Done! Double-click run_now.bat to test once now.
pause
endlocal
