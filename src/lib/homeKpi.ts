/**
 * 운호컴퍼니 홈 KPI — 순수 계산만 둔다(화면·테스트가 함께 쓴다).
 *
 * 매출·주문은 판매 채널 매출 연동 테이블(channel_sales_daily)에서 온다.
 * 직접 API 키가 없어도 운호 ERP 동기화(channel_sales_daily)로 실매출 행·성공 기록이 들어와 있으면
 * "ERP 연동"으로 표시하고 금액을 보여 준다. 공구(groupbuy)는 공구 발주서 집계가 들어오면 "발주서 반영"으로
 * 표시한다. 어느 쪽도 없는 채널은 숫자를 만들어 내지 않고 "미연동"(공구는 "기록 전")으로 둔다.
 * 지연 업무는 30일 넘게 지난 항목을 홈 기본 화면에서 빼고 보관함 건수만 센다.
 */

export type ChannelKey = "smartstore" | "cafe24" | "coupang";
export type HomeChannelKey = ChannelKey | "groupbuy";

export type HomeSaleRow = {
  channel: string;
  sale_date: string;
  orders: number | null;
  qty?: number | null;
  revenue: number | null;
  canceled?: number | null;
  fetched_at?: string | null;
};

export type HomeSyncLog = {
  channel: string;
  ran_at: string;
  ok: boolean;
  message: string | null;
};

export type ChannelConfigured = Record<ChannelKey, boolean>;

export type ChannelState = "connected" | "unlinked" | "error";
/** 매출 출처 — 직접 채널 API(api) / 운호 ERP 실주문 동기화(erp) / 공구 발주서 집계(invoice) / 없음(none). */
export type ChannelSource = "api" | "erp" | "invoice" | "none";

export type ChannelPerformance = {
  key: HomeChannelKey;
  label: string;
  /** 연동 여부 — 직접 API 키가 있거나, ERP 동기화처럼 실제 매출 행·성공 실행 기록이 있으면 true. */
  linked: boolean;
  source: ChannelSource;
  state: ChannelState;
  stateLabel: string;
  todayRevenue: number | null;
  monthRevenue: number | null;
  monthOrders: number | null;
  sharePct: number | null;
  lastSyncAt: string | null;
  lastMessage: string | null;
};

export type HomeChannelSummary = {
  today: string;
  todayRevenue: number | null;
  monthRevenue: number | null;
  todayOrders: number | null;
  monthOrders: number | null;
  hasData: boolean;
  connectedCount: number;
  lastSyncedAt: string | null;
  channels: ChannelPerformance[];
};

export const HOME_CHANNEL_DEFS: { key: HomeChannelKey; label: string }[] = [
  { key: "smartstore", label: "스마트스토어" },
  { key: "cafe24", label: "카페24 자사몰" },
  { key: "coupang", label: "쿠팡" },
  { key: "groupbuy", label: "공구" },
];

const num = (v: unknown) => (v == null || v === "" ? 0 : Number(v) || 0);
const isBackendChannel = (c: string): c is ChannelKey => c === "smartstore" || c === "cafe24" || c === "coupang";

/** 오늘 포함 최근 n일 날짜 목록(오래된 날부터). */
export function addDays(date: string, n: number): string {
  return new Date(Date.parse(date + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
}

function latestIso(values: (string | null | undefined)[]): string | null {
  let best: string | null = null;
  let bestMs = -Infinity;
  for (const v of values) {
    if (!v) continue;
    const t = Date.parse(v);
    if (Number.isNaN(t)) continue;
    if (t > bestMs) { bestMs = t; best = v; }
  }
  return best;
}

/**
 * channel_sales_daily 행 + 채널 연동 상태 + 마지막 실행 기록으로 홈의 매출 요약을 만든다.
 * 실적 행이 하나도 없으면 null 을 돌려준다(화면에서 0원이 아니라 "—"로 정직하게 표시).
 * rows 는 월 경계로 자르지 않고 최근 행을 넘긴다 — 월초에 이번 달 행이 아직 없어도 지난달까지의 실적·연동이
 * 있으면 이번 달·오늘 합계를 0원으로 보여 주고(첫 동기화 대기가 아님), 한 번도 실적이 없는 채널만 null 로 둔다.
 */
export function buildHomeChannelSummary({
  rows,
  logs,
  configured,
  today,
}: {
  rows: HomeSaleRow[];
  logs: HomeSyncLog[];
  configured: ChannelConfigured;
  today: string;
}): HomeChannelSummary {
  const month = today.slice(0, 7);
  const valid = rows.filter((r) => r && typeof r.sale_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.sale_date));
  const monthRows = valid.filter((r) => r.sale_date.startsWith(month));
  const todayRows = valid.filter((r) => r.sale_date === today);
  // 실적 행이 하나라도 있으면 데이터가 있는 것이다(호출부가 월 경계로 자르지 않고 최근 행을 넘긴다).
  // 월초(1일)라 이번 달 행이 아직 없어도 '—·첫 동기화 대기'가 아니라 0원으로 보여 주기 위함이다.
  const hasData = valid.length > 0;

  const sumRev = (list: HomeSaleRow[]) => list.reduce((s, r) => s + num(r.revenue), 0);
  const sumOrders = (list: HomeSaleRow[]) => list.reduce((s, r) => s + num(r.orders), 0);

  const monthRevenue = hasData ? sumRev(monthRows) : null;
  const monthOrders = hasData ? sumOrders(monthRows) : null;
  const todayRevenue = hasData ? sumRev(todayRows) : null;
  const todayOrders = hasData ? sumOrders(todayRows) : null;

  const latestLog = (channel: HomeChannelKey): HomeSyncLog | null => {
    const list = logs.filter((l) => l && l.channel === channel).sort((a, b) => String(b.ran_at).localeCompare(String(a.ran_at)));
    return list[0] ?? null;
  };

  const channels: ChannelPerformance[] = HOME_CHANNEL_DEFS.map(({ key, label }) => {
    const apiLinked = isBackendChannel(key) && !!configured[key];
    const log = latestLog(key);
    const chMonth = monthRows.filter((r) => r.channel === key);
    const chToday = todayRows.filter((r) => r.channel === key);
    // 이 채널이 한 번이라도 실적을 남긴 적이 있는지(이번 달이 아니어도) — 있으면 이번 달·오늘 합계는 0원으로 확정한다.
    const hasRows = valid.some((r) => r.channel === key);
    const logOk = !!log?.ok;
    // 직접 API 키가 없어도 ERP 동기화로 실제 매출 행·성공 실행 기록이 있으면 연동으로 본다(예: 스마트스토어).
    // 키도 없고 행도 기록도 없는 채널은 숫자를 지어내지 않고 미연동(공구는 기록 전)으로 둔다.
    const linked = apiLinked || hasRows || logOk;
    const source: ChannelSource = apiLinked ? "api" : linked ? (key === "groupbuy" ? "invoice" : "erp") : "none";
    const state: ChannelState = !linked ? "unlinked" : log && !log.ok ? "error" : "connected";
    const stateLabel =
      state === "unlinked"
        ? (key === "groupbuy" ? "기록 전" : "미연동")
        : state === "error"
          ? "동기화 오류"
          : source === "invoice"
            ? "발주서 반영"
            : source === "erp"
              ? "ERP 연동"
              : "연동됨";
    const chMonthRev = linked && hasRows ? sumRev(chMonth) : null;
    return {
      key,
      label,
      linked,
      source,
      state,
      stateLabel,
      todayRevenue: linked && hasRows ? sumRev(chToday) : null,
      monthRevenue: chMonthRev,
      monthOrders: linked && hasRows ? sumOrders(chMonth) : null,
      sharePct: chMonthRev != null && monthRevenue ? Math.round((chMonthRev / monthRevenue) * 100) : null,
      lastSyncAt: log?.ran_at ?? null,
      lastMessage: log?.message ?? null,
    };
  });

  const connectedCount = channels.filter((c) => c.key !== "groupbuy" && c.linked).length;
  return {
    today,
    todayRevenue,
    monthRevenue,
    todayOrders,
    monthOrders,
    hasData,
    connectedCount,
    lastSyncedAt: latestIso([...valid.map((r) => r.fetched_at), ...logs.map((l) => l.ran_at)]),
    channels,
  };
}

export type DueItemLike = { id: string; text: string; due: string; kind: string; href: string };

export type DuePartition = {
  /** 홈 기본 화면에 보일 오늘·이번 주 핵심 (최대 topN개, 급한 순). */
  top: DueItemLike[];
  /** 최근 30일 이내 지연 건수 */
  recentOverdue: number;
  /** 오늘부터 7일 이내 마감 건수 */
  dueSoon: number;
  activeTotal: number;
  /** 30일 넘게 지난 지연 — 보관함으로 접고 건수만 보여 준다. */
  archivedCount: number;
};

/**
 * 마감 항목을 "지금 볼 것"과 "오래된 지연 보관함"으로 나눈다.
 * - due < today-30일 → archivedCount (목록은 홈에 내보내지 않는다)
 * - today-30일 ≤ due ≤ today+7일 → active (급한 순 = due 오름차순) → 상위 topN
 * - due > today+7일 → 아직 홈 대상이 아님
 */
export function partitionDueItems(
  items: DueItemLike[],
  today: string,
  opts: { topN?: number; windowDays?: number; archiveAfterDays?: number } = {}
): DuePartition {
  const topN = opts.topN ?? 3;
  const windowDays = opts.windowDays ?? 7;
  const archiveAfterDays = opts.archiveAfterDays ?? 30;
  const activeFrom = addDays(today, -archiveAfterDays);
  const windowTo = addDays(today, windowDays);

  const active: DueItemLike[] = [];
  let archivedCount = 0;
  for (const it of items) {
    if (!it || !/^\d{4}-\d{2}-\d{2}$/.test(it.due ?? "")) continue;
    if (it.due < activeFrom) { archivedCount += 1; continue; }
    if (it.due > windowTo) continue;
    active.push(it);
  }
  // Top N 은 "오늘·이번 주"(오늘부터 7일 이내)를 먼저, 자리가 남으면 최근 지연을 최신 순으로 채운다.
  // 30일 가까이 된 지연만 잔뜩 보여 주지 않게 하기 위함이다.
  const soon = active.filter((i) => i.due >= today).sort((a, b) => a.due.localeCompare(b.due) || String(a.text).localeCompare(String(b.text), "ko"));
  const late = active.filter((i) => i.due < today).sort((a, b) => b.due.localeCompare(a.due) || String(a.text).localeCompare(String(b.text), "ko"));
  return {
    top: [...soon, ...late].slice(0, Math.max(0, topN)),
    recentOverdue: late.length,
    dueSoon: soon.length,
    activeTotal: active.length,
    archivedCount,
  };
}

/** 한국어 원화 표기 — 값이 없으면 빈 문자열이 아니라 null 을 돌려줘 호출부가 "—"를 고르게 한다. */
export function formatWon(n: number | null | undefined): string | null {
  if (n == null || Number.isNaN(Number(n))) return null;
  return Math.round(Number(n)).toLocaleString("ko-KR") + "원";
}
