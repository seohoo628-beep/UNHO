-- ============================================================================
-- 0115 — 인맥 연락 시스템(대표 개인 전용 /contacts)
--   · contacts 에 중요도·재연락 주기·마지막 연락일·다음 연락일 컬럼 추가
--   · contact_outreach_logs: 연락 완료 기록 타임라인(채널·메모·다음 연락일)
--   · CEO 본인만 접근(0059 의 current_user_is_ceo 재사용). 멱등 SQL.
--
--   ※ 이 마이그레이션을 적용하기 전에도 /contacts 화면은 500 없이 동작한다.
--     (적용 전에는 연락 기록·중요도·주기가 브라우저 localStorage 에 임시 저장됨)
-- ============================================================================

create or replace function public.current_user_is_ceo()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select is_ceo from public.users
      where auth_id = auth.uid() and active = true
      limit 1),
    false);
$$;

-- 1) contacts 에 연락 실행용 컬럼 추가 ----------------------------------------
alter table public.contacts add column if not exists importance text not null default 'normal';
alter table public.contacts add column if not exists recontact_days int;
alter table public.contacts add column if not exists last_contacted_at date;
alter table public.contacts add column if not exists next_contact_at date;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'contacts_importance_check'
       and conrelid = 'public.contacts'::regclass
  ) then
    alter table public.contacts
      add constraint contacts_importance_check check (importance in ('vip', 'core', 'normal'));
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'contacts_recontact_days_check'
       and conrelid = 'public.contacts'::regclass
  ) then
    alter table public.contacts
      add constraint contacts_recontact_days_check check (recontact_days is null or recontact_days > 0);
  end if;
end $$;

create index if not exists contacts_next_contact_idx on public.contacts(next_contact_at);

-- 2) 연락 완료 기록 타임라인 --------------------------------------------------
create table if not exists public.contact_outreach_logs (
  id              uuid primary key default gen_random_uuid(),
  contact_id      uuid not null references public.contacts(id) on delete cascade,
  channel         text not null check (channel in ('sms', 'call', 'kakao', 'email', 'meet')),
  note            text,
  contacted_at    date not null default ((now() at time zone 'Asia/Seoul')::date),
  next_contact_at date,
  created_at      timestamptz not null default now()
);

create index if not exists contact_outreach_logs_contact_idx
  on public.contact_outreach_logs(contact_id, contacted_at desc, created_at desc);
create index if not exists contact_outreach_logs_contacted_idx
  on public.contact_outreach_logs(contacted_at desc);

alter table public.contact_outreach_logs enable row level security;

drop policy if exists contact_outreach_logs_ceo on public.contact_outreach_logs;
create policy contact_outreach_logs_ceo on public.contact_outreach_logs
  for all to authenticated
  using (public.current_user_is_ceo())
  with check (public.current_user_is_ceo());
