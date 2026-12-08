-- 테이블허브(외식 통합 운영 앱) 기록 저장소.
-- 매출·매입, 가져오기 이력, 식자재·레시피, 예약, 근태, 체크리스트, 리뷰 등을 kind + data(jsonb)로 담는다.
-- 서버 액션이 service_role로만 읽고 쓴다(RLS 정책 없음 = 브라우저 직접 접근 차단).
create table if not exists public.th_records (
  id text primary key,
  kind text not null,
  store_id text not null,
  data jsonb not null default '{}'::jsonb,
  dedup_key text,
  batch_id text,
  rec_date date,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists th_records_dedup_idx on public.th_records (kind, dedup_key) where dedup_key is not null;
create index if not exists th_records_kind_store_idx on public.th_records (kind, store_id);
create index if not exists th_records_kind_date_idx on public.th_records (kind, rec_date);
create index if not exists th_records_batch_idx on public.th_records (batch_id) where batch_id is not null;
alter table public.th_records enable row level security;
