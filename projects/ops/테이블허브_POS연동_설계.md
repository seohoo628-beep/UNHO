# 테이블허브 POS 매출 자동 수집 설계 (2026-12-24)

## 목표
오케이포스·포스뱅크·토스플레이스·티오더·페이히어 매출을 매장별로 자동 수집해 장부 「매출」과 메뉴별 판매에 넣는다. 수기 마감 입력을 없애고, 같은 영수증이 두 번 잡히지 않게 한다.

## 수집 경로 (우선순위)
| 순위 | 경로 | 상태 | 비고 |
|---|---|---|---|
| 1 | 업체 API·웹훅 → `POST /tablehub/api/pos` (JSON) | 수신 창구 완료 | 업체별 외부 연동 제공 여부·계약은 확인 전. 확인되면 업체 형식 → 우리 JSON 변환기만 추가 |
| 2 | 백오피스 CSV → 같은 주소 (`Content-Type: text/csv`) | 1차 구현 완료 | 매장 PC 예약 작업이 마감 뒤 하루 1회 전송. 열 자동 매칭, 영수증 번호로 덮어쓰기 |
| 3 | 화면 업로드: 매입·매출 → 파일 가져오기 → 업체 선택 | 1차 구현 완료 | 업체별 원본 종류 5개 추가. 한 번 맞춘 열 구성은 양식으로 저장 |

## 인증·식별
- 매장별 연동 키 `thp_<매장>_<랜덤>`: 해시만 저장, 발급 때 한 번만 표시, 재발급 즉시 이전 키 무효.
- `X-Pos-Vendor: okpos|posbank|tossplace|torder|payhere` 헤더(또는 `?vendor=`, JSON `vendor`)로 업체 표시. 설정 → 포스 연동에 최근 수신 시각·건수·업체·형식·최근 오류 5건 표시.

## 중복 방지
- JSON: `receiptNo` 기준 덮어쓰기, `canceled: true` 면 삭제.
- CSV: 영수증 번호 열이 있으면 그 번호, 없으면 `auto-일자-시각-금액-채널-메뉴`로 번호를 만들어 같은 파일 재전송 시 덮어쓰기. 메뉴별 줄은 같은 번호끼리 합쳐 한 건 + items.
- 금액 합계가 0 이하인 영수증은 취소로 처리.
- 파일 업로드(화면)와 자동 수신을 같은 날짜에 함께 쓰면 두 번 잡히므로 매장별로 한 방식만 쓴다(화면 안내 문구 반영).

## 월별 종합 매출(FirstPOS '매출관리 → 월별종합') — 2026-12-25 추가
- FirstPOS 월별종합 엑셀(년-월·영업일수·총매출·총할인·실매출·영수건수·객단가·가액·부가세·결제수단·일반/포장/배달)을 `kind = "posmonth"` 기록으로 저장한다. id = `posmonth-<매장>-<YYYY-MM>` (같은 달 재업로드 = 덮어쓰기).
- **일별 매출(tx)과 섞지 않는다.** 매출 합계(`summarize`·대시보드·월 보고서)는 `kind = "tx"` 만 더하므로, 같은 달의 일자별 장부가 이미 있어도 두 번 잡히지 않는다.
- 반영 경로: ① 매출 분석 상단 → **`POS 엑셀 올리기`**(머리글로 월별종합 자동 인식 → 브라우저에서 파싱 → `thSave`), ② `POST /tablehub/api/pos` JSON `{ "monthly": [...] }` (매장 포스 연동 키), ③ `npx tsx scripts/import-firstpos-monthly.ts <엑셀> --store daewoon [--json out.json | --post <url> --key <연동키>]`.
- 파서·검증·합계는 `src/tablehub/lib/posMonth.ts`(순수 함수), 화면은 `src/tablehub/components/PosMonthPanel.tsx`. 결제합계가 실매출과 다른 달(예: 2026-03 11,000원)은 경고로 표시만 한다.

### 대시보드·매입·매출 연동 (2026-12-25 추가)
- 대시보드(`/tablehub`)에서 **월·년**을 고르면 그 기간 `posmonth` 기록이 있을 때 매출 KPI 가 **POS 원본 실매출 우선**(`POS 원본 반영` 라벨)으로 바뀐다. tx 와 더하지 않는다(`posPeriodTotals`·`withPosSales`).
- 비용(원가·인건비·고정비·기타)은 장부 tx 그대로 두고 이익·비율만 POS 매출 기준으로 다시 계산한다(`지출은 장부 기준` 표기). 채널별 매출·홀·배달·결제수단·월별 매출 추이도 POS 원본이 있는 달·기간은 POS 값으로 바꾼다.
- `POS 연간·월별 요약 (원본)` 카드는 **확인이 필요한 항목 바로 아래(첫 화면)** 로 올렸다.
- 월 목표 미달 예상(`targetPace`·`targetStatus`)은 그 달 `posmonth` 가 있으면 tx 대신 POS 실매출·영업일수로 월말을 예상한다(`posPaceForecast`: 영업일 평균 × 남은 영업일수).
- 매입·매출(`/tablehub/ledger`) 상단에 `PosMonthStrip` 한 줄 요약(연간·최신월·전월 대비 → 월별 종합(POS) 탭). 월·년 모드의 `조회 매출` KPI 도 POS 원본 우선.

## FirstPOS 자동 동기화 API·PC 예약 작업 (2026-12-25 추가)
- **수신 창구**: `POST /tablehub/api/pos/sync` (별칭 `POST /api/tablehub/pos/sync`) · 연결 확인 `GET` 같은 주소. `Authorization: Bearer <토큰>`.
  - 토큰: 설정 → 포스 연동에서 발급한 매장 연동 키(`thp_<매장>_...`, 해시만 저장) 또는 서버 환경변수 `TABLEHUB_POS_SYNC_TOKEN_<매장>`(예: `TABLEHUB_POS_SYNC_TOKEN_DAEWOON`, 16자 이상) · `TABLEHUB_POS_SYNC_TOKENS=daewoon=...,black=...` · `TABLEHUB_POS_SYNC_TOKEN` + `TABLEHUB_POS_SYNC_STORE`. 토큰 원문은 코드·저장소에 넣지 않는다.
  - 본문 `{ "mode": "daily" | "monthly" | "menu", "records": [ ... ] }` (body 의 `store` 가 토큰 매장과 다르면 403, 모드별 상한 daily 500 · monthly 36 · menu 3000).
- **daily** — `{ date, netSales, grossSales?, discount?, receipts?, card?, cash?, other?, channel? }` → 장부 `tx` 1건(그 날짜 매출). id `firstpos-daily-<매장>-YYYY-MM-DD`, dedupKey `firstpos-daily-YYYY-MM-DD`. `card/cash/other` 는 `payBreakdown`, 채널 객체는 `channelBreakdown` 에 함께 남는다. 결제 합계가 실매출과 다르면 경고만 남기고 원본 그대로 저장한다.
- **monthly** — `{ year, month, netSales, grossSales?, discount?, receipts?, businessDays?, supply?, vat?, card?, cash?, cashReceipt?, other?, hall?, takeout?, delivery? }` → `posmonth`(id `posmonth-<매장>-YYYY-MM`). 예전 `{ monthly: [...] }` 형식(`month: "YYYY-MM"` + `payment`·`channel` 객체)도 그대로 받는다. `POST /tablehub/api/pos` 로 `mode` 본문을 보내도 같은 처리기로 들어간다.
- **menu** — `{ date, menuName, qty, sales }` → `menusale`(id `firstpos-menu-<매장>-YYYY-MM-DD-<메뉴해시>`). 같은 날짜의 기존 메뉴 줄을 지우고 새로 쓴다(식자재 소요·원가 분석용). 같은 날·같은 메뉴가 두 번 오면 수량·매출을 합친다.
- **매장·사무실 Windows PC 패키지** `scripts/firstpos-sync/`: `sync_firstpos.py`(엑셀 판별 → daily/monthly/menu 전송, 계정·비번·토큰은 로컬 `.env` 에서만 읽음) · `install_windows_task.bat`(매일 23:30 · 02:00 작업 스케줄러 등록) · `run_now.bat` · `.env.example` · `README.md`. `FIRSTPOS_USE_BROWSER=1` 이면 Playwright 로 asp.firstpos.co.kr 에 로그인해 보고서를 내려받고, 기본(0)은 `inbox` 폴더의 엑셀만 전송한다. `--probe` 로 로그인 후 링크를 확인해 `FIRSTPOS_DAILY_URL`·`FIRSTPOS_MONTHLY_URL`·`FIRSTPOS_MENU_URL` 을 채운다.
- **화면**: 설정 → 포스 연동 상단 `POS 자동 연동 안내 (실시간 API 수신)` 카드, 매출 분석 → 월별 종합(POS) 탭 상단 안내 줄.
- **배포 후 남은 것**: Vercel 환경변수에 매장 토큰(`TABLEHUB_POS_SYNC_TOKEN_DAEWOON`) 등록(또는 설정에서 연동 키 발급 후 PC `.env` 에 입력), 실제 매장 PC에서 `run_now.bat` 1회 확인, ASP 보고서 주소(`--probe`) 확정.

### 매출 분석 자동 적용 · 일자별 POS (2026-12-25 추가)
- 매출 분석(`/tablehub/analysis`) 상단(PageHead 아래)에 **`POS 엑셀 올리기` 버튼 하나** — 머리글로 **월별종합**(`년-월`+`실매출`)과 **일자별 매출**(`일자`/`영업일`+`실매출`+`건수`)을 자동 감지한다.
  - 월별종합 → 기존대로 `posmonth` 저장 + 「월별 종합(POS)」 탭 자동 이동.
  - 일자별 → 날짜(·시각)마다 고정 id `posdaily-<매장>-<날짜>` 의 「매출」 tx 로 저장 → 「요일·시간대」 탭에 즉시 반영. 같은 날짜에 이미 있는 다른 매출(일 마감·영수증·이전 POS 일별)은 POS 일별 값으로 대체해 이중 합산하지 않는다. 시간대별 엑셀이면 `시간·시간대` 열(예: `11시~12시`)을 시각으로 붙여 시간대별 매출까지 채운다.
- **스마트 기본 탭**: `posmonth` 가 있고 선택 기간(기본 최근 8주)의 일별 `tx` 매출 날이 **5일 미만**이면, `?tab=` 없이 진입할 때 「월별 종합(POS)」 탭을 자동 선택(연간 실매출·1~12월 흐름·결제수단·채널이 첫 화면). `?tab=dow|posmonth|cash` 는 그대로 따른다.
- 「요일·시간대」 탭 상단 빈 상태 안내 배너: `월별 종합(POS) 엑셀만 등록되어 있어 …` + `월별 종합(POS) 보기 →` · `엑셀 올리기` 버튼.
- 파서·판단: `src/tablehub/lib/posDaily.ts` · `posExcel.ts` · `analysis.ts`. 업로더: `src/tablehub/components/PosExcelImport.tsx`.

## 남은 일
1. 업체별 외부 연동 제공 여부 문의(오케이포스·포스뱅크·토스플레이스·티오더·페이히어). 확인된 업체부터 1순위로 전환.
2. 매장별 실제 백오피스 CSV 샘플 1개씩 받아 열 이름 확인 → 동의어 보강(현재는 일반 열 이름 기준).
3. 매장 PC 예약 작업 스크립트(curl 한 줄) 배포. — FirstPOS 는 `scripts/firstpos-sync/` 패키지로 대체(2026-12-25).
