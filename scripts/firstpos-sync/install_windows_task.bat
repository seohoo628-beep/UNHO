@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
cd /d "%~dp0"
title 테이블허브 FirstPOS 자동 동기화 설치

echo ============================================================
echo  테이블허브 FirstPOS 자동 동기화 — Windows 작업 스케줄러 등록
echo ============================================================

echo.
echo [1/4] Python 확인
set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY (
  where python >nul 2>nul && set "PY=python"
)
if not defined PY (
  echo Python 3 가 없습니다. https://www.python.org/downloads/ 에서 설치하고 "Add python.exe to PATH" 를 체크해 주세요.
  pause
  exit /b 1
)
%PY% --version
set "PYEXE="
for /f "delims=" %%i in ('%PY% -c "import sys;print(sys.executable)"') do set "PYEXE=%%i"
if not defined PYEXE (
  echo Python 실행 파일 경로를 찾지 못했습니다.
  pause
  exit /b 1
)

echo.
echo [2/4] 필요한 패키지 설치
%PY% -m pip install --upgrade -r requirements.txt
if errorlevel 1 (
  echo 패키지 설치에 실패했습니다. 인터넷 연결을 확인해 주세요.
  pause
  exit /b 1
)

if exist ".env" (
  findstr /b /c:"FIRSTPOS_USE_BROWSER=1" ".env" >nul 2>nul && (
    echo Playwright 설치 중...
    %PY% -m pip install playwright
    %PY% -m playwright install chromium
  )
) else (
  copy /y ".env.example" ".env" >nul
  echo .env 파일을 새로 만들었습니다. 메모장에서 FIRSTPOS_LOGIN_PW 와 TABLEHUB_POS_SYNC_TOKEN 을 채워 저장해 주세요.
  start "" notepad ".env"
  pause
)
if not exist "inbox" mkdir "inbox"

echo.
echo [3/4] 작업 스케줄러 등록 — 매일 23:30 · 02:00
schtasks /Create /TN "TableHub FirstPOS Sync 2330" /TR "\"%PYEXE%\" \"%~dp0sync_firstpos.py\"" /SC DAILY /ST 23:30 /F
if errorlevel 1 (
  echo 작업 등록에 실패했습니다. install_windows_task.bat 을 마우스 오른쪽 → 관리자 권한으로 실행해 보세요.
  pause
  exit /b 1
)
schtasks /Create /TN "TableHub FirstPOS Sync 0200" /TR "\"%PYEXE%\" \"%~dp0sync_firstpos.py\"" /SC DAILY /ST 02:00 /F
if errorlevel 1 (
  echo 작업 등록에 실패했습니다. install_windows_task.bat 을 마우스 오른쪽 → 관리자 권한으로 실행해 보세요.
  pause
  exit /b 1
)

echo.
echo [4/4] 등록 확인
schtasks /Query /TN "TableHub FirstPOS Sync 2330" >nul 2>nul && echo   OK — 매일 23:30  TableHub FirstPOS Sync 2330
schtasks /Query /TN "TableHub FirstPOS Sync 0200" >nul 2>nul && echo   OK — 매일 02:00  TableHub FirstPOS Sync 0200
echo.
echo 설치 완료. 지금 한 번 시험해 보려면 run_now.bat 을 더블클릭하세요.
echo (지우기: schtasks /Delete /TN "TableHub FirstPOS Sync 2330" /F ^& schtasks /Delete /TN "TableHub FirstPOS Sync 0200" /F)
pause
endlocal
