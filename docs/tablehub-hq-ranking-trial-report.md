# 테이블허브 본사 「전 매장 신호등·랭킹」 · 「30일 성과 리포트」 (2026-12-26)

## 1. 전 매장 신호등·랭킹 보드 — `/tablehub/hq`

프랜차이즈 본사·다점포 대표가 전 매장의 이번 달 실적을 한 화면에서 비교하는 보드.

### 접근 권한 (서버·클라이언트 이중 가드)

| 역할 | 허용 | 비고 |
|---|---|---|
| `master` (플랫폼 대표) | ✅ 전체 매장 | |
| `owner` (매장 대표) | ✅ 매장 **2곳 이상**을 맡은 다점포만 | 1곳 대표는 거부 안내 |
| `manager` · `staff` · `guest` | ❌ | 숫자를 하나도 만들지 않음 |

- **서버 가드** `src/tablehub/server/hq.ts` — `thHqBoard()` 가 요청마다 `who()` 로 역할·매장을 다시 읽고,
  `hqBoardAccess(w.role, w.stores)` 가 거부하면 DB(`loadAll`)를 읽기 전에 빈 보드(`rows: []`)를 돌려준다.
  허용돼도 `w.stores` 에 속한 매장만 집계해 집계 값만 내려보낸다.
- **클라이언트 가드** `src/app/tablehub/hq/page.tsx` — `hqBoardAccess(th.role, th.stores)` 로 먼저 막고,
  `HqBoardView` 는 `allowed=false` 이면 매장명·숫자를 그리지 않는다.
- **메뉴** `navAllowed()` (`src/tablehub/lib/nav.ts`) — `/tablehub/hq` 는 사이드바·모바일 전체 메뉴에서도 허용 역할에만 보인다.
  매장 등록(프랜차이즈 본사) 화면에도 진입 링크가 있다.

### 지표와 기준

- 한 행: `매장명 · 당월 실매출(전월 대비 %) · 전월 실매출 · 원가율 · 인건비율 · 영업이익(률) · 오늘 마감 제출 여부`
- 당월 = 1일~오늘. 손익·빨간펜 진단서와 같은 엔진(`summarize` + 인건비 추정)을 쓰고,
  POS 월별 종합(`posmonth`)이 있으면 장부 매출과 더하지 않고 POS 실매출을 쓴다(`withPosSales`).
- 전월 = 지난달 전체. 전월 대비 % 는 홈「이번 달」 KPI 와 같은 규칙(양쪽 다 POS 면 POS 합계끼리, 아니면 전월 같은 기간 장부).
- **신호등**: `red`(개선 필요) — 원가율 38%↑(매장 설정 `costCap` 우선) · 인건비율 35%↑ · 영업이익률 0%↓ · 오늘 마감 미제출
  (최근 14일 매출이나 이번 달 POS 원본이 있는 매장만) / `yellow`(주의) — 원가율 35%↑ · 인건비율 30%↑ · 영업이익률 5% 미만 ·
  지출 기록이 없어 판단 보류 / `green`(양호) / `none`(데이터 없음 — 기록이 없는 매장은 숫자 대신 `—`).
- **정렬**: 매출순(큰 순) · 이익률순(큰 순) · 원가율순(낮은 순) · 인건비율순(낮은 순). 데이터 없는 매장은 항상 뒤로.
- **우선 점검 매장(하위 3곳)**: 빨강 → 노랑 → 초록 순, 같은 등급이면 영업이익률 낮은 순. 누르면 `th.setScope(storeId)` 후 `/tablehub` 로 1탭 진입.

## 2. 30일 무료 체험 「성과 리포트」 전환 카드

- 위치: `/tablehub/billing` 상단(`TrialReportCard`), 대시보드 맨 위 배너(`TrialReportBanner` — 무료 체험이 **D-5 이내(25일 차~) 또는 종료**일 때만).
- **실제 기록에서 센 건수만** 표시한다(가짜 절감액·하드코딩 금액 없음 — `src/tablehub/lib/billing/trialReport.ts`):
  - 등록한 영수증·장부: 거래(`tx`) 건수 / 그중 영수증 사진·영수증 입력 건수
  - 자동 집계: 매출(`매출 tx` + `posmonth`) · 인건비(근태 + 근무표 기록) · 고정비(`fixed`) 건수
  - 빨간펜 경고: 매장별 가장 최근에 끝난 달의 기준 초과 항목 수(`buildRedpenFromLedger`)
  - 작성한 서류: 교부 완료 근로계약서(`contractIssuedAt`) · 급여명세서(`payslips` 귀속월) 건수
  - 만료 임박 서류: 보건증·근로계약 30일 이내·만료(`docAlerts(staff, today, 30)`)
- 강조: `trialDay >= 25` 또는 `daysLeft <= 5` 또는 체험 종료 → 강조 스타일 + **`월 19,900원 구독 계속하기`** CTA
  (billing 페이지에서는 카드 등록 시작, 대시보드 배너에서는 `/tablehub/billing` 링크).
- **Apple/Google 심사 가드**: 네이티브 웹뷰(`x-tablehub-native`·Capacitor UA·`isNativeInBrowser()`)에서는
  `billingUiPolicy(native)` 로 가격·결제 유도(CTA)를 아예 그리지 않고 「구독 상태는 웹 계정에서 관리됩니다.」 안내만 보여 준다.
