-- ============================================================================
-- 0110 — 영업현황: 무당티 유통 관리를 주비·무당티·기타 유통 세 구분으로 넓힌다.
--
-- 판매처·로트·기타 배송비에 구분(line)을 붙인다. 판매 기록은 판매처의 구분을 따른다.
-- 가격 설정(mdt_settings)은 구분마다 한 줄: 무당티 'main', 주비 'jubi', 기타 유통 'etc'.
-- 기존 자료는 모두 '무당티'로 남는다. 재실행 안전.
--
-- 급상승 키워드 기준 키워드도 함께 바꾼다(대표 지시 2026-11-30):
-- 무당티 = 혈당·혈당스파이크·혈당관리, 코코보틀 = 코코넛워터·코코넛음료.
-- ============================================================================

alter table public.mdt_accounts  add column if not exists line text not null default '무당티';
alter table public.mdt_lots      add column if not exists line text not null default '무당티';
alter table public.mdt_shipments add column if not exists line text not null default '무당티';

create index if not exists mdt_accounts_line_idx on public.mdt_accounts(line);

do $$
begin
  if to_regclass('public.keyword_seeds') is not null then
    delete from public.keyword_seeds where keyword in ('보이차', '텀블러');
    insert into public.keyword_seeds (keyword, brand) values
      ('혈당', '무당티'), ('혈당스파이크', '무당티'), ('혈당관리', '무당티'),
      ('코코넛워터', '코코보틀'), ('코코넛음료', '코코보틀')
    on conflict (keyword) do update set brand = excluded.brand, active = true;
  end if;
end $$;
