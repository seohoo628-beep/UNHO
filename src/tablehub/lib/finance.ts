// 손익·지표 계산(순수 함수).
import type { Channel, FixedCost, StoreId, StoreSettings, Tx } from "./types";
import { DELIVERY_CHANNELS } from "./types";
import { isSeparatedCategory } from "./bankExpense";

export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (date: string, n: number) => { const d = new Date(date + "T00:00:00"); d.setDate(d.getDate() + n); return ymd(d); };
export const daysInMonth = (month: string) => { const [y, m] = month.split("-").map(Number); return new Date(y, m, 0).getDate(); };

/** 한국 시간 기준 오늘(YYYY-MM-DD). */
export function todayKst(now = new Date()): string {
  return new Date(now.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

export type Period = "일" | "주" | "월" | "년";
export function periodRange(period: Period, base: string): { from: string; to: string } {
  const d = new Date(base + "T00:00:00");
  if (period === "일") return { from: base, to: base };
  if (period === "주") { const dow = (d.getDay() + 6) % 7; const from = addDays(base, -dow); return { from, to: addDays(from, 6) }; }
  if (period === "월") { const m = base.slice(0, 7); return { from: `${m}-01`, to: `${m}-${String(daysInMonth(m)).padStart(2, "0")}` }; }
  return { from: `${base.slice(0, 4)}-01-01`, to: `${base.slice(0, 4)}-12-31` };
}
export const rangeDays = (from: string, to: string) => Math.round((new Date(to + "T00:00:00").getTime() - new Date(from + "T00:00:00").getTime()) / 86400000) + 1;

export interface Summary {
  sales: number; salesCount: number;
  fee: number; feeEstimated: boolean;
  food: number; // 식자재·주류 매입
  labor: number; laborEstimated: boolean;
  fixed: number;
  otherExpense: number;
  profit: number;
  byChannel: Record<string, number>;
  deliverySales: number;
  costRate: number; laborRate: number; feeRate: number; fixedRate: number; profitRate: number;
  // 비영업으로 분리된 출금(대출원리금/이자·계좌간/내부이체·개인/기타출금·법인카드 결제). 기본은 영업손익에서 뺀다.
  nonOpCount: number; nonOpAmount: number;
  // 장부에 실제 임대료·공과금 지출이 있어 더하지 않은 고정비 추정액(이중 합산 방지).
  fixedSkipped: number;
}

const FOOD_CATS = ["식자재", "주류", "음료", "원재료"];
export const isFood = (t: Tx) => t.type === "매입" || FOOD_CATS.some((c) => (t.category || "").includes(c));
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

/** 영업손익 밖의 출금(분리 4분류). */
export const isNonOperatingTx = (t: Pick<Tx, "type" | "category">) => t.type !== "매출" && isSeparatedCategory(t.category || "");
// 장부에 실제로 적힌 고정비성 지출 분류(은행 출금의 임대료/관리비·공과금/통신/렌탈·세금/4대보험 등).
const FIXED_LIKE_CAT = /(임대료|월세|관리비|공과금|통신|인터넷|렌탈|리스|보험|전기|가스|수도|세금|4대보험)/;
export const isFixedLikeExpense = (t: Pick<Tx, "type" | "category">) => t.type !== "매출" && !isNonOperatingTx(t) && FIXED_LIKE_CAT.test(t.category || "");

export interface SummaryInput {
  txs: Tx[];
  fixed: FixedCost[];
  from: string; to: string;
  storeIds: StoreId[];
  laborByStore?: Partial<Record<StoreId, { amount: number; estimated: boolean }>>; // 기간 인건비
  includeNonOperating?: boolean; // true 면 비영업 출금도 비용에 더한다(기본 false = 영업손익에서 제외)
}

export function summarize(i: SummaryInput): Summary {
  const inRange = i.txs.filter((t) => i.storeIds.includes(t.storeId) && t.date >= i.from && t.date <= i.to);
  const sales = inRange.filter((t) => t.type === "매출");
  const nonOp = inRange.filter(isNonOperatingTx);
  // 비영업 출금은 기본으로 영업 비용에서 뺀다(대표 확인 후 includeNonOperating 으로 더해 본다).
  const exp = inRange.filter((t) => t.type !== "매출" && (i.includeNonOperating || !isNonOperatingTx(t)));
  const byChannel: Record<string, number> = {};
  let fee = 0, feeEstimated = false;
  for (const t of sales) {
    const ch = t.channel ?? "홀";
    byChannel[ch] = (byChannel[ch] ?? 0) + t.amount;
    fee += t.fee ?? 0;
    if (t.feeEstimated) feeEstimated = true;
  }
  const salesSum = sales.reduce((a, t) => a + t.amount, 0);
  const food = exp.filter(isFood).reduce((a, t) => a + t.amount, 0);
  const laborTx = exp.filter((t) => !isFood(t) && (t.category || "").includes("인건비")).reduce((a, t) => a + t.amount, 0);
  const otherExpense = exp.filter((t) => !isFood(t) && !(t.category || "").includes("인건비")).reduce((a, t) => a + t.amount, 0);
  // 고정비는 월액을 일할 계산한다. 다만 그 매장·그 달에 실제 고정비성 지출(은행 출금의 임대료·관리비·공과금 등)이
  // 장부에 있으면 그 달의 추정치는 더하지 않는다(같은 돈을 두 번 빼지 않도록). 기간이 그 달의 일부여도 마찬가지다.
  const monthsInRange = new Set<string>();
  for (let d = i.from; d <= i.to; d = addDays(d, 1)) monthsInRange.add(d.slice(0, 7));
  const ledgerFixed = new Set<string>();
  for (const t of i.txs) {
    if (i.storeIds.includes(t.storeId) && isFixedLikeExpense(t) && monthsInRange.has(t.date.slice(0, 7))) ledgerFixed.add(`${t.storeId}|${t.date.slice(0, 7)}`);
  }
  let fixed = 0, fixedSkipped = 0;
  for (const f of i.fixed.filter((f) => i.storeIds.includes(f.storeId))) {
    for (let d = i.from; d <= i.to; ) {
      const month = d.slice(0, 7), dim = daysInMonth(month);
      const monthEnd = `${month}-${String(dim).padStart(2, "0")}`;
      const segEnd = monthEnd < i.to ? monthEnd : i.to;
      const share = (f.monthly * rangeDays(d, segEnd)) / dim;
      if (ledgerFixed.has(`${f.storeId}|${month}`)) fixedSkipped += share; else fixed += share;
      d = addDays(segEnd, 1);
    }
  }
  fixed = Math.round(fixed); fixedSkipped = Math.round(fixedSkipped);
  let labor = laborTx, laborEstimated = false;
  for (const s of i.storeIds) { const l = i.laborByStore?.[s]; if (l) { labor += l.amount; if (l.estimated) laborEstimated = true; } }
  const profit = salesSum - fee - food - labor - fixed - otherExpense;
  const deliverySales = DELIVERY_CHANNELS.reduce((a, c) => a + (byChannel[c] ?? 0), 0);
  return {
    sales: salesSum, salesCount: sales.length, fee, feeEstimated, food, labor, laborEstimated, fixed, otherExpense, profit, byChannel, deliverySales,
    costRate: pct(food, salesSum), laborRate: pct(labor, salesSum), feeRate: pct(fee, deliverySales || salesSum), fixedRate: pct(fixed, salesSum), profitRate: pct(profit, salesSum),
    nonOpCount: nonOp.length, nonOpAmount: nonOp.reduce((a, t) => a + t.amount, 0), fixedSkipped,
  };
}

export function dailySales(txs: Tx[], storeIds: StoreId[], from: string, to: string): { date: string; sales: number; expense: number }[] {
  const out: { date: string; sales: number; expense: number }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push({ date: d, sales: 0, expense: 0 });
  const at = new Map(out.map((o) => [o.date, o]));
  for (const t of txs) {
    if (!storeIds.includes(t.storeId)) continue;
    const o = at.get(t.date);
    if (!o) continue;
    if (t.type === "매출") o.sales += t.amount; else o.expense += t.amount;
  }
  return out;
}

export interface PosMonthPace { net: number; businessDays: number }
/**
 * POS 월별 종합(posmonth)으로 월말 매출을 예상한다. POS 엑셀은 보통 어제까지를 담으므로
 * 지난 (day-1)일 동안의 영업 비율(businessDays ÷ (day-1))로 남은 날의 영업일수를 구해, 영업일 평균에 곱한다.
 * 1일에는 예상하지 않는다(null).
 */
export function posPaceForecast(net: number, businessDays: number, day: number, dim: number): number | null {
  if (day <= 1 || !(net > 0)) return null;
  const covered = day - 1;
  const bd = businessDays > 0 ? businessDays : covered;
  const remainBd = Math.max(0, Math.round(((dim - covered) * bd) / covered));
  return Math.round(net + (net / bd) * remainBd);
}

export interface TargetStatus { target: number; actual: number; rate: number; monthTarget: number; monthActual: number; monthRate: number; forecast: number; source?: "tx" | "pos" }

/** 그 달의 월 매출 목표(원). monthlyTarget(사장님이 정한 월 목표)이 있으면 그 값, 없으면 일 매출 목표 × 그 달 일수. */
export const monthTargetOf = (month: string, s: { dailyTarget: number; monthlyTarget?: number | null }) =>
  s.monthlyTarget && s.monthlyTarget > 0 ? s.monthlyTarget : s.dailyTarget * daysInMonth(month);

/** 그 달 기준 하루 목표(원). 월 목표가 있으면 월 목표 ÷ 그 달 일수(반올림), 없으면 일 매출 목표. */
export const dayTargetOf = (month: string, s: { dailyTarget: number; monthlyTarget?: number | null }) =>
  s.monthlyTarget && s.monthlyTarget > 0 ? Math.round(s.monthlyTarget / daysInMonth(month)) : s.dailyTarget;

/** 일 목표 달성률과 월 누적·월말 예상치. posMonth 가 있으면 월 누적·월말 예상은 POS 원본 실매출 기준으로 낸다.
 *  monthlyTarget 이 있으면 월 목표는 그 값(예: 대운목장 1억), 일 목표는 월 목표 ÷ 그 달 일수. */
export function targetStatus(txs: Tx[], storeId: StoreId, date: string, dailyTarget: number, posMonth?: PosMonthPace | null, monthlyTarget?: number | null): TargetStatus {
  const month = date.slice(0, 7);
  const dim = daysInMonth(month);
  const day = Number(date.slice(8, 10));
  const sales = txs.filter((t) => t.storeId === storeId && t.type === "매출");
  const actual = sales.filter((t) => t.date === date).reduce((a, t) => a + t.amount, 0);
  const monthly = monthlyTarget && monthlyTarget > 0 ? monthlyTarget : 0;
  const dayTarget = monthly ? Math.round(monthly / dim) : dailyTarget;
  const monthTarget = monthly || dailyTarget * dim;
  if (posMonth && posMonth.net > 0) {
    const monthActual = posMonth.net;
    const forecast = posPaceForecast(monthActual, posMonth.businessDays, day, dim) ?? 0;
    return { target: dayTarget, actual, rate: pct(actual, dayTarget), monthTarget, monthActual, monthRate: pct(monthActual, monthTarget), forecast, source: "pos" };
  }
  const monthActual = sales.filter((t) => t.date.startsWith(month) && t.date <= date).reduce((a, t) => a + t.amount, 0);
  return { target: dayTarget, actual, rate: pct(actual, dayTarget), monthTarget, monthActual, monthRate: pct(monthActual, monthTarget), forecast: Math.round((monthActual / day) * dim), source: "tx" };
}

export interface Alert { storeId: StoreId; level: "warn" | "info"; text: string }

/**
 * 그 매장·그 날(또는 달 YYYY-MM)이 POS 월별 종합(posmonth, 실매출>0)에 들어 있는지.
 * 월별 POS만 있고 일별 장부(tx)가 없는 달은 「매출 미입력」 경고를 띄우지 않는다(이중 경고·오탐 방지).
 */
export function posMonthCovers(records: readonly { storeId: StoreId; month: string; net: number }[] | null | undefined, storeId: StoreId, dateOrMonth: string): boolean {
  if (!records?.length) return false;
  const month = dateOrMonth.slice(0, 7);
  return records.some((r) => r.storeId === storeId && r.month === month && r.net > 0);
}

/** 이상 징후: 미입력 매장, 같은 요일 평균 대비 하락, 원가율 상한 초과. date는 점검 기준일(보통 어제).
 *  posMonths 를 주면 그 달이 POS 월별 종합에 있는 매장은 미입력 경고에서 뺀다. */
export function detectAlerts(txs: Tx[], settings: StoreSettings[], date: string, names: Record<string, string>, posMonths?: readonly { storeId: StoreId; month: string; net: number }[] | null): Alert[] {
  const out: Alert[] = [];
  for (const st of settings) {
    const s = st.storeId;
    const sales = txs.filter((t) => t.storeId === s && t.type === "매출");
    const dayOf = (d: string) => sales.filter((t) => t.date === d).reduce((a, t) => a + t.amount, 0);
    const today = dayOf(date);
    const prev = [7, 14, 21, 28].map((n) => dayOf(addDays(date, -n))).filter((v) => v > 0);
    if (today === 0) {
      if (sales.length && !posMonthCovers(posMonths, s, date)) out.push({ storeId: s, level: "warn", text: `${names[s] ?? s}: ${date.slice(5)} 매출이 입력되지 않았습니다` });
      continue;
    }
    if (prev.length >= 2) {
      const avg = prev.reduce((a, b) => a + b, 0) / prev.length;
      const drop = Math.round((1 - today / avg) * 100);
      if (drop >= (st.dropAlert || 20)) out.push({ storeId: s, level: "warn", text: `${names[s] ?? s}: 같은 요일 평균보다 매출 ${drop}% 낮음` });
    }
    const from = addDays(date, -6);
    const wk = summarize({ txs, fixed: [], from, to: date, storeIds: [s] });
    if (wk.sales > 0 && wk.food > 0 && wk.costRate > (st.costCap || 38)) out.push({ storeId: s, level: "warn", text: `${names[s] ?? s}: 최근 7일 식자재 원가율 ${wk.costRate}% (상한 ${st.costCap || 38}%)` });
  }
  return out;
}

export const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
export const man = (n: number) => (Math.abs(n) >= 10000 ? `${Math.round(n / 10000).toLocaleString("ko-KR")}만` : `${Math.round(n).toLocaleString("ko-KR")}`);

export interface PnlRow { label: string; amount: number; rate: number | null; note?: string; strong?: boolean }
/** 손익 표 행. rate 는 매출 대비 비율(%)로, 매출이 0이면 null(화면에서 「—」). 매출 행도 매출이 있을 때만 100%다. */
export function pnlRows(s: Summary): PnlRow[] {
  const r = (a: number) => (s.sales > 0 ? Math.round((a / s.sales) * 1000) / 10 : null);
  return [
    { label: "매출", amount: s.sales, rate: r(s.sales), strong: true },
    { label: "배달 수수료", amount: -s.fee, rate: r(s.fee), note: s.feeEstimated ? "일부 추정" : undefined },
    { label: "식자재 원가", amount: -s.food, rate: r(s.food) },
    { label: "인건비", amount: -s.labor, rate: r(s.labor), note: s.laborEstimated ? "추정" : undefined },
    { label: "고정비", amount: -s.fixed, rate: r(s.fixed), note: s.fixedSkipped > 0 ? "실제 지출 있는 달 제외" : "월액 ÷ 그 달 일수" },
    { label: "기타 지출", amount: -s.otherExpense, rate: r(s.otherExpense) },
    { label: "영업이익(추정)", amount: s.profit, rate: r(s.profit), strong: true, note: "세금 미반영" },
  ];
}

export function channelMix(byChannel: Record<string, number>): { channel: Channel | string; amount: number; share: number }[] {
  const total = Object.values(byChannel).reduce((a, b) => a + b, 0);
  return Object.entries(byChannel).sort((a, b) => b[1] - a[1]).map(([channel, amount]) => ({ channel, amount, share: pct(amount, total) }));
}

// ── 월별 추이·결제수단 구분 ─────────────────────────────────
export interface MonthPoint { month: string; sales: number; expense: number; diff: number | null }
/** endMonth(YYYY-MM)까지 n개월의 월별 매출·지출. diff 는 전월 대비 매출 증감률(%), 전월 매출이 없으면 null. */
export function monthlySales(txs: Tx[], storeIds: StoreId[], endMonth: string, n = 12): MonthPoint[] {
  const [ey, em] = endMonth.split("-").map(Number);
  const months: string[] = [];
  for (let i = n - 1; i >= 0; i--) { const d = new Date(Date.UTC(ey, em - 1 - i, 1)); months.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`); }
  const at = new Map(months.map((m) => [m, { month: m, sales: 0, expense: 0, diff: null as number | null }]));
  for (const t of txs) {
    if (!storeIds.includes(t.storeId)) continue;
    const o = at.get(t.date.slice(0, 7));
    if (!o) continue;
    if (t.type === "매출") o.sales += t.amount; else o.expense += t.amount;
  }
  const out = months.map((m) => at.get(m)!);
  out.forEach((o, i) => { const prev = i > 0 ? out[i - 1].sales : 0; o.diff = prev > 0 ? Math.round(((o.sales - prev) / prev) * 1000) / 10 : null; });
  return out;
}

export type PayGroup = "카드" | "현금" | "배달앱" | "기타";
export function payGroup(t: Tx): PayGroup {
  const p = (t.pay ?? "").replace(/\s/g, "");
  if (p.includes("배달") || (!p && DELIVERY_SET.has(t.channel ?? ""))) return "배달앱";
  if (p.includes("카드")) return "카드";
  if (p.includes("현금")) return "현금";
  return "기타";
}
const DELIVERY_SET = new Set<string>(["배민", "쿠팡이츠", "요기요", "땡겨요"]);
export interface SalesSplit { total: number; hall: number; delivery: number; pay: Record<PayGroup, number> }
/** 기간 매출을 홀(홀·포장·기타)과 배달, 결제수단별로 나눈다. */
export function salesSplit(txs: Tx[], storeIds: StoreId[], from: string, to: string): SalesSplit {
  const out: SalesSplit = { total: 0, hall: 0, delivery: 0, pay: { 카드: 0, 현금: 0, 배달앱: 0, 기타: 0 } };
  for (const t of txs) {
    if (t.type !== "매출" || !storeIds.includes(t.storeId) || t.date < from || t.date > to) continue;
    out.total += t.amount;
    if (DELIVERY_SET.has(t.channel ?? "")) out.delivery += t.amount; else out.hall += t.amount;
    out.pay[payGroup(t)] += t.amount;
  }
  return out;
}

// ── 매장 비교 ───────────────────────────────────────────────
export interface StoreCompareRow { storeId: StoreId; sales: number; profit: number; costRate: number; laborRate: number; feeRate: number; profitRate: number; worst: string[]; best: string[] }
/** 매장별 요약을 나란히 놓고, 항목마다 가장 나쁜·좋은 매장을 표시한다(매출이 있는 매장이 둘 이상일 때만). */
export function storeCompare(rows: { storeId: StoreId; sum: Summary }[]): StoreCompareRow[] {
  const out: StoreCompareRow[] = rows.map(({ storeId, sum }) => ({ storeId, sales: sum.sales, profit: sum.profit, costRate: sum.costRate, laborRate: sum.laborRate, feeRate: sum.feeRate, profitRate: sum.profitRate, worst: [], best: [] }));
  const live = out.filter((r) => r.sales > 0);
  if (live.length < 2) return out;
  const mark = (key: "sales" | "costRate" | "laborRate" | "profitRate", higherIsBetter: boolean) => {
    // 원가율·인건비율이 0 이면 기록이 없는 매장이라 비교에서 뺀다.
    const pool = key === "costRate" || key === "laborRate" ? live.filter((r) => r[key] > 0) : live;
    if (pool.length < 2) return;
    const vals = pool.map((r) => r[key]);
    const hi = Math.max(...vals), lo = Math.min(...vals);
    if (hi === lo) return;
    for (const r of pool) {
      if (r[key] === (higherIsBetter ? lo : hi)) r.worst.push(key);
      if (r[key] === (higherIsBetter ? hi : lo)) r.best.push(key);
    }
  };
  mark("sales", true); mark("costRate", false); mark("laborRate", false); mark("profitRate", true);
  return out;
}
