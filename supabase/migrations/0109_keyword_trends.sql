-- ============================================================================
-- 0109 — 급상승 키워드 자동화.
--
-- 네이버 검색광고 키워드도구는 "최근 30일 검색수"만 준다. 그 값을 매일 저장해
-- 두면 일주일 전 값과 비교해 오르는 키워드를 골라낼 수 있다.
--   keyword_seeds     : 추적할 기준 키워드(브랜드별). 연관 키워드는 자동으로 따라온다.
--   keyword_snapshots : 키워드당 하루 한 줄. /api/cron/keyword-trends 가 매일 채운다.
-- 재실행 안전.
-- ============================================================================

create table if not exists public.keyword_seeds (
  keyword    text primary key,
  brand      text,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.keyword_snapshots (
  keyword     text not null,
  captured_on date not null,
  seed        text,
  pc          integer not null default 0,
  mobile      integer not null default 0,
  total       integer not null default 0,
  comp        text,
  primary key (keyword, captured_on)
);

create index if not exists keyword_snapshots_day_idx on public.keyword_snapshots (captured_on);

alter table public.keyword_seeds enable row level security;
alter table public.keyword_snapshots enable row level security;
grant all on public.keyword_seeds to authenticated;
grant all on public.keyword_snapshots to authenticated;

drop policy if exists kws_all on public.keyword_seeds;
create policy kws_all on public.keyword_seeds
  for all
  using (public.current_app_role() in ('owner', 'staff'))
  with check (public.current_app_role() in ('owner', 'staff'));

drop policy if exists kwsnap_all on public.keyword_snapshots;
create policy kwsnap_all on public.keyword_snapshots
  for all
  using (public.current_app_role() in ('owner', 'staff'))
  with check (public.current_app_role() in ('owner', 'staff'));

insert into public.keyword_seeds (keyword, brand) values
  ('숙취해소제', '주당의비결'),
  ('숙취해소젤리', '주당의비결'),
  ('숙취해소', '주당의비결'),
  ('앰플', '뷰티밤'),
  ('콜라겐', '뷰티밤'),
  ('혈당', '무당티'),
  ('혈당스파이크', '무당티'),
  ('혈당관리', '무당티'),
  ('코코넛워터', '코코보틀'),
  ('코코넛음료', '코코보틀')
on conflict (keyword) do nothing;
