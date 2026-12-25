@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY (
  where python >nul 2>nul && set "PY=python"
)
if not defined PY (
  echo Python 3 가 없습니다. 먼저 install_windows_task.bat 을 실행해 주세요.
  pause
  exit /b 1
)
%PY% sync_firstpos.py %*
echo.
echo 종료 코드 %errorlevel% — logs 폴더의 오늘 로그를 확인할 수 있습니다.
pause
