-- ============================================================================
-- 0112 — 판매 채널 매출 연동(스마트스토어 · 카페24 · 쿠팡).
--
-- /api/cron/channel-sales 가 매일 채널 API에서 주문을 읽어 하루 단위로 합쳐 넣는다.
--   channel_sales_daily : 채널·일자별 주문 수, 수량, 결제 금액(취소 제외), 취소 금액
--   channel_sync_log    : 가져오기 실행 기록(성공·실패 사유). 화면에서 마지막 결과를 보여 준다.
-- 주문자 정보는 저장하지 않는다(합계만). API 키는 app_settings 또는 Vercel 환경 변수에 둔다. 재실행 안전.
-- ============================================================================

create table if not exists public.channel_sales_daily (
  channel     text not null,          -- smartstore | cafe24 | coupang
  sale_date   date not null,          -- 결제(주문)일, 한국 시간
  orders      integer not null default 0,
  qty         numeric not null default 0,
  revenue     bigint  not null default 0,   -- 결제 금액 합계(취소·반품 제외, VAT 포함)
  canceled    bigint  not null default 0,   -- 취소·반품 금액
  top_items   jsonb   not null default '[]'::jsonb, -- [{name, qty, revenue}] 상위 5개
  fetched_at  timestamptz not null default now(),
  primary key (channel, sale_date)
);
create index if not exists channel_sales_daily_date_idx on public.channel_sales_daily (sale_date desc);

create table if not exists public.channel_sync_log (
  id       uuid primary key default gen_random_uuid(),
  channel  text not null,
  ran_at   timestamptz not null default now(),
  ok       boolean not null,
  days     integer,
  orders   integer,
  message  text
);
create index if not exists channel_sync_log_idx on public.channel_sync_log (channel, ran_at desc);

alter table public.channel_sales_daily enable row level security;
alter table public.channel_sync_log enable row level security;
grant all on public.channel_sales_daily to authenticated;
grant all on public.channel_sync_log to authenticated;

drop policy if exists csd_all on public.channel_sales_daily;
create policy csd_all on public.channel_sales_daily
  for all using (public.current_app_role() in ('owner', 'staff'))
  with check (public.current_app_role() in ('owner', 'staff'));

drop policy if exists csl_all on public.channel_sync_log;
create policy csl_all on public.channel_sync_log
  for all using (public.current_app_role() in ('owner', 'staff'))
  with check (public.current_app_role() in ('owner', 'staff'));
