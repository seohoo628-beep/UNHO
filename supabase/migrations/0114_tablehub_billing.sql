-- ============================================================================
-- 0114 — 테이블허브 구독·정기결제(토스페이먼츠 빌링키) 파운데이션.
--
-- 2026-12-26 대표님 확정: 베타 30일 무료 체험 → 매장당 월 19,900원(웹 PG 정기결제, 토스페이먼츠 자동결제).
--   tablehub_subscriptions       : 구독 단위(org_id)마다 한 행. 요금제·상태·체험/주기 날짜·카드 표시 메타·암호화된 빌링키
--   tablehub_payment_events      : 빌링키 발급·정기결제 성공/실패·해지·웹훅 등 모든 결제 이벤트(감사·결제내역)
--   tablehub_account_deletions   : 계정 탈퇴 요청(소프트 삭제). 즉시 운영 데이터를 지우지 않고 접수만 남긴다.
--
-- 보안 원칙
--   · 빌링키 원문은 저장하지 않는다. billing_key_enc(AES-256-GCM, 서버 env TABLEHUB_BILLING_ENC_KEY)만 둔다.
--     카드 표시용 메타(card_company/card_last4/card_type)는 마스킹 값만 둔다.
--   · 쓰기는 서버(service_role)만 한다. authenticated 에게는 SELECT 정책만 준다(본인 구독·본인 결제이벤트).
--   · 재실행 안전(create ... if not exists / drop policy if exists).
-- ============================================================================

-- ── 1. 구독 ─────────────────────────────────────────────────────────────────
create table if not exists public.tablehub_subscriptions (
  id                   uuid primary key default gen_random_uuid(),
  org_id               text not null unique,              -- 구독 단위: 'acct:<users.id>' 또는 'store:<매장 id>'
  user_id              uuid references public.users(id) on delete set null, -- 구독을 관리하는 플랫폼 계정(대표). 테이블허브 가입 계정이면 null
  store_id             text,                              -- 매장 단위 구독이면 그 매장 id
  plan                 text not null default 'trial'
                       check (plan in ('trial', 'monthly_19900')),
  status               text not null default 'trialing'
                       check (status in ('trialing', 'active', 'past_due', 'canceled')),
  trial_started_at     timestamptz not null default now(),
  trial_ends_at        timestamptz not null,              -- 가입(체험 시작) 후 +30일
  current_period_start timestamptz,
  current_period_end   timestamptz,                       -- 이번 결제 주기 종료 = 다음 결제일
  next_charge_at       timestamptz,                       -- 다음 정기결제 예정 시각(해지하면 null)
  customer_key         text not null,                     -- 토스 customerKey(무작위 22자 이상). 빌링키와 짝
  billing_key_enc      text,                              -- 빌링키 암호문(v1.<iv>.<tag>.<ct>, AES-256-GCM)
  billing_key_fp       text,                              -- 빌링키 지문(SHA-256 앞 16자). 원문 없이 동일성만 확인
  card_company         text,                              -- 카드사 표시 이름(예: 현대카드)
  card_last4           text,                              -- 카드 끝 4자리
  card_type            text,                              -- 신용 / 체크
  canceled_at          timestamptz,
  cancel_at_period_end boolean not null default false,    -- 해지했지만 이번 주기 끝까지 이용
  cancel_reason        text,
  failed_attempts      integer not null default 0,        -- 정기결제 연속 실패 횟수(성공 시 0)
  last_payment_at      timestamptz,
  last_payment_status  text check (last_payment_status is null or last_payment_status in ('succeeded', 'failed')),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index if not exists th_sub_user_idx on public.tablehub_subscriptions (user_id);
create index if not exists th_sub_status_idx on public.tablehub_subscriptions (status);
create index if not exists th_sub_due_idx on public.tablehub_subscriptions (next_charge_at)
  where billing_key_enc is not null and cancel_at_period_end = false;

comment on table public.tablehub_subscriptions is '테이블허브 구독(매장당 월 19,900원 · 30일 무료 체험) — 구독 단위 org_id 마다 1행';
comment on column public.tablehub_subscriptions.billing_key_enc is '토스페이먼츠 빌링키 암호문(AES-256-GCM). 원문 저장 금지';

-- ── 2. 결제 이벤트 ─────────────────────────────────────────────────────────
create table if not exists public.tablehub_payment_events (
  id              uuid primary key default gen_random_uuid(),
  subscription_id uuid references public.tablehub_subscriptions(id) on delete set null,
  org_id          text not null,
  kind            text not null check (kind in (
                    'trial_started', 'billing_key_issued', 'charge_succeeded', 'charge_failed', 'charge_skipped',
                    'canceled', 'key_deleted', 'account_delete_requested', 'webhook', 'webhook_rejected')),
  provider        text not null default 'toss',
  event_id        text,                                   -- 토스 웹훅 eventId(중복 처리용)
  order_id        text,                                   -- 정기결제 주문번호(주기·시도마다 고정)
  payment_key     text,
  amount          integer,
  status          text,
  message         text,
  payload         jsonb not null default '{}'::jsonb,     -- 민감정보 제외(빌링키 원문·전체 카드번호 저장 금지)
  created_at      timestamptz not null default now()
);
create index if not exists th_payev_sub_idx on public.tablehub_payment_events (subscription_id, created_at desc);
create index if not exists th_payev_org_idx on public.tablehub_payment_events (org_id, created_at desc);
create index if not exists th_payev_order_idx on public.tablehub_payment_events (order_id) where order_id is not null;
-- 웹훅은 eventId 로 한 번만 저장한다(재전송 중복 방지).
create unique index if not exists th_payev_event_uidx on public.tablehub_payment_events (provider, event_id)
  where event_id is not null;
-- 같은 주문(order_id)의 성공 기록은 하나만.
create unique index if not exists th_payev_order_success_uidx on public.tablehub_payment_events (order_id)
  where kind = 'charge_succeeded' and order_id is not null;

comment on table public.tablehub_payment_events is '테이블허브 결제 이벤트(빌링키 발급·정기결제 성공/실패·해지·웹훅) — 결제내역과 감사 로그';

-- ── 3. 계정 탈퇴 요청(소프트) ────────────────────────────────────────────────
create table if not exists public.tablehub_account_deletions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid references public.users(id) on delete set null,
  email        text,
  name         text,
  member_id    text,                                      -- 테이블허브 가입 계정(th_records kind=member) id
  org_id       text,
  reason       text,
  status       text not null default 'requested'
               check (status in ('requested', 'processing', 'completed', 'withdrawn')),
  mode         text not null default 'soft' check (mode in ('soft')),
  requested_at timestamptz not null default now(),
  processed_at timestamptz,
  note         text
);
create index if not exists th_del_user_idx on public.tablehub_account_deletions (user_id, requested_at desc);
create index if not exists th_del_status_idx on public.tablehub_account_deletions (status, requested_at desc);

comment on table public.tablehub_account_deletions is '테이블허브 계정 탈퇴 요청(소프트). 접수 후 담당자 확인 절차로 처리하며 API 가 즉시 운영 데이터를 삭제하지 않는다';

-- ── 4. RLS ──────────────────────────────────────────────────────────────────
alter table public.tablehub_subscriptions enable row level security;
alter table public.tablehub_payment_events enable row level security;
alter table public.tablehub_account_deletions enable row level security;

revoke all on public.tablehub_subscriptions from anon;
revoke all on public.tablehub_payment_events from anon;
revoke all on public.tablehub_account_deletions from anon;

grant select on public.tablehub_subscriptions to authenticated;
grant select on public.tablehub_payment_events to authenticated;
grant select, insert on public.tablehub_account_deletions to authenticated;
grant all on public.tablehub_subscriptions to service_role;
grant all on public.tablehub_payment_events to service_role;
grant all on public.tablehub_account_deletions to service_role;

-- 구독: 본인(user_id) 것만 조회. 플랫폼 대표(current_app_role()='owner')는 전체 조회. 쓰기 정책 없음 → 서버만 쓴다.
drop policy if exists th_sub_select_own on public.tablehub_subscriptions;
create policy th_sub_select_own on public.tablehub_subscriptions
  for select to authenticated
  using (user_id = public.current_user_id() or public.current_app_role() = 'owner');

-- 결제 이벤트: 본인 구독의 이벤트만 조회(대표는 전체).
drop policy if exists th_payev_select_own on public.tablehub_payment_events;
create policy th_payev_select_own on public.tablehub_payment_events
  for select to authenticated
  using (
    public.current_app_role() = 'owner'
    or exists (
      select 1 from public.tablehub_subscriptions s
       where s.id = tablehub_payment_events.subscription_id
         and s.user_id = public.current_user_id()
    )
  );

-- 탈퇴 요청: 본인 이름으로만 접수·조회(수정·삭제는 서버만).
drop policy if exists th_del_select_own on public.tablehub_account_deletions;
create policy th_del_select_own on public.tablehub_account_deletions
  for select to authenticated
  using (user_id = public.current_user_id() or public.current_app_role() = 'owner');

drop policy if exists th_del_insert_own on public.tablehub_account_deletions;
create policy th_del_insert_own on public.tablehub_account_deletions
  for insert to authenticated
  with check (user_id = public.current_user_id() and status = 'requested' and mode = 'soft');
