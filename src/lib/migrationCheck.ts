import { createSupabaseServiceClient } from "@/lib/supabase/service";

// ─────────────────────────────────────────────────────────────
// 최근 마이그레이션(0076~0085) 적용 여부 자동 점검.
// 테이블 유무 + 컬럼 유무를 실제 쿼리로 확인해, 미적용 항목의
// SQL만 골라 안내한다. (SQL은 전부 idempotent — 여러 번 실행 안전)
// ─────────────────────────────────────────────────────────────

type Check =
  | { kind: "table"; table: string }
  | { kind: "column"; table: string; column: string };

export type MigrationDef = {
  id: string;           // 예: "0083"
  name: string;         // 사람이 읽는 이름
  feature: string;      // 미적용 시 빠지는 기능 설명
  checks: Check[];
  sql: string;          // 붙여넣어 실행할 SQL
};

export const MIGRATIONS: MigrationDef[] = [
  {
    id: "0076",
    name: "업무투두 공지사항",
    feature: "업무투두 상단 공지 등록·표시",
    checks: [{ kind: "table", table: "todo_notices" }],
    sql: `create table if not exists public.todo_notices (
  id uuid primary key default gen_random_uuid(),
  body text not null,
  pinned boolean not null default false,
  created_by uuid references public.users(id) on delete set null,
  created_by_name text,
  created_at timestamptz not null default now()
);
alter table public.todo_notices enable row level security;
grant all on public.todo_notices to authenticated;
drop policy if exists todo_notices_read on public.todo_notices;
create policy todo_notices_read on public.todo_notices for select to authenticated
  using (public.current_app_role() in ('owner','staff','guest'));
drop policy if exists todo_notices_write on public.todo_notices;
create policy todo_notices_write on public.todo_notices for all to authenticated
  using (public.current_app_role() in ('owner','staff'))
  with check (public.current_app_role() in ('owner','staff'));
create index if not exists idx_todo_notices_created on public.todo_notices (pinned desc, created_at desc);`,
  },
  {
    id: "0077",
    name: "커머스 프레임",
    feature: "브랜드 매출목표 저장·홈 목표 카드, 제품 8필터 심사 공유",
    checks: [
      { kind: "table", table: "brand_revenue_goals" },
      { kind: "table", table: "product_screenings" },
    ],
    sql: `create table if not exists public.brand_revenue_goals (
  brand text primary key,
  annual numeric not null default 0,
  staff int not null default 1,
  fixed_monthly numeric not null default 0,
  margin_pct numeric not null default 20,
  weekend_mult numeric not null default 1.3,
  updated_at timestamptz not null default now(),
  updated_by_name text
);
alter table public.brand_revenue_goals enable row level security;
grant all on public.brand_revenue_goals to authenticated;
drop policy if exists brand_revenue_goals_all on public.brand_revenue_goals;
create policy brand_revenue_goals_all on public.brand_revenue_goals for all to authenticated
  using (public.current_app_role() in ('owner','staff'))
  with check (public.current_app_role() in ('owner','staff'));

create table if not exists public.product_screenings (
  id uuid primary key default gen_random_uuid(),
  product_name text not null,
  brand text,
  checks boolean[] not null default '{}',
  diffs text[] not null default '{}',
  passed boolean not null default false,
  note text,
  created_by uuid references public.users(id) on delete set null,
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.product_screenings enable row level security;
grant all on public.product_screenings to authenticated;
drop policy if exists product_screenings_all on public.product_screenings;
create policy product_screenings_all on public.product_screenings for all to authenticated
  using (public.current_app_role() in ('owner','staff'))
  with check (public.current_app_role() in ('owner','staff'));
create index if not exists idx_product_screenings_created on public.product_screenings (created_at desc);`,
  },
  {
    id: "0078",
    name: "투두 하위 체크리스트",
    feature: "업무투두·CEO투두 체크리스트 저장",
    checks: [
      { kind: "column", table: "todos", column: "checklist" },
      { kind: "column", table: "ceo_todos", column: "checklist" },
    ],
    sql: `alter table public.todos add column if not exists checklist jsonb not null default '[]'::jsonb;
alter table public.ceo_todos add column if not exists checklist jsonb not null default '[]'::jsonb;`,
  },
  {
    id: "0079",
    name: "폴더 시간대별 스냅샷",
    feature: "폴더 되돌리기·전체 복원(노션식)",
    checks: [{ kind: "table", table: "folder_snapshots" }],
    sql: `create table if not exists public.folder_snapshots (
  id uuid primary key default gen_random_uuid(),
  entity text not null,
  scope text not null default 'ceo',
  rows jsonb not null,
  row_count int not null default 0,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists folder_snap_idx on public.folder_snapshots(entity, created_at desc);
alter table public.folder_snapshots enable row level security;
drop policy if exists folder_snap_rw on public.folder_snapshots;
create policy folder_snap_rw on public.folder_snapshots for all to authenticated
  using (public.current_user_is_ceo() or public.current_app_role() in ('owner','staff'))
  with check (public.current_user_is_ceo() or public.current_app_role() in ('owner','staff'));`,
  },
  {
    id: "0080",
    name: "리마인드 체크리스트",
    feature: "리마인드 하위 체크리스트 저장",
    checks: [{ kind: "column", table: "reminders", column: "checklist" }],
    sql: `alter table public.reminders add column if not exists checklist jsonb not null default '[]'::jsonb;`,
  },
  {
    id: "0081",
    name: "업무일지 역할 구분",
    feature: "MD·BM·PD·마케터·총괄이사·대표이사 업무일지 탭 분리",
    checks: [{ kind: "column", table: "designer_logs", column: "role" }],
    sql: `alter table public.designer_logs add column if not exists role text not null default '디자이너';
create index if not exists designer_logs_role_idx on public.designer_logs(role, log_date desc);`,
  },
  {
    id: "0082",
    name: "오늘의 체크리스트 사용자 항목",
    feature: "홈 체크리스트에 내 항목 추가·요일 반복",
    checks: [{ kind: "table", table: "daily_checklist_items" }],
    sql: `create table if not exists public.daily_checklist_items (
  id uuid primary key default gen_random_uuid(),
  group_name text not null default '내 항목',
  label text not null,
  href text,
  note text,
  weekdays int[],
  sort_order int not null default 0,
  active boolean not null default true,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.daily_checklist_items enable row level security;
drop policy if exists daily_checklist_items_all on public.daily_checklist_items;
create policy daily_checklist_items_all on public.daily_checklist_items for all to authenticated
  using (public.current_app_role() in ('owner','staff'))
  with check (public.current_app_role() in ('owner','staff'));
create index if not exists daily_checklist_items_active_idx on public.daily_checklist_items (active, sort_order);`,
  },
  {
    id: "0083",
    name: "개인 맞춤 설정",
    feature: "폴더 순서·카테고리 이동·즐겨찾기·숨김·체크리스트 개인화 저장",
    checks: [{ kind: "table", table: "user_prefs" }],
    sql: `create table if not exists public.user_prefs (
  user_id uuid primary key references public.users(id) on delete cascade,
  prefs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.user_prefs enable row level security;
drop policy if exists user_prefs_self on public.user_prefs;
create policy user_prefs_self on public.user_prefs for all to authenticated
  using (user_id = public.current_user_id())
  with check (user_id = public.current_user_id());`,
  },
  {
    id: "0084",
    name: "체크리스트 항목 담당자",
    feature: "홈 체크리스트 항목별 담당자 지정·내 담당만 보기",
    checks: [{ kind: "column", table: "daily_checklist_items", column: "assignee" }],
    sql: `alter table public.daily_checklist_items add column if not exists assignee text;
create index if not exists daily_checklist_items_assignee_idx on public.daily_checklist_items (assignee);`,
  },
  {
    id: "0085",
    name: "공지 스코프 분리",
    feature: "업무투두/업무일지 공지 분리 저장",
    checks: [{ kind: "column", table: "todo_notices", column: "scope" }],
    sql: `alter table public.todo_notices add column if not exists scope text not null default 'todos';
create index if not exists todo_notices_scope_idx on public.todo_notices (scope, pinned desc, created_at desc);`,
  },
  {
    id: "0086",
    name: "재무 열람 권한 컬럼",
    feature: "미수금·미지급 열람 권한을 계정별로 관리(users.can_finance)",
    checks: [{ kind: "column", table: "users", column: "can_finance" }],
    sql: `alter table public.users add column if not exists can_finance boolean not null default false;
update public.users set can_finance = true
 where lower(coalesce(email, '')) in ('psm@unocompany.net', 'psm@unhocompany.com');`,
  },
  {
    id: "0089",
    name: "사용자 휴대폰 번호",
    feature: "마감 지연·오늘 마감 업무를 담당자에게 아침 문자 발송",
    checks: [{ kind: "column", table: "users", column: "phone" }],
    sql: `alter table public.users add column if not exists phone text;`,
  },
  {
    id: "0090",
    name: "맛집 저장(대표 전용)",
    feature: "맛집 기록·상호 자동검색 폴더",
    checks: [{ kind: "table", table: "food_places" }],
    sql: `create table if not exists public.food_places (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text,
  phone text,
  address text,
  map_url text,
  visited_on date,
  companions text,
  price text,
  memo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists food_places_visited_idx on public.food_places (visited_on desc, created_at desc);
alter table public.food_places enable row level security;
drop policy if exists food_places_ceo on public.food_places;
create policy food_places_ceo on public.food_places for all to authenticated
  using (public.current_user_is_ceo())
  with check (public.current_user_is_ceo());`,
  },
  {
    id: "0091",
    name: "맛집 사진·카테고리",
    feature: "매장/메뉴 사진 촬영·저장 + 음식 카테고리(한식·중식·일식 등) 필터",
    checks: [
      { kind: "column", table: "food_places", column: "photos" },
      { kind: "column", table: "food_places", column: "menu_photos" },
      { kind: "column", table: "food_places", column: "cuisine" },
    ],
    sql: `alter table public.food_places add column if not exists photos jsonb not null default '[]'::jsonb;
alter table public.food_places add column if not exists menu_photos jsonb not null default '[]'::jsonb;
alter table public.food_places add column if not exists cuisine text;`,
  },
  {
    id: "0092",
    name: "맛집 지역(동네)",
    feature: "맛집에 ○○동 지역 뱃지 표기·검색",
    checks: [{ kind: "column", table: "food_places", column: "region" }],
    sql: `alter table public.food_places add column if not exists region text;`,
  },
  {
    id: "0093",
    name: "지출계획표",
    feature: "월별 고정비·변동비 계획/실제 지출 기록 (/expense-plans)",
    checks: [{ kind: "table", table: "expense_plans" }],
    sql: `-- 0093 지출계획표: 월별 고정비·변동비 계획/실제 지출 기록
create table if not exists public.expense_plans (
  id uuid primary key default gen_random_uuid(),
  month text not null,                 -- 'YYYY-MM'
  kind text not null default '고정',    -- 고정 | 변동
  category text,                        -- 임대료/인건비/광고비 등
  name text not null,                   -- 항목명
  planned bigint not null default 0,    -- 계획 금액
  actual bigint not null default 0,     -- 실제 지출
  due_day int,                          -- 지급일(1~31)
  brand text,                           -- 브랜드 태그
  memo text,
  sort_order int not null default 0,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists expense_plans_month_idx on public.expense_plans(month, kind, sort_order);
alter table public.expense_plans enable row level security;
drop policy if exists expense_plans_all on public.expense_plans;
create policy expense_plans_all on public.expense_plans for all to authenticated
  using (public.current_app_role() in ('owner','staff'))
  with check (public.current_app_role() in ('owner','staff'));`,
  },
  {
    id: "0094",
    name: "지출계획표 회사/개인 + 가계부",
    feature: "지출계획표 회사·개인 구분, 일별 수입·지출 가계부 (/expense-plans?tab=ledger)",
    checks: [
      { kind: "column", table: "expense_plans", column: "scope" },
      { kind: "table", table: "ledger_entries" },
    ],
    sql: `-- 0094 지출계획표 회사/개인 구분 + 가계부(일별 수입·지출 장부)
alter table public.expense_plans add column if not exists scope text not null default '회사'; -- 회사 | 개인
create index if not exists expense_plans_scope_idx on public.expense_plans(scope, month, kind, sort_order);

create table if not exists public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  scope text not null default '회사',       -- 회사 | 개인
  entry_date date not null,
  type text not null default '지출',         -- 지출 | 수입
  category text,
  name text not null,
  amount bigint not null default 0,
  method text,                               -- 카드 | 현금 | 계좌이체 | 자동이체 등
  brand text,
  memo text,
  plan_id uuid references public.expense_plans(id) on delete set null, -- 연결된 지출계획 항목
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ledger_entries_date_idx on public.ledger_entries(scope, entry_date);
create index if not exists ledger_entries_plan_idx on public.ledger_entries(plan_id);
alter table public.ledger_entries enable row level security;
drop policy if exists ledger_entries_all on public.ledger_entries;
create policy ledger_entries_all on public.ledger_entries for all to authenticated
  using (public.current_app_role() in ('owner','staff'))
  with check (public.current_app_role() in ('owner','staff'));`,
  },
  {
    id: "0095",
    name: "가계부 영수증 사진",
    feature: "가계부 기록에 영수증 사진 첨부",
    checks: [{ kind: "column", table: "ledger_entries", column: "photos" }],
    sql: `alter table public.ledger_entries add column if not exists photos jsonb not null default '[]'::jsonb;`,
  },
  {
    id: "0096",
    name: "가계부 반복 지출",
    feature: "매월 자동 입력되는 반복 지출·수입 규칙",
    checks: [
      { kind: "table", table: "ledger_recurrings" },
      { kind: "column", table: "ledger_entries", column: "recurring_id" },
    ],
    sql: `-- 0096 가계부 반복 지출(매월 자동 입력)
create table if not exists public.ledger_recurrings (
  id uuid primary key default gen_random_uuid(),
  scope text not null default '회사',       -- 회사 | 개인
  type text not null default '지출',         -- 지출 | 수입
  category text,
  name text not null,
  amount bigint not null default 0,
  method text,
  brand text,
  memo text,
  day_of_month int not null default 1,       -- 매월 N일 (말일보다 크면 말일)
  start_month text not null,                 -- 'YYYY-MM' 부터
  end_month text,                            -- 'YYYY-MM' 까지 (null = 계속)
  active boolean not null default true,
  skipped_months jsonb not null default '[]'::jsonb, -- 사용자가 삭제한 달(재생성 안 함)
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.ledger_recurrings enable row level security;
drop policy if exists ledger_recurrings_all on public.ledger_recurrings;
create policy ledger_recurrings_all on public.ledger_recurrings for all to authenticated
  using (public.current_app_role() in ('owner','staff'))
  with check (public.current_app_role() in ('owner','staff'));

alter table public.ledger_entries add column if not exists recurring_id uuid references public.ledger_recurrings(id) on delete set null;
alter table public.ledger_entries add column if not exists recurring_month text;
create unique index if not exists ledger_entries_recurring_uniq on public.ledger_entries(recurring_id, recurring_month) where recurring_id is not null;`,
  },
  {
    id: "0100",
    name: "AI 에이전트 정기업무",
    feature: "AI 직원 등록·정기업무 자동 생성·실행",
    checks: [{ kind: "table", table: "agent_routines" }, { kind: "column", table: "todos", column: "routine_id" }],
    sql: `-- supabase/migrations/0100_agent_routines.sql 전체를 SQL Editor에서 실행하세요.`,
  },
  {
    id: "0101",
    name: "AI 직원 22명 + 대표 일일 보고",
    feature: "15명 추가 등록·대표 일일 보고·알림",
    checks: [{ kind: "column", table: "agent_routines", column: "run_last" }],
    sql: `-- supabase/migrations/0101_agent_staff_all.sql 전체를 SQL Editor에서 실행하세요.`,
  },
  {
    id: "0102",
    name: "AI 결과 검토·CS·출고·공구 CRM",
    feature: "AI 결과 승인/반려, CS 문의·출고 입력, 공구 리드",
    checks: [
      { kind: "column", table: "todos", column: "agent_review" },
      { kind: "table", table: "cs_inquiries" },
      { kind: "table", table: "shipments" },
      { kind: "table", table: "crm_leads" },
    ],
    sql: `-- supabase/migrations/0102_platform_upgrade.sql 전체를 SQL Editor에서 실행하세요.`,
  },
  {
    id: "0104",
    name: "팝빌 전자세금계산서",
    feature: "미수금 화면 계산서 즉시 발행, 공급자 업태·종목·담당 이메일",
    checks: [{ kind: "column", table: "corporations", column: "biz_type" }, { kind: "column", table: "receivables", column: "popbill_mgt_key" }],
    sql: `-- supabase/migrations/0104_popbill.sql 전체를 SQL Editor에서 실행하세요.`,
  },
  {
    id: "0105",
    name: "계약서 관리·거래명세서",
    feature: "계약서 등록·파일 보관·만료 알림, 거래명세서 작성·발급",
    checks: [{ kind: "table", table: "contracts" }, { kind: "table", table: "trade_statements" }],
    sql: `-- supabase/migrations/0105_contracts_statements.sql 전체를 SQL Editor에서 실행하세요.`,
  },
  {
    id: "0106",
    name: "계약서 본문(표준 계약서 작성)",
    feature: "AI 표준 계약서 초안 저장·인쇄",
    checks: [{ kind: "column", table: "contracts", column: "body" }],
    sql: `-- supabase/migrations/0106_contract_body.sql 전체를 SQL Editor에서 실행하세요.`,
  },
  {
    id: "0107",
    name: "계산서 직접 입력·발급",
    feature: "미수금과 별개로 계산서를 입력해 팝빌 발급",
    checks: [{ kind: "table", table: "manual_tax_invoices" }],
    sql: `-- supabase/migrations/0107_manual_tax_invoices.sql 전체를 SQL Editor에서 실행하세요.`,
  },
  {
    id: "0108",
    name: "AI 직원 업무 배정·빈도 조정",
    feature: "AI 결과 승인 시 담당자 업무 배정, 조치 없는 결과 자동 완료, 실행 빈도 재조정",
    checks: [{ kind: "column", table: "todos", column: "source_todo_id" }],
    sql: `-- supabase/migrations/0108_ai_dispatch.sql 전체를 SQL Editor에서 실행하세요.`,
  },
  {
    id: "0109",
    name: "급상승 키워드",
    feature: "기준 키워드 검색수 매일 저장, 일주일 전 대비 급상승 키워드 알림",
    checks: [{ kind: "table", table: "keyword_seeds" }, { kind: "table", table: "keyword_snapshots" }],
    sql: `-- supabase/migrations/0109_keyword_trends.sql 전체를 SQL Editor에서 실행하세요.`,
  },
  {
    id: "0110",
    name: "영업현황 구분(주비·무당티·코코보틀·김치 등)",
    feature: "영업현황에서 무당티 외 구분의 판매처·재고 저장, 급상승 키워드 기준 키워드 교체",
    checks: [{ kind: "column", table: "mdt_accounts", column: "line" }],
    sql: `-- supabase/migrations/0110_sales_lines.sql 전체를 SQL Editor에서 실행하세요.`,
  },
  {
    id: "0111",
    name: "영업현황 판매 기록 품목",
    feature: "판매 기록에 품목을 적어 품목별 공급가로 원가 계산",
    checks: [{ kind: "column", table: "mdt_sales", column: "product" }],
    sql: `-- supabase/migrations/0111_sales_products.sql 전체를 SQL Editor에서 실행하세요.`,
  },
  {
    id: "0112",
    name: "판매 채널 매출 연동",
    feature: "스마트스토어·카페24·쿠팡 주문을 매일 가져와 채널별 일 매출 표시",
    checks: [{ kind: "table", table: "channel_sales_daily" }, { kind: "table", table: "channel_sync_log" }],
    sql: `-- supabase/migrations/0112_channel_sales.sql 전체를 SQL Editor에서 실행하세요.`,
  },
  {
    id: "0113",
    name: "테이블허브 기록 저장소",
    feature: "테이블허브(/tablehub) 매출 가져오기·손익·재고·예약·근태 저장",
    checks: [{ kind: "table", table: "th_records" }],
    sql: `-- 테이블허브(외식 통합 운영 앱) 기록 저장소.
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
alter table public.th_records enable row level security;`,
  },
];

export type MigrationStatus = { def: MigrationDef; applied: boolean };

export async function checkMigrations(): Promise<{ statuses: MigrationStatus[]; pendingSql: string }> {
  const svc = createSupabaseServiceClient();

  const runCheck = async (c: Check): Promise<boolean> => {
    try {
      const sel = c.kind === "column" ? c.column : "*";
      const { error } = await svc.from(c.table).select(sel, { head: true, count: "exact" }).limit(1);
      return !error;
    } catch {
      return false;
    }
  };

  const statuses = await Promise.all(
    MIGRATIONS.map(async (def) => {
      const results = await Promise.all(def.checks.map(runCheck));
      return { def, applied: results.every(Boolean) };
    })
  );

  const pending = statuses.filter((s) => !s.applied);
  const pendingSql = pending.length
    ? `-- 운호컴퍼니 — 미적용 마이그레이션 일괄 적용 (여러 번 실행해도 안전)\n\n` +
      pending.map((s) => `-- ${s.def.id} · ${s.def.name}\n${s.def.sql}`).join("\n\n")
    : "";

  return { statuses, pendingSql };
}
