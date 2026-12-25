// 매출 분석·목표 진행·월 보고 문자(순수 함수).
import type { CashCount, StoreId, Tx } from "./types";
import { daysInMonth, man, posPaceForecast, summarize, type PosMonthPace } from "./finance";
import { CASH_ALERT, missingCloses } from "./close";
import { DELIVERY_CHANNELS } from "./types";
import { STORES } from "./stores";

const DOW = ["월", "화", "수", "목", "금", "토", "일"] as const;
const dowOf = (d: string) => (new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7; // 월=0
const sales = (txs: Tx[], ids: StoreId[], from: string, to: string) => txs.filter((t) => t.type === "매출" && ids.includes(t.storeId) && t.date >= from && t.date <= to);

export interface DowPoint { dow: string; total: number; days: number; avg: number }
/** 요일별 평균 매출. 평균은 그 요일에 매출 기록이 있는 날 수로 나눈다(쉬는 날은 평균을 깎지 않는다). */
export function weekdaySales(txs: Tx[], ids: StoreId[], from: string, to: string): DowPoint[] {
  const total = Array(7).fill(0) as number[];
  const days = Array.from({ length: 7 }, () => new Set<string>());
  for (const t of sales(txs, ids, from, to)) { const i = dowOf(t.date); total[i] += t.amount; days[i].add(t.date); }
  return DOW.map((dow, i) => ({ dow, total: total[i], days: days[i].size, avg: days[i].size ? Math.round(total[i] / days[i].size) : 0 }));
}

export interface HourPoint { hour: number; total: number; count: number }
export interface HourSales { hours: HourPoint[]; timed: number; all: number; coverage: number }
/** 시간대별 매출. 시각이 적힌 매출만 쓴다. coverage = 시각이 있는 매출 비중(%). */
export function hourlySales(txs: Tx[], ids: StoreId[], from: string, to: string): HourSales {
  const map = new Map<number, HourPoint>();
  let timed = 0, all = 0;
  for (const t of sales(txs, ids, from, to)) {
    all += t.amount;
    const h = /^(\d{1,2}):\d{2}/.exec(t.time ?? "");
    if (!h || Number(h[1]) > 23) continue;
    timed += t.amount;
    const p = map.get(Number(h[1])) ?? { hour: Number(h[1]), total: 0, count: 0 };
    p.total += t.amount; p.count++; map.set(p.hour, p);
  }
  if (!map.size) return { hours: [], timed, all, coverage: 0 };
  const keys = [...map.keys()], lo = Math.min(...keys), hi = Math.max(...keys);
  const hours: HourPoint[] = [];
  for (let h = lo; h <= hi; h++) hours.push(map.get(h) ?? { hour: h, total: 0, count: 0 });
  return { hours, timed, all, coverage: all > 0 ? Math.round((timed / all) * 1000) / 10 : 0 };
}

export interface Pace { monthTarget: number; actual: number; forecast: number | null; gap: number; left: number; needPerDay: number; behind: boolean; source: "tx" | "pos" }
/**
 * 월 목표 진행. 예상치는 어제까지의 일평균으로 월말까지 늘린 값이다(오늘은 아직 영업 중이라 뺀다).
 * 1일에는 예상치를 내지 않는다. behind = 예상치가 목표의 95% 미만.
 * posMonth(그 달 POS 월별 종합)가 있으면 일별 장부(tx) 대신 POS 원본 실매출·영업일수로 누적과 월말을 예상한다.
 */
export function targetPace(txs: Tx[], storeId: StoreId, today: string, dailyTarget: number, posMonth?: PosMonthPace | null, monthlyTarget?: number | null): Pace {
  const month = today.slice(0, 7), dim = daysInMonth(month), day = Number(today.slice(8, 10));
  const monthTarget = monthlyTarget && monthlyTarget > 0 ? monthlyTarget : dailyTarget * dim;
  const left = dim - day + 1; // 오늘 포함 남은 날
  if (posMonth && posMonth.net > 0) {
    const actual = posMonth.net;
    const forecast = posPaceForecast(actual, posMonth.businessDays, day, dim);
    const gap = Math.max(0, monthTarget - actual);
    return { monthTarget, actual, forecast, gap, left, needPerDay: left > 0 ? Math.ceil(gap / left) : 0, behind: forecast != null && monthTarget > 0 && forecast < monthTarget * 0.95, source: "pos" };
  }
  const list = sales(txs, [storeId], `${month}-01`, today);
  const actual = list.reduce((a, t) => a + t.amount, 0);
  const untilYesterday = list.filter((t) => t.date < today).reduce((a, t) => a + t.amount, 0);
  const forecast = day > 1 ? Math.round((untilYesterday / (day - 1)) * dim) : null;
  const gap = Math.max(0, monthTarget - actual);
  return { monthTarget, actual, forecast, gap, left, needPerDay: left > 0 ? Math.ceil(gap / left) : 0, behind: forecast != null && monthTarget > 0 && forecast < monthTarget * 0.95, source: "tx" };
}

export interface CashRow { key: string; count: number; off: number; short: number; over: number; net: number }
/** 현금 시재 기록을 묶어서 센다(매장별·기록자별). short = 부족 합계(양수), over = 남음 합계. */
export function cashSummary(counts: CashCount[], keyOf: (c: CashCount) => string): CashRow[] {
  const map = new Map<string, CashRow>();
  for (const c of counts) {
    const k = keyOf(c);
    const r = map.get(k) ?? { key: k, count: 0, off: 0, short: 0, over: 0, net: 0 };
    r.count++; r.net += c.diff;
    if (Math.abs(c.diff) >= CASH_ALERT) r.off++;
    if (c.diff < 0) r.short += -c.diff; else r.over += c.diff;
    map.set(k, r);
  }
  return [...map.values()].sort((a, b) => b.off - a.off || a.net - b.net);
}

/** 매월 1일에 보내는 지난달 요약 문자. 인건비·고정비는 화면 보고서에서 본다(문자에는 매출과 원가율만). */
export function monthlyReportText(i: { txs: Tx[]; month: string; link: string }): string {
  const [y, m] = i.month.split("-").map(Number);
  const pm = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  const end = (mm: string) => `${mm}-${String(daysInMonth(mm)).padStart(2, "0")}`;
  const ids = STORES.map((s) => s.id);
  const of = (list: StoreId[], mm: string) => summarize({ txs: i.txs, fixed: [], from: `${mm}-01`, to: end(mm), storeIds: list });
  const cur = of(ids, i.month), prev = of(ids, pm);
  const lines = [`[테이블허브] ${m}월 마감`];
  lines.push(`총매출 ${man(cur.sales)}원${prev.sales > 0 ? ` (전월 대비 ${cur.sales >= prev.sales ? "+" : ""}${Math.round(((cur.sales - prev.sales) / prev.sales) * 1000) / 10}%)` : ""}`);
  for (const s of STORES) { const x = of([s.id], i.month); if (x.sales > 0) lines.push(`${s.name} ${man(x.sales)}원 · 원가율 ${x.costRate}%`); }
  const next = new Date(end(i.month) + "T00:00:00Z"); next.setUTCDate(next.getUTCDate() + 1);
  const miss = missingCloses(i.txs, ids, next.toISOString().slice(0, 10), 31).reduce((a, x) => a + x.dates.filter((d) => d.startsWith(i.month)).length, 0);
  if (miss) lines.push(`매출 미입력 ${miss}일`);
  lines.push(`보고서 ${i.link}`);
  return lines.join("\n");
}

const DELIVERY = new Set<string>(DELIVERY_CHANNELS);
/** 하루 매출을 홀(홀·포장·기타)과 배달로 나눈다. */
export function daySplit(txs: Tx[], storeId: StoreId, date: string): { hall: number; delivery: number } {
  const out = { hall: 0, delivery: 0 };
  for (const t of sales(txs, [storeId], date, date)) { if (DELIVERY.has(t.channel ?? "")) out.delivery += t.amount; else out.hall += t.amount; }
  return out;
}

/** 월요일 아침 슬랙용 지난주(월~일) 요약. today 는 월요일이 아니어도 직전 완료 주를 쓴다. */
export function weeklyReportText(i: { txs: Tx[]; counts: CashCount[]; today: string }): string {
  const d = new Date(i.today + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - 7);
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  const from = iso(d); const e = new Date(d); e.setUTCDate(e.getUTCDate() + 6); const to = iso(e);
  const p = new Date(d); p.setUTCDate(p.getUTCDate() - 7); const pf = iso(p); const pe = new Date(d); pe.setUTCDate(pe.getUTCDate() - 1); const pt = iso(pe);
  const sum = (ids: StoreId[], f: string, t: string) => sales(i.txs, ids, f, t).reduce((a, x) => a + x.amount, 0);
  const vs = (cur: number, prev: number) => (prev > 0 ? ` (전주 대비 ${cur >= prev ? "+" : ""}${Math.round(((cur - prev) / prev) * 1000) / 10}%)` : "");
  const md = (x: string) => `${Number(x.slice(5, 7))}/${Number(x.slice(8, 10))}`;
  const ids = STORES.map((s) => s.id);
  const lines = [`[테이블허브] 주간 요약 ${md(from)}~${md(to)}`, `총매출 ${man(sum(ids, from, to))}원${vs(sum(ids, from, to), sum(ids, pf, pt))}`];
  for (const s of STORES) { const c = sum([s.id], from, to), pv = sum([s.id], pf, pt); if (c || pv) lines.push(`${s.name} ${man(c)}원${vs(c, pv)}`); }
  const after = new Date(e); after.setUTCDate(after.getUTCDate() + 1);
  const miss = missingCloses(i.txs, ids, iso(after), 7);
  if (miss.length) lines.push("", "매출 미입력", ...miss.map((m) => `- ${STORES.find((s) => s.id === m.storeId)?.name}: ${m.dates.map(md).join(", ")}`));
  const cash = i.counts.filter((c) => c.date >= from && c.date <= to);
  if (cash.length) { const off = cash.filter((c) => Math.abs(c.diff) >= CASH_ALERT); const net = cash.reduce((a, c) => a + c.diff, 0); lines.push("", `현금 시재 ${cash.length}회 · 1만원 이상 차액 ${off.length}회 · 합계 ${net > 0 ? "+" : ""}${net.toLocaleString("ko-KR")}원`); }
  return lines.join("\n");
}
