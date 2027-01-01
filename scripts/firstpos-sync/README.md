# FirstPOS → 테이블허브 POS 자동 동기화 (Windows PC)

1. 이 폴더(`scripts/firstpos-sync`)를 **매장·사무실 PC**(한국 IP, asp.firstpos.co.kr 이 열리는 PC)에 복사합니다.
2. `.env.example`을 `.env`로 복사하고 **FirstPOS 비밀번호(`FIRSTPOS_LOGIN_PW`)** 와 **테이블허브 연동 키(`TABLEHUB_POS_SYNC_TOKEN`)** 만 채웁니다. 토큰은 테이블허브 **설정 → 포스 연동 → 대운목장 「키 발급」** 값입니다.
3. **`install_windows_task.bat` 더블클릭** → 파이썬 패키지 설치 + 매일 **23:30 · 02:00** 작업 스케줄러 등록까지 끝납니다.
4. 시험 실행은 **`run_now.bat`** — 엑셀을 직접 내려받아 `inbox` 폴더에 넣어 두기만 해도 다음 실행 때 자동으로 전송됩니다(`FIRSTPOS_USE_BROWSER=0` 기본).
5. ASP 자동 로그인·다운로드까지 쓰려면 `.env` 에 `FIRSTPOS_USE_BROWSER=1` 을 넣고, `run_now.bat --probe` 로 로그인 후 `probe/links.txt` 를 확인해 보고서 주소 3개(`FIRSTPOS_DAILY_URL`·`FIRSTPOS_MONTHLY_URL`·`FIRSTPOS_MENU_URL`)를 채웁니다.
6. 보내는 곳: `POST https://unho.vercel.app/tablehub/api/pos/sync` — `daily`(일별 → 장부 매출, `firstpos-daily-YYYY-MM-DD`) · `monthly`(월별 종합 → `posmonth`) · `menu`(메뉴별 판매 → `menusale`) · `hourly`(시간대별 매출 → `poshourly`, 0~23시). 같은 날을 다시 보내도 덮어써 중복이 없습니다.
   - `hourly`는 FirstPOS **당일매출상세현황(000183)** 의 영수증별 시각을 0~23시로 묶어 보냅니다(`FIRSTPOS_HOURLY_DAYS_BACK` 일 전까지 하루씩). 000183 IBSheet 를 읽지 못하면 모바일 **시간대별 매출(mob_sale_time010.do)** 표를 대신 읽습니다.
   - `menu`는 FirstPOS **상품별(000029)** 표에 행별 날짜가 없어 **하루씩 날짜를 바꿔 조회**하고 그 날짜로 저장합니다(`FIRSTPOS_MENU_DAYS_BACK`, 기본 7 → 오늘 포함 8일). 날짜별 결과가 모두 똑같으면 날짜 필터가 먹지 않은 것이므로 저장하지 않고 로그만 남깁니다. 매출이 0인 날까지 옛 기록을 지우도록 `dates` 목록을 함께 보냅니다.
   - 확인은 테이블허브 **매출 분석 → 시간대별** 탭(00~23시 막대 · 피크타임 Top 3 · 인력 배치 참고).
7. 확인: 테이블허브 **매출 분석 → 월별 종합(POS)** 또는 **설정 → 포스 연동**의 최근 수신 시각·건수. 실행 기록은 `logs/sync-YYYYMMDD.log`·`state.json`.
8. `.env` 와 `inbox/`·`logs/` 는 `.gitignore` 처리되어 있습니다. **비밀번호·토큰을 채팅·깃허브·메신저에 붙여넣지 마세요.**
9. `run_now.bat --dry-run` 은 서버로 보내지 않고 엑셀을 어떻게 읽었는지(판별 모드·건수)만 보여 줍니다.
10. 지우기(작업 해제): `schtasks /Delete /TN "TableHub FirstPOS Sync 2330" /F` 와 `schtasks /Delete /TN "TableHub FirstPOS Sync 0200" /F`
