// 「전 매장 신호등·랭킹」 보드 계산(순수 함수).
// · 대표(owner)·마스터(master) 가운데 다점포 권한(매장 2곳 이상, master 는 전체)에게만 허용한다.
// · staff·manager 등 그 외 역할은 숫자를 하나도 만들지 않는다(rows 는 빈 배열).
// · 모든 숫자는 기록(tx·fixed·staff·attendance·shift·posmonth)에서만 계산하고,
//   기록이 없는 매장은 「데이터 없음」·「—」로 둔다(가짜 숫자 금지).
import { addDays, daysInMonth, summarize, type Summary } from "./finance";
import { estimateLaborWithLedger } from "./payroll";
import { withPosSales } from "./posMonth";
import { STORES } from "./stores";
import type { AnyRecord, Attendance, FixedCost, PosMonth, Role, Shift, Staff, StoreId, StoreSettings, Tx } from "./types";

export type HqSignal = "green" | "yellow" | "red" | "none";
export type HqSortKey = "sales" | "profitRate" | "costRate" | "laborRate";

/** 전 매장 보드는 매장 2곳 이상을 맡은 대표(본사) 계정부터. */
export const HQ_MIN_STORES = 2;

/** 신호등 기준(대표 지시): 원가율 38%↑ · 인건비율 35%↑ · 영업이익률 0%↓ · 마감 미제출 → 빨강. */
export const HQ_THRESHOLDS = {
  costRed: 38,
  costYellow: 35,
  laborRed: 35,
  laborYellow: 30,
  profitRed: 0,
  profitYellow: 5,
} as const;

export const HQ_SORT_KEYS: readonly HqSortKey[] = ["sales", "profitRate", "costRate", "laborRate"];
export const HQ_SORT_LABEL: Record<HqSortKey, string> = {
  sales: "매출순",
  profitRate: "이익률순",
  costRate: "원가율순",
  laborRate: "인건비율순",
};
export const HQ_SIGNAL_LABEL: Record<HqSignal, string> = {
  green: "양호",
  yellow: "주의",
  red: "개선 필요",
  none: "데이터 없음",
};

export interface HqAccess {
  allowed: boolean;
  reason: string;
}

/**
 * 전 매장 신호등·랭킹 접근 권한.
 * - master(플랫폼 대표): 항상 허용(전체 매장).
 * - owner(매장 대표): 매장을 2곳 이상 맡은 다점포(프랜차이즈 본사)만 허용.
 * - manager·staff·guest·빈 값: 거부.
 */
export function hqBoardAccess(role: Role | string | null | undefined, stores: readonly string[] | null | undefined): HqAccess {
  const r = String(role ?? "");
  if (r === "master") return { allowed: true, reason: "" };
  const n = (stores ?? []).filter(Boolean).length;
  if (r === "owner") {
    if (n >= HQ_MIN_STORES) return { allowed: true, reason: "" };
    return { allowed: false, reason: "전 매장 보드는 매장을 2곳 이상 맡은 대표(프랜차이즈 본사) 계정에서만 열립니다." };
  }
  return { allowed: false, reason: "프랜차이즈 본사·대표(다점포) 권한에서만 볼 수 있습니다." };
}

export interface HqStoreRow {
  storeId: StoreId;
  name: string;
  signal: HqSignal;
  /** 빨강·노랑 사유(등급 높은 순) */
  reasons: string[];
  /** 이 매장에 기록(tx·posmonth)이 하나라도 있는지 */
  data: boolean;
  /** 당월 실매출(1일~오늘). 기록이 없으면 null → 화면은 「—」 */
  currentSales: number | null;
  /** 전월 실매출(지난달). 기록이 없으면 null */
  prevSales: number | null;
  /** 전월 대비 %(양쪽 다 POS 원본이면 POS 합계끼리, 아니면 전월 같은 기간 장부 기준). 비교할 기록이 없으면 null */
  salesDeltaPct: number | null;
  salesSource: "pos" | "tx" | null;
  /** 당월 원가율(%) */
  costRate: number | null;
  /** 당월 인건비율(%) */
  laborRate: number | null;
  /** 당월 영업이익(추정) */
  profit: number | null;
  /** 당월 영업이익률(%) */
  profitRate: number | null;
  /** 오늘 마감(매출 기록) 제출 여부. 데이터가 없는 매장은 null → 「—」 */
  closedToday: boolean | null;
}

export interface HqBoard {
  allowed: boolean;
  reason: string;
  today: string;
  /** 당월 YYYY-MM */
  month: string;
  /** 전월 YYYY-MM */
  prevMonth: string;
  rows: HqStoreRow[];
}

export interface HqBoardInput {
  role: Role | string | null | undefined;
  stores: readonly StoreId[];
  today: string; // YYYY-MM-DD (KST)
  records: readonly AnyRecord[];
}

/** "2026-12" → n개월 전 "YYYY-MM" */
export function shiftMonthKey(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function storeNameOf(storeId: StoreId, records: readonly AnyRecord[]): string {
  const st = records.find((r) => r.kind === "settings" && r.storeId === storeId) as StoreSettings | undefined;
  const nm = st?.storeName?.trim();
  if (nm) return nm;
  return STORES.find((s) => s.id === storeId)?.name ?? String(storeId);
}

const pctChange = (cur: number, prev: number): number | null => (prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : null);

function emptyRow(storeId: StoreId, name: string): HqStoreRow {
  return {
    storeId, name, signal: "none", reasons: [], data: false,
    currentSales: null, prevSales: null, salesDeltaPct: null, salesSource: null,
    costRate: null, laborRate: null, profit: null, profitRate: null, closedToday: null,
  };
}

function buildRow(storeId: StoreId, records: readonly AnyRecord[], today: string, month: string, prevMonth: string): HqStoreRow {
  const name = storeNameOf(storeId, records);
  const mine = records.filter((r) => r.storeId === storeId);
  const txs = mine.filter((r) => r.kind === "tx") as Tx[];
  const fixed = mine.filter((r) => r.kind === "fixed") as FixedCost[];
  const staff = mine.filter((r) => r.kind === "staff") as Staff[];
  const attendance = mine.filter((r) => r.kind === "attendance") as Attendance[];
  const shifts = mine.filter((r) => r.kind === "shift") as Shift[];
  const posMonths = mine.filter((r) => r.kind === "posmonth") as PosMonth[];
  const settings = mine.find((r) => r.kind === "settings") as StoreSettings | undefined;

  const hasTx = txs.length > 0;
  const hasPos = posMonths.some((p) => p.net > 0);
  if (!hasTx && !hasPos) return emptyRow(storeId, name);

  const day = Number(today.slice(8, 10));
  const dimPrev = daysInMonth(prevMonth);
  const curFrom = `${month}-01`, curTo = today;
  const prevFrom = `${prevMonth}-01`;
  const prevToFull = `${prevMonth}-${String(dimPrev).padStart(2, "0")}`;
  const prevToSame = `${prevMonth}-${String(Math.min(dimPrev, day)).padStart(2, "0")}`;

  // ── 당월(1일~오늘): 손익·빨간펜 진단서와 같은 엔진(summarize + POS 월별 실매출)을 쓴다 ──
  const curLabor = estimateLaborWithLedger(txs, storeId, staff, attendance, shifts, curFrom, curTo, daysInMonth);
  let cur: Summary = summarize({ txs, fixed, from: curFrom, to: curTo, storeIds: [storeId], laborByStore: { [storeId]: curLabor } });
  const curPos = posMonths.find((p) => p.month === month && p.net > 0) ?? null;
  if (curPos) cur = withPosSales(cur, curPos.net);

  // ── 전월(지난달 전체) ──
  const prevLabor = estimateLaborWithLedger(txs, storeId, staff, attendance, shifts, prevFrom, prevToFull, daysInMonth);
  let prev: Summary = summarize({ txs, fixed, from: prevFrom, to: prevToFull, storeIds: [storeId], laborByStore: { [storeId]: prevLabor } });
  const prevPos = posMonths.find((p) => p.month === prevMonth && p.net > 0) ?? null;
  if (prevPos) prev = withPosSales(prev, prevPos.net);

  const curHasSales = cur.sales > 0;
  const prevHasSales = prev.sales > 0;
  const currentSales = curHasSales ? cur.sales : null;
  const prevSales = prevHasSales ? prev.sales : null;

  // 전월 대비 % — 홈「이번 달」 KPI 와 같은 규칙: 양쪽 다 POS 원본이면 POS 합계끼리, 아니면 전월 같은 기간의 장부 매출과 비교한다.
  let salesDeltaPct: number | null = null;
  if (curHasSales) {
    if (curPos && prevPos) salesDeltaPct = pctChange(cur.sales, prevPos.net);
    else {
      const prevSame = summarize({ txs, fixed: [], from: prevFrom, to: prevToSame, storeIds: [storeId] }).sales;
      salesDeltaPct = pctChange(cur.sales, prevSame);
    }
  }

  // 오늘 마감 제출 = 오늘 날짜의 매출 기록이 있는지.
  const closedToday = txs.some((t) => t.date === today && t.type === "매출" && t.amount > 0);
  // 최근(14일) 매출이 있거나 이번 달 POS 원본이 있는 매장만 「오늘 마감 미제출」을 신호로 본다(오래 쉬는 매장 오탐 방지).
  const recentFrom = addDays(today, -13);
  const recentlyActive = txs.some((t) => t.type === "매출" && t.date >= recentFrom && t.date <= today) || !!curPos;

  const costRate = curHasSales ? cur.costRate : null;
  const laborRate = curHasSales ? cur.laborRate : null;
  const profit = curHasSales ? cur.profit : null;
  const profitRate = curHasSales ? cur.profitRate : null;

  // 비용 기록이 하나도 없으면 원가율 0%·이익률 100% 로 「양호」가 되므로, 판단 보류(노랑)로 둔다.
  const hasExpense = cur.food + cur.labor + cur.fixed + cur.otherExpense + cur.fee > 0;

  const costRed = settings?.costCap && settings.costCap > 0 ? settings.costCap : HQ_THRESHOLDS.costRed;
  const costYellow = Math.max(HQ_THRESHOLDS.costYellow, costRed - 3);
  const red: string[] = [];
  const yellow: string[] = [];
  if (curHasSales) {
    if (!hasExpense) {
      yellow.push("지출 기록이 없어 원가율·이익률 판단 보류");
    } else {
      if (costRate! >= costRed) red.push(`원가율 ${costRate}% (기준 ${costRed}% 이상)`);
      else if (costRate! >= costYellow) yellow.push(`원가율 ${costRate}% (기준 ${costYellow}% 이상)`);
      if (laborRate! >= HQ_THRESHOLDS.laborRed) red.push(`인건비율 ${laborRate}% (기준 ${HQ_THRESHOLDS.laborRed}% 이상)`);
      else if (laborRate! >= HQ_THRESHOLDS.laborYellow) yellow.push(`인건비율 ${laborRate}% (기준 ${HQ_THRESHOLDS.laborYellow}% 이상)`);
      if (profitRate! <= HQ_THRESHOLDS.profitRed) red.push(`영업이익률 ${profitRate}% (기준 ${HQ_THRESHOLDS.profitRed}% 이하)`);
      else if (profitRate! < HQ_THRESHOLDS.profitYellow) yellow.push(`영업이익률 ${profitRate}% (기준 ${HQ_THRESHOLDS.profitYellow}% 미만)`);
    }
  }
  if (!closedToday && recentlyActive) red.push("오늘 마감 미제출");

  const signal: HqSignal = red.length ? "red" : yellow.length ? "yellow" : "green";
  return {
    storeId, name, signal, reasons: [...red, ...yellow], data: true,
    currentSales, prevSales, salesDeltaPct, salesSource: curHasSales ? (curPos ? "pos" : "tx") : null,
    costRate, laborRate, profit, profitRate, closedToday,
  };
}

/**
 * 전 매장 보드 계산. 권한이 없으면 기록을 보지 않고 빈 rows 를 돌려준다.
 * (호출부가 다른 매장 기록을 넘겨도 권한 없는 역할은 숫자를 만들지 않는다.)
 */
export function buildHqBoard(input: HqBoardInput): HqBoard {
  const month = input.today.slice(0, 7);
  const prevMonth = shiftMonthKey(month, -1);
  const access = hqBoardAccess(input.role, input.stores);
  const base: HqBoard = { allowed: access.allowed, reason: access.reason, today: input.today, month, prevMonth, rows: [] };
  if (!access.allowed) return base;
  const stores = [...new Set(input.stores)];
  const scoped = input.records.filter((r) => stores.includes(r.storeId));
  return { ...base, rows: stores.map((s) => buildRow(s, scoped, input.today, month, prevMonth)) };
}

/** 신호등별 매장 수. */
export function signalCounts(rows: readonly HqStoreRow[]): Record<HqSignal, number> {
  const out: Record<HqSignal, number> = { red: 0, yellow: 0, green: 0, none: 0 };
  for (const r of rows) out[r.signal] += 1;
  return out;
}

/** 정렬: 매출순·이익률순은 큰 순, 원가율순·인건비율순은 낮은 순. 숫자가 없는(데이터 없음) 매장은 항상 뒤로. */
export function sortHqRows(rows: readonly HqStoreRow[], key: HqSortKey): HqStoreRow[] {
  const val = (r: HqStoreRow): number | null => (key === "sales" ? r.currentSales : key === "profitRate" ? r.profitRate : key === "costRate" ? r.costRate : r.laborRate);
  const asc = key === "costRate" || key === "laborRate";
  return rows.slice().sort((a, b) => {
    const va = val(a), vb = val(b);
    if (va == null && vb == null) return a.name.localeCompare(b.name, "ko");
    if (va == null) return 1;
    if (vb == null) return -1;
    if (va !== vb) return asc ? va - vb : vb - va;
    return a.name.localeCompare(b.name, "ko");
  });
}

const SIGNAL_ORDER: Record<HqSignal, number> = { red: 0, yellow: 1, green: 2, none: 3 };

/** 하위(우선 점검) 매장: 빨강 → 노랑 → 초록 순, 같은 등급이면 영업이익률이 낮은 매장부터. 데이터 없는 매장은 뺀다. */
export function inspectionTargets(rows: readonly HqStoreRow[], n = 3): HqStoreRow[] {
  return rows
    .filter((r) => r.signal !== "none")
    .slice()
    .sort((a, b) => SIGNAL_ORDER[a.signal] - SIGNAL_ORDER[b.signal]
      || (a.profitRate ?? 999) - (b.profitRate ?? 999)
      || (b.costRate ?? -1) - (a.costRate ?? -1)
      || (b.laborRate ?? -1) - (a.laborRate ?? -1)
      || a.name.localeCompare(b.name, "ko"))
    .slice(0, Math.max(0, n));
}

// ── 표시용 포맷(순수 함수) ────────────────────────────────────
export function formatHqWon(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return `${Math.round(n).toLocaleString("ko-KR")}원`;
}

export function formatHqPct(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return `${n}%`;
}

export function formatHqDelta(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "전월 비교 기록 없음";
  const sign = n > 0 ? "+" : n < 0 ? "−" : "";
  return `전월 대비 ${sign}${Math.abs(n)}%`;
}

/** 랭킹 카드에 보여 줄 상대 점검 사유(최대 1개). 사유가 없으면 빈 문자열. */
export function mainReason(row: HqStoreRow): string {
  if (row.signal === "none") return "기록이 아직 없습니다";
  return row.reasons[0] ?? "기준 이내";
}
