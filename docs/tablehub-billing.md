# 테이블허브 구독·정기결제 파운데이션 (토스 빌링키 · 포트원 V2)

2026-12-26 대표님 확정 사항(추천안) 기준:
- **결제 기반**: **포트원 V2 + 토스페이먼츠(신모듈) 채널** — `PORTONE_STORE_ID` · `PORTONE_CHANNEL_KEY` · `PORTONE_API_SECRET`
- **대체 경로(테스트 연동)**: 토스페이먼츠 빌링키 직접 연동 — `TOSS_CLIENT_KEY` · `TOSS_SECRET_KEY` (`test_` 키만)
- **요금**: 매장 플랜 월 `19,900원`(부가세 포함) · 가입 후 **30일 무료 체험**
- **이번 PR 범위**: 테스트 모드 전용(라이브 결제 불가) 코드·법무 페이지·계정 탈퇴 흐름. DB 마이그레이션 포함 → **`main` 병합은 대표님 확인 후**.

## 1. 수수료·실수령 단가 (VAT 보정)

공시 빌링 수수료는 **3.23% VAT 별도**다. 19,900원(VAT 포함) 기준 수수료 642.8원 + 수수료 부가세 64.3원 = 707.1원을 빼면 **실질 실수령 약 19,193원**이다.
(부가세를 빼고 계산한 이전 추정치 대신 이 값을 쓴다.)

| 월 요금(부가세 포함) | 빌링 3.23% (VAT 별도) | 수수료 부가세 | 실질 실수령 |
|---:|---:|---:|---:|
| 19,900원 | 642.8원 | 64.3원 | **19,193원** |
| 29,900원 | 965.8원 | 96.6원 | 28,838원 |
| 39,900원 | 1,288.8원 | 128.9원 | 38,482원 |

코드 기준값: `src/tablehub/lib/billing/plans.ts` 의 `BILLING_FEE_RATE = 0.0323`, `MONTHLY_NET_PROCEEDS_KRW = 19193` (`estimateNetProceeds(19900)`).

## 2. 환경변수

| 변수 | 용도 | 비고 |
|---|---|---|
| `PORTONE_STORE_ID` | 포트원 V2 상점 아이디 | 설정되면 포트원 V2 어댑터가 기본 |
| `PORTONE_CHANNEL_KEY` | 포트원 V2 채널 키(토스페이먼츠 신모듈 채널) | 브라우저 SDK 에 공개값으로 내려감 |
| `PORTONE_API_SECRET` | 포트원 V2 API Secret | **서버 전용**, 절대 브라우저로 내리지 않음. 빌링키 조회·삭제·결제에 필요 |
| `PORTONE_TEST_MODE` | `1` 일 때만 포트원 호출 허용 | 포트원은 키 문자열로 테스트/라이브를 구분할 수 없어(콘솔 채널 설정) 명시 확인을 요구 |
| `TOSS_CLIENT_KEY` / `TOSS_SECRET_KEY` | 토스페이먼츠 직접 빌링키(테스트 연동 대체 경로) | `test_ck_` / `test_sk_` 만 허용, `live_` 는 차단 |
| `TOSS_WEBHOOK_SECRET` | 토스 웹훅 보안 키(64자리) | 없으면 웹훅은 항상 401 |
| `TABLEHUB_BILLING_ENC_KEY` | 빌링키 암호화 키(32바이트 base64) | `openssl rand -base64 32`. 없으면 빌링키 저장 불가 |
| `CRON_SECRET` | Cron 인증 (`Authorization: Bearer …`) | 기존 값 |
| `NEXT_PUBLIC_TABLEHUB_NATIVE` | `1` 이면 앱(네이티브) 화면으로 간주 | 보통은 앱 래퍼가 헤더 `x-tablehub-native` 를 보냄 |

우선순위: `PORTONE_STORE_ID` + `PORTONE_CHANNEL_KEY` 가 있으면 포트원 V2, 없으면 토스 테스트 키, 둘 다 없으면 `unconfigured`(결제 버튼 비활성 + 테스트 키 안내).

## 3. DB 마이그레이션 — `supabase/migrations/0114_tablehub_billing.sql`

- `tablehub_subscriptions` — 구독 단위(`org_id`)마다 1행
  - `org_id` (`acct:<users.id>` 또는 `store:<매장 id>`), `user_id`
  - `plan` (`trial` | `monthly_19900`), `status` (`trialing` | `active` | `past_due` | `canceled`)
  - `trial_started_at`, `trial_ends_at`(+30일), `current_period_start`, `current_period_end`, `next_charge_at`
  - `customer_key` (무작위 22자 이상), `billing_key_enc`(AES-256-GCM 암호문), `billing_key_fp`(지문), `card_company`, `card_last4`, `card_type`
  - `canceled_at`, `cancel_at_period_end`, `cancel_reason`, `failed_attempts`, `last_payment_at`, `last_payment_status`
- `tablehub_payment_events` — `trial_started` · `billing_key_issued` · `charge_succeeded` · `charge_failed` · `charge_skipped` · `canceled` · `key_deleted` · `account_delete_requested` · `webhook` · `webhook_rejected`
  - 웹훅 `event_id` unique(중복 처리), 같은 `order_id` 의 `charge_succeeded` 는 1건만(unique)
- `tablehub_account_deletions` — 계정 탈퇴 요청(소프트). `status` `requested|processing|completed|withdrawn`, `mode='soft'`
- RLS: `authenticated` 는 **본인 구독·본인 이벤트 SELECT 만**. 탈퇴 요청은 **본인 명의 INSERT 만**. 플랫폼 대표(`current_app_role()='owner'`)는 전체 SELECT. 쓰기는 서버(service_role)만. `anon` 권한 제거.

## 4. 구독 흐름

1. 로그인 후 `/tablehub/billing` 첫 진입 → `GET /api/tablehub/billing/subscription` → 구독 행이 없으면 **30일 무료 체험**(`trialing`) 행 생성.
2. `POST /api/tablehub/billing/checkout/prepare` → 가드(테스트 모드·암호화 키·대표 권한·네이티브 차단) 확인 → `{ provider, customerKey, clientKey | portone:{storeId, channelKey} }`.
3. 브라우저 결제창
   - **포트원 V2**: `PortOne.requestIssueBillingKey({ storeId, channelKey, billingKeyMethod: "CARD", customer: { id: customerKey } })` → 빌링키를 `POST /api/tablehub/billing/keys` 로 저장 요청
   - **토스 직접**: `TossPayments(clientKey).requestBillingAuth('카드', { customerKey, successUrl, failUrl })` → `GET /api/tablehub/billing/callback` → 빌링키 발급(`POST /v1/billing/authorizations/issue`) → 저장
4. 서버는 빌링키 원문을 **AES-256-GCM 암호화**(`TABLEHUB_BILLING_ENC_KEY`)하고 지문(SHA-256 앞 16자)만 함께 저장한다. 카드 표시 메타(카드사·끝 4자리·신용/체크)만 남긴다.
5. 체험 중 등록 → `next_charge_at = trial_ends_at`(체험 끝나면 첫 결제). 체험 종료 후 등록 → `next_charge_at = now`(바로 결제 대상).
6. 월 정기결제: `GET /api/cron/tablehub-billing` (매일 09:00 KST, `Authorization: Bearer $CRON_SECRET`)
   - `?dry=1` 이면 대상만 확인. 테스트 모드가 아니면 API 호출 0회로 skipped.
   - 성공 → `active`, 주기 +1개월. 실패 → `past_due`, 재시도 1일 뒤 → 3일 뒤, 3번째 실패면 `canceled`.
   - 같은 주기·시도는 같은 `orderId`(`thb-<hash>-<YYYYMMDD>-a<시도>`) → 여러 번 돌아도 중복 결제 없음(`ALREADY_*` 이면 결제 조회로 확인).
7. 웹훅 `POST /api/tablehub/billing/webhook` — `tosspayments-webhook-signature`(HMAC-SHA256 `"{본문}:{transmission-time}"`, `v1:` 여러 개 중 하나 일치) + 전송 시각 5분 이내 → `eventId` 중복 차단 → 결제 조회로 금액·상태 교차 확인 후에만 반영. (포트원 V2 웹훅은 후속)
8. 해지 `POST /api/tablehub/billing/cancel` — 원클릭. 다음 결제 중단(`next_charge_at=null`), 이번 주기 끝까지 이용, **위약금 0원**. 빌링키 삭제 시도 후 저장된 암호문 제거.

## 5. 계정 탈퇴 (스토어 심사 필수)

- 진입: 설정(`/tablehub/settings`) 맨 아래 **계정 탈퇴** 카드 → 확인 모달(동의 체크 + 사유) → `POST /api/tablehub/account/delete` (`confirm: "DELETE"`).
- **즉시 삭제하지 않는다**: `tablehub_account_deletions` 에 소프트 접수만 남긴다. 살아 있는 구독은 추가 청구가 나가지 않게 해지한다. 실제 삭제·정리는 담당자 확인 절차로 진행.

## 6. 앱 심사 분리 가드 (Apple/Google)

`src/tablehub/lib/billing/nativeGuard.ts`
- 네이티브 판정: 헤더 `x-tablehub-native: 1|ios|android` · UA(`Capacitor`, `TableHubApp` 등) · `NEXT_PUBLIC_TABLEHUB_NATIVE=1` · `window.__TABLEHUB_NATIVE__`.
- `billingUiPolicy(true)` → `showPricing=false, showPlanCards=false, showCheckout=false, showCancelButton=false, showManageNotice=true`.
- 결제 시작 API(`prepare`·`callback`·`keys`)는 네이티브 요청을 403 `NATIVE_APP_BLOCKED`.
- 앱에는 "구독 상태는 웹 계정에서 관리됩니다." 안내만 보여 준다.

## 7. 법무 페이지 (`/terms` · `/privacy` · `/refund`)

- 공개 경로(미들웨어 `isPublic`), 로그인 없이 열림. 문구 데이터: `src/tablehub/lib/legal.ts`.
- 상호·대표자·사업자등록번호·통신판매업 신고번호·시행일은 **`[확인 필요]`** 로 둔다(임의 값 생성 금지).
- 사업장 주소는 **`서울특별시 강남구 압구정로4길 13-13, 302호`** (2026-12-26 대표님 확정) — 푸터·이용약관·개인정보처리방침·환불규정 전체 통일.
- 고객센터·문의 이메일은 **`uc@unocompany.net`** (2026-12-26 대표님 확정). 고객센터 전화번호는 주식회사 운호컴퍼니 공식 050 안심번호 **`0507-0179-3633`** (2026-12-26 발급, 대표님 휴대폰 착신) — 코드 상수 `SUPPORT_PHONE`. 개인 번호(010)를 공개 페이지에 직접 적지 않고, 타 법인(뷰티밤) 번호도 쓰지 않는다.
- `/refund`·`/tablehub/billing` 필수 고지:
  1. 무료 체험 → 유료 전환 **30일 전까지 전환 일정·금액·해지 방법 안내 + 별도 동의**(미동의 시 청구 없음)
  2. **영업시간 외에도 24시간 원클릭 해지** 가능 · 다음 결제일 전 해지 시 위약금 0원
  3. 정기결제 안내(금액·주기·첫 결제일·환불 규정 링크) — `BillingClient.tsx` 의 `AUTO_DEBIT_NOTICE`
- 상품명: 테이블허브 베이직(매장 1곳) · 월 19,900원(부가세 포함) · 1개월 단위 자동결제 · 첫 30일 무료 체험.

## 8. 테스트

`tests/tablehubBillingCore.test.ts`, `tests/tablehubBillingNativeGuard.test.ts` — 토스·포트원 API 는 전부 가짜 fetch 로 모킹. 실결제·실호출 없음.

## 9. 후속 (별도 PR)

- 포트원 V2 웹훅(`webhook-signature` 표준 웹훅 서명) 수신·교차 확인
- 무료 체험 종료 30일 전 전환 고지 메일·알림톡 + 별도 동의 버튼(현재는 문구·문서만)
- 라이브 전환(가드 해제)은 카드사 심사·계약 완료 후 별도 PR
- 공개 요금제 페이지(비로그인) · PG 심사용 테스트 계정
