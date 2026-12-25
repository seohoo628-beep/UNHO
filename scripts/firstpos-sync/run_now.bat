@echo off
cd /d "%~dp0"
set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY (
  where python >nul 2>nul && set "PY=python"
)
if not defined PY (
  echo [ERROR] Python 3 not found. Run install_windows_task.bat first.
  pause
  exit /b 1
)
%PY% sync_firstpos.py %*
echo.
echo Exit code: %errorlevel% (check logs folder for details)
pause
