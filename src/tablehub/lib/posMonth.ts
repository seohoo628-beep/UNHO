// POS 월별 종합 매출(FirstPOS '매출관리 → 월별종합' 엑셀) → posmonth 기록(순수 함수, 화면·서버·테스트 공용).
// 일별 매출(tx)과는 다른 kind 로 따로 저장한다. 매출 합계(summarize 등)는 tx 만 더하므로
// 같은 달의 일자별 장부가 이미 있어도 두 번 합산되지 않는다.
import type { Grid } from "./importer";
import { addDays, daysInMonth, type MonthPoint, type Summary } from "./finance";
import type { PosMonth, StoreId, Tx } from "./types";

export const POSMONTH_SOURCE = "firstpos" as const;
export const POSMONTH_SOURCE_LABEL = "FirstPOS 월별종합";

export interface PosMonthPayment { total: number; cash: number; cashReceipt: number; card: number; other: number }
export interface PosMonthChannel { hall: number; takeout: number; delivery: number }
export interface PosMonthDraft {
  month: string; // YYYY-MM
  businessDays: number; // 영업 일수
  gross: number; // 총매출
  discount: number; // 총할인
  net: number; // 실매출
  count: number; // 영수건수
  avgTicket: number; // 객단가(원)
  supply: number; // 공급가액(가액)
  vat: number; // 부가세
  payment: PosMonthPayment;
  channel: PosMonthChannel;
}

const round = (n: number) => Math.round(n);
const blankPay = (): PosMonthPayment => ({ total: 0, cash: 0, cashReceipt: 0, card: 0, other: 0 });
const blankChannel = (): PosMonthChannel => ({ hall: 0, takeout: 0, delivery: 0 });

/** 숫자·쉼표·원 표기 → 정수 원. 괄호·마이너스는 음수. */
export function won(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? round(v) : 0;
  const s = String(v ?? "").trim();
  if (!s) return 0;
  const neg = /^\(.*\)$/.test(s) || /^[-−▲△]/.test(s);
  const n = Number(s.replace(/[^\d.]/g, ""));
  if (!Number.isFinite(n)) return 0;
  return round(neg ? -n : n);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** '2026-01' · '2026.1' · '202601' · Date(2026-01-01) → '2026-01'. 아니면 null. */
export function parseMonth(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}`;
  const s = String(v ?? "").trim();
  let m = /^(\d{4})\s*[-./년]\s*(\d{1,2})\s*월?$/.exec(s);
  if (!m) m = /^(\d{4})(\d{2})$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]);
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12) return null;
  return `${y}-${pad(mo)}`;
}

/** 머리글 비교용: 공백·기호를 모두 떼고 소문자로. ('신용카드+현금IC' = '신용카드현금ic') */
const key = (v: unknown) => String(v ?? "").replace(/[^0-9a-z가-힣]/gi, "").toLowerCase();

// FirstPOS 월별종합 엑셀의 열 이름 → 필드. (2줄 머리글의 아래줄을 우선, 비면 위 그룹 줄 사용)
const COLUMNS: Record<string, string[]> = {
  month: ["년월", "년-월", "귀속월", "월"],
  businessDays: ["일수", "영업일수"],
  gross: ["총매출"],
  discount: ["총할인"],
  net: ["실매출"],
  count: ["영수건수"],
  avgTicket: ["영수단가", "객단가"],
  supply: ["가액", "공급가액"],
  vat: ["부가세"],
  payTotal: ["결제합계"],
  payCash: ["단순현금"],
  payCashReceipt: ["현금영수", "현금영수증"],
  payCard: ["신용카드+현금IC", "신용카드현금IC", "신용카드"],
  payOther: ["기타"],
  chHall: ["일반"],
  chDelivery: ["배달"],
  chTakeout: ["포장"],
};

type ColKey = keyof typeof COLUMNS;

/** 머리글 행(아래줄)을 찾고, 두 줄(그룹 줄 + 열 이름 줄)을 합쳐 열 위치를 찾는다. */
function findColumns(grid: Grid): { labelRow: number; col: Partial<Record<ColKey, number>> } | null {
  for (let r = 0; r < Math.min(grid.length, 12); r++) {
    const rowKey = (grid[r] ?? []).map(key);
    if (!rowKey.includes("실매출") && !(rowKey.includes("총매출") && rowKey.includes("총할인"))) continue;
    const above = r > 0 ? (grid[r - 1] ?? []) : [];
    const width = Math.max(rowKey.length, above.length);
    const labels: string[] = [];
    for (let c = 0; c < width; c++) labels.push(rowKey[c] || key(above[c]));
    const col: Partial<Record<ColKey, number>> = {};
    for (const ck of Object.keys(COLUMNS) as ColKey[]) {
      const want = COLUMNS[ck].map(key);
      const idx = labels.findIndex((l) => l && want.includes(l));
      if (idx >= 0 && !Object.values(col).includes(idx)) col[ck] = idx;
    }
    if (col.month != null && col.net != null) return { labelRow: r, col };
  }
  return null;
}

/** 월별 종합 엑셀인지: 머리글에 년-월 + 실매출이 있으면 true. 일자별 매출(일자) 표와 겹치지 않는다. */
export function isPosMonthGrid(grid: Grid): boolean {
  return !!findColumns(grid);
}

export interface PosMonthTotals extends Omit<PosMonthDraft, "month"> {}

/** 여러 달의 합계. 객단가 = 실매출 ÷ 영수건수. */
export function posMonthTotals(months: readonly PosMonthDraft[]): PosMonthTotals {
  const t: PosMonthTotals = { businessDays: 0, gross: 0, discount: 0, net: 0, count: 0, avgTicket: 0, supply: 0, vat: 0, payment: blankPay(), channel: blankChannel() };
  for (const m of months) {
    t.businessDays += m.businessDays; t.gross += m.gross; t.discount += m.discount; t.net += m.net; t.count += m.count;
    t.supply += m.supply; t.vat += m.vat;
    t.payment = { total: t.payment.total + m.payment.total, cash: t.payment.cash + m.payment.cash, cashReceipt: t.payment.cashReceipt + m.payment.cashReceipt, card: t.payment.card + m.payment.card, other: t.payment.other + m.payment.other };
    t.channel = { hall: t.channel.hall + m.channel.hall, takeout: t.channel.takeout + m.channel.takeout, delivery: t.channel.delivery + m.channel.delivery };
  }
  t.avgTicket = t.count > 0 ? round(t.net / t.count) : 0;
  return t;
}

/** 실매출과 결제합계의 차이. 0이 아니면 POS 결제수단 분류를 확인해야 한다. */
export function payGap(m: Pick<PosMonthDraft, "net" | "payment">): number {
  const parts = m.payment.cash + m.payment.cashReceipt + m.payment.card + m.payment.other;
  const paid = m.payment.total || parts;
  return m.net - paid;
}

/** 할인율(%) = 총할인 ÷ 총매출. */
export function discountRate(m: { gross: number; discount: number }): number {
  return m.gross > 0 ? Math.round((m.discount / m.gross) * 1000) / 10 : 0;
}

export interface PosMonthParse { months: PosMonthDraft[]; totals: PosMonthTotals; warnings: string[]; errors: string[] }

/** FirstPOS '월별종합' 표 → 월별 레코드 초안. 합계·소계 줄과 빈 줄은 버리고 합계는 다시 계산한다. */
export function parseFirstPosMonthly(grid: Grid): PosMonthParse {
  const errors: string[] = [];
  const warnings: string[] = [];
  const found = findColumns(grid);
  if (!found) return { months: [], totals: posMonthTotals([]), warnings, errors: ["실매출·총매출 머리글을 찾지 못했습니다. FirstPOS 매출관리 → 월별종합 엑셀인지 확인해 주세요."] };
  const { labelRow, col } = found;
  const cell = (row: Grid[number], ck: ColKey) => (col[ck] == null ? undefined : row[col[ck]!]);
  const months: PosMonthDraft[] = [];
  const seen = new Set<string>();
  for (let r = labelRow + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    if (!row.some((c) => String(c ?? "").trim())) continue;
    const first = String(row.find((c) => String(c ?? "").trim()) ?? "").trim();
    if (/^(합계|총계|소계|총합계|total)/i.test(first)) continue;
    const month = parseMonth(cell(row, "month"));
    if (!month) { errors.push(`${r + 1}행: 년-월을 읽지 못했습니다(${first || "빈 값"}).`); continue; }
    if (seen.has(month)) { errors.push(`${r + 1}행: ${month} 가 두 번 나옵니다.`); continue; }
    seen.add(month);
    const gross = won(cell(row, "gross")), discount = won(cell(row, "discount")), net = won(cell(row, "net")), count = won(cell(row, "count"));
    if (net <= 0) { warnings.push(`${month}: 실매출이 0원이라 뺐습니다.`); continue; }
    const payment: PosMonthPayment = {
      total: won(cell(row, "payTotal")),
      cash: won(cell(row, "payCash")),
      cashReceipt: won(cell(row, "payCashReceipt")),
      card: won(cell(row, "payCard")),
      other: won(cell(row, "payOther")),
    };
    const channel: PosMonthChannel = { hall: won(cell(row, "chHall")), takeout: won(cell(row, "chTakeout")), delivery: won(cell(row, "chDelivery")) };
    const m: PosMonthDraft = {
      month, businessDays: won(cell(row, "businessDays")), gross, discount, net, count,
      avgTicket: count > 0 ? round(net / count) : won(cell(row, "avgTicket")),
      supply: won(cell(row, "supply")), vat: won(cell(row, "vat")), payment, channel,
    };
    if (gross - discount !== net) warnings.push(`${month}: 총매출 − 총할인(${gross - discount})과 실매출(${net})이 다릅니다.`);
    if (payGap(m) !== 0) warnings.push(`${month}: 결제합계가 실매출과 ${payGap(m).toLocaleString("ko-KR")}원 다릅니다.`);
    const ch = channel.hall + channel.takeout + channel.delivery;
    if (ch && ch !== net) warnings.push(`${month}: 채널 합계(${ch})와 실매출(${net})이 다릅니다.`);
    months.push(m);
  }
  months.sort((a, b) => a.month.localeCompare(b.month));
  if (!months.length && !errors.length) errors.push("표에서 월별 매출 줄을 찾지 못했습니다.");
  return { months, totals: posMonthTotals(months), warnings, errors };
}

export const posMonthId = (storeId: StoreId | string, month: string) => `posmonth-${storeId}-${month}`;

/** 월별 초안 → 저장할 posmonth 기록. id 가 달·매장마다 고정이라 다시 올려도 덮어쓴다(중복 없음). */
export function buildPosMonthRecords(storeId: StoreId, months: readonly PosMonthDraft[]): PosMonth[] {
  return months
    .filter((m) => /^\d{4}-\d{2}$/.test(m.month))
    .map((m) => ({ id: posMonthId(storeId, m.month), kind: "posmonth", storeId, dedupKey: `posmonth:${storeId}:${m.month}`, source: POSMONTH_SOURCE, ...m }));
}

/** API 로 받은 월별 기록을 검사해 저장 형식으로 바꾼다. */
export function normalizePosMonths(storeId: StoreId, list: unknown[]): { records: PosMonth[]; errors: string[] } {
  const errors: string[] = [];
  const drafts: PosMonthDraft[] = [];
  const seen = new Set<string>();
  list.slice(0, 36).forEach((raw, i) => {
    const at = `${i + 1}번째`;
    if (!raw || typeof raw !== "object") { errors.push(`${at}: 월별 기록 형식이 아닙니다.`); return; }
    const r = raw as Record<string, unknown>;
    const month = parseMonth(r.month);
    if (!month) { errors.push(`${at}: month 는 YYYY-MM 형식이어야 합니다.`); return; }
    if (seen.has(month)) { errors.push(`${at}: ${month} 가 두 번 있습니다.`); return; }
    seen.add(month);
    const net = won(r.net);
    if (!(net > 0) || net > 100_000_000_000) { errors.push(`${at}(${month}): net(실매출)은 0보다 큰 원 단위 숫자여야 합니다.`); return; }
    const p = (r.payment && typeof r.payment === "object" ? r.payment : {}) as Record<string, unknown>;
    const c = (r.channel && typeof r.channel === "object" ? r.channel : {}) as Record<string, unknown>;
    const count = won(r.count), gross = won(r.gross) || net, discount = won(r.discount);
    drafts.push({
      month, businessDays: won(r.businessDays), gross, discount, net, count,
      avgTicket: count > 0 ? round(net / count) : 0,
      supply: won(r.supply), vat: won(r.vat),
      payment: { total: won(p.total), cash: won(p.cash), cashReceipt: won(p.cashReceipt), card: won(p.card), other: won(p.other) },
      channel: { hall: won(c.hall), takeout: won(c.takeout), delivery: won(c.delivery) },
    });
  });
  drafts.sort((a, b) => a.month.localeCompare(b.month));
  return { records: buildPosMonthRecords(storeId, drafts), errors };
}

/** 한 해의 12칸(1~12월). 기록이 없는 달은 null. */
export function monthsOfYear(records: readonly PosMonth[], year: string): (PosMonth | null)[] {
  const by = new Map(records.filter((r) => r.month.startsWith(`${year}-`)).map((r) => [r.month, r]));
  return Array.from({ length: 12 }, (_, i) => by.get(`${year}-${pad(i + 1)}`) ?? null);
}

/** 기록에 있는 연도 목록(최신이 먼저). */
export function yearsOf(records: readonly PosMonth[]): string[] {
  return [...new Set(records.map((r) => r.month.slice(0, 4)).filter((y) => /^\d{4}$/.test(y)))].sort().reverse();
}

/** 대시보드 요약 카드의 한 달. 없으면 null. */
export interface PosMonthBoardRow extends PosMonthDraft {
  diff: number | null; // 전월(바로 앞 달) 대비 실매출 증감률(%). 앞 달 기록이 없으면 null
  gap: boolean; // 결제합계가 실매출과 다른 달
  gapAmount: number; // 실매출 − 결제합계
}

export interface PosMonthBoard {
  years: string[]; // 기록에 있는 연도(최신 먼저)
  year: string; // 지금 보고 있는 연도
  rows: (PosMonthBoardRow | null)[]; // 1~12월
  filled: PosMonthBoardRow[]; // 기록이 있는 달만
  totals: PosMonthTotals; // 선택 연도 연간 합계
  latest: PosMonthBoardRow | null; // 가장 최근 달(당월)
  mom: number | null; // 최신 월의 전월 대비 증감률(%)
  gapCount: number; // 결제합계가 실매출과 다른 기록(달·매장) 수
  gapMonths: string[]; // 그 달들(YYYY-MM)
}

/** 두 값의 증감률(%). 기준이 0 이하면 null. */
const changePct = (cur: number, prev: number) => (prev > 0 ? round(((cur - prev) / prev) * 1000) / 10 : null);

/**
 * 대시보드용 POS 월별 종합 요약. 선택 연도의 1~12월, 연간 합계, 최신 월과 전월 대비,
 * 결제합계가 어긋난 달을 한 번에 계산한다. 같은 달 기록이 여럿(여러 매장)이면 달 단위로 더한다.
 */
export function posMonthBoard(records: readonly PosMonth[], today: string, yearPick?: string): PosMonthBoard {
  const years = yearsOf(records);
  const curYear = today.slice(0, 4);
  const year = yearPick && (years.includes(yearPick) || yearPick === curYear) ? yearPick : (years[0] ?? curYear);
  const byMonth = new Map<string, PosMonthDraft>();
  const gaps = new Map<string, { count: number; amount: number }>();
  for (const r of records) {
    if (!r.month.startsWith(`${year}-`)) continue;
    const d = byMonth.get(r.month) ?? {
      month: r.month, businessDays: 0, gross: 0, discount: 0, net: 0, count: 0, avgTicket: 0, supply: 0, vat: 0,
      payment: blankPay(), channel: blankChannel(),
    };
    d.businessDays += r.businessDays; d.gross += r.gross; d.discount += r.discount; d.net += r.net; d.count += r.count;
    d.supply += r.supply; d.vat += r.vat;
    d.payment = {
      total: d.payment.total + r.payment.total, cash: d.payment.cash + r.payment.cash,
      cashReceipt: d.payment.cashReceipt + r.payment.cashReceipt, card: d.payment.card + r.payment.card, other: d.payment.other + r.payment.other,
    };
    d.channel = { hall: d.channel.hall + r.channel.hall, takeout: d.channel.takeout + r.channel.takeout, delivery: d.channel.delivery + r.channel.delivery };
    byMonth.set(r.month, d);
    const g = payGap(r);
    const prev = gaps.get(r.month) ?? { count: 0, amount: 0 };
    if (g !== 0) prev.count += 1;
    prev.amount += g;
    gaps.set(r.month, prev);
  }
  const rows: (PosMonthBoardRow | null)[] = [];
  let prevNet: number | null = null;
  for (let i = 0; i < 12; i++) {
    const month = `${year}-${pad(i + 1)}`;
    const d = byMonth.get(month);
    if (!d) { rows.push(null); prevNet = null; continue; }
    d.avgTicket = d.count > 0 ? round(d.net / d.count) : 0;
    const g = gaps.get(month);
    rows.push({ ...d, diff: prevNet == null ? null : changePct(d.net, prevNet), gap: (g?.count ?? 0) > 0, gapAmount: g?.amount ?? 0 });
    prevNet = d.net;
  }
  const filled = rows.filter((r): r is PosMonthBoardRow => !!r);
  const latest = filled.length ? filled[filled.length - 1] : null;
  return {
    years, year, rows, filled, totals: posMonthTotals(filled), latest,
    mom: latest?.diff ?? null,
    gapCount: [...gaps.values()].reduce((a, g) => a + g.count, 0),
    gapMonths: filled.filter((r) => r.gap).map((r) => r.month),
  };
}

// ── 대시보드·매입·매출의 기간(월·년) 매출에 POS 원본 반영 ──────────────────
// 기간 매출 KPI 는 posmonth(원본)가 있으면 그 값을 쓰고, tx 와는 절대 더하지 않는다(이중 합산 금지).
export type PosPeriodKind = "월" | "년";

/**
 * 기간(월·년)의 POS 월별 기록이 선택한 매장 범위(storeIds)를 모두 덮는지.
 * 일부 매장만 POS 기록이 있으면 POS 매출(그 매장들만)과 장부 지출(범위 전체)의 매장 범위가 달라져
 * 원가율·이익률이 왜곡되므로, 그때는 POS 원본 대신 장부(tx) 기준으로 표시한다.
 */
export interface PosPeriodCoverage { posStores: StoreId[]; missing: StoreId[]; full: boolean }
export function posPeriodCoverage(records: readonly PosMonth[], storeIds: readonly StoreId[], period: PosPeriodKind, base: string): PosPeriodCoverage {
  const year = base.slice(0, 4), month = base.slice(0, 7);
  const fromMonth = period === "월" ? month : `${year}-01`;
  const toMonth = period === "월" ? month : `${year}-12`;
  const posStores = storeIds.filter((s) => records.some((r) => r.storeId === s && r.month >= fromMonth && r.month <= toMonth && r.net > 0));
  const missing = storeIds.filter((s) => !posStores.includes(s));
  return { posStores, missing, full: storeIds.length > 0 && missing.length === 0 };
}

export interface PosPeriodTotals extends PosMonthTotals {
  label: string; // '2026년 12월' · '2026년'
  months: number; // 기록이 있는 달 수
  prevNet: number | null; // 전월(월 모드)·전년(년 모드) POS 실매출. 없으면 null
  diff: number | null; // 전월·전년 대비 증감률(%). 기준이 없으면 null
}

const shiftMonth = (month: string, n: number): string => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
};

/** 직전 기간의 기준일(월 모드 → 전월 1일, 년 모드 → 전년 1월 1일). */
export function previousPeriodBase(period: PosPeriodKind, base: string): string {
  if (period === "월") return `${shiftMonth(base.slice(0, 7), -1)}-01`;
  return `${Number(base.slice(0, 4)) - 1}${base.slice(4)}`;
}

/** 기간 안의 달·매장 기록을 달마다 합쳐 하나의 초안으로 만든다(여러 매장이면 같은 달을 더한다). */
function aggregateMonths(records: readonly PosMonth[], storeIds: readonly StoreId[], fromMonth: string, toMonth: string): { totals: PosMonthTotals; months: number } | null {
  const by = new Map<string, PosMonthDraft>();
  for (const r of records) {
    if (!storeIds.includes(r.storeId) || r.month < fromMonth || r.month > toMonth || !(r.net > 0)) continue;
    const d = by.get(r.month) ?? { month: r.month, businessDays: 0, gross: 0, discount: 0, net: 0, count: 0, avgTicket: 0, supply: 0, vat: 0, payment: blankPay(), channel: blankChannel() };
    d.businessDays += r.businessDays; d.gross += r.gross; d.discount += r.discount; d.net += r.net; d.count += r.count;
    d.supply += r.supply; d.vat += r.vat;
    d.payment = {
      total: d.payment.total + r.payment.total, cash: d.payment.cash + r.payment.cash, cashReceipt: d.payment.cashReceipt + r.payment.cashReceipt,
      card: d.payment.card + r.payment.card, other: d.payment.other + r.payment.other,
    };
    d.channel = { hall: d.channel.hall + r.channel.hall, takeout: d.channel.takeout + r.channel.takeout, delivery: d.channel.delivery + r.channel.delivery };
    by.set(r.month, d);
  }
  if (!by.size) return null;
  const list = [...by.values()].sort((a, b) => a.month.localeCompare(b.month));
  return { totals: posMonthTotals(list), months: list.length };
}

/**
 * 대시보드 «월»·«년» 기간의 POS 원본 합계. 그 기간의 posmonth 기록이 없으면 null.
 * 월이면 그 달, 년이면 그 해 기록(오늘까지)을 모두 더한다. tx 는 보지 않는다.
 */
export function posPeriodTotals(records: readonly PosMonth[], storeIds: readonly StoreId[], period: PosPeriodKind, base: string): PosPeriodTotals | null {
  const month = base.slice(0, 7), year = base.slice(0, 4);
  const from = period === "월" ? month : `${year}-01`;
  const to = period === "월" ? month : `${year}-12`;
  const cur = aggregateMonths(records, storeIds, from, to);
  if (!cur) return null;
  const prevBase = previousPeriodBase(period, base);
  const prevFrom = period === "월" ? prevBase.slice(0, 7) : `${prevBase.slice(0, 4)}-01`;
  const prevTo = period === "월" ? prevFrom : `${prevBase.slice(0, 4)}-12`;
  const prev = aggregateMonths(records, storeIds, prevFrom, prevTo);
  const prevNet = prev ? prev.totals.net : null;
  return {
    ...cur.totals,
    label: period === "월" ? `${year}년 ${Number(month.slice(5))}월` : `${year}년`,
    months: cur.months,
    prevNet,
    diff: prevNet != null ? changePct(cur.totals.net, prevNet) : null,
  };
}

/**
 * 기간 요약(Summary)의 매출을 POS 원본 실매출로 바꾼 사본. 비용(원가·인건비·고정비·기타)은 장부 값 그대로 두고,
 * 이익과 비율만 새 매출에 맞춰 다시 계산한다. tx 매출에 POS 를 더하지 않는다.
 */
export function withPosSales(s: Summary, net: number): Summary {
  if (!(net > 0)) return s;
  const p = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
  const profit = net - (s.sales - s.profit);
  return {
    ...s, sales: net, profit,
    costRate: p(s.food, net), laborRate: p(s.labor, net), fixedRate: p(s.fixed, net),
    feeRate: p(s.fee, s.deliverySales || net), profitRate: p(profit, net),
  };
}

/** POS 기간 합계의 채널(일반·포장·배달)을 대시보드 «채널별 매출» 막대 모양으로 바꾼다. */
export function posChannelList(t: Pick<PosMonthTotals, "net" | "channel">): { channel: string; amount: number; share: number }[] {
  const rows: [string, number][] = [["홀", t.channel.hall], ["포장", t.channel.takeout], ["배달", t.channel.delivery]];
  const total = rows.reduce((a, [, v]) => a + v, 0) || t.net;
  return rows.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([channel, amount]) => ({ channel, amount, share: total > 0 ? Math.round((amount / total) * 1000) / 10 : 0 }));
}

export interface PosSalesSplit { total: number; hall: number; delivery: number; pay: { 카드: number; 현금: number; 배달앱: number; 기타: number } }
/** POS 기간 합계의 채널·결제수단을 대시보드 «홀·배달, 결제수단» 카드 모양으로 바꾼다. */
export function posSalesSplit(t: Pick<PosMonthTotals, "net" | "channel" | "payment">): PosSalesSplit {
  return {
    total: t.net,
    hall: t.channel.hall + t.channel.takeout,
    delivery: t.channel.delivery,
    pay: { 카드: t.payment.card, 현금: t.payment.cash + t.payment.cashReceipt, 배달앱: 0, 기타: t.payment.other },
  };
}

// ── «일»·«주» 기간의 일별 POS 미연동 감지 ──────────────────────────
// posmonth 는 월 합계만 있다. 일·주 기간에 장부(tx) 매출이 POS 월 합계를 일할한 기대치에 크게 못 미치면
// (예: 12월 4,875만 원인 매장의 한 주 장부 매출이 156만 원뿐) 일별 매출이 POS 와 아직 연동되지 않은 것으로 본다.
export interface PosDailyCoverage {
  months: string[]; // 기간에 걸친 달 중 POS 월별 기록이 있는 달(YYYY-MM)
  posNet: number; // 그 달들의 POS 실매출 합(월 합계)
  expected: number; // 기간 일수(오늘까지)만큼 일할한 기대 매출
  actual: number; // 같은 매장의 기간 장부(tx) 매출
  ratio: number; // actual ÷ expected (%)
  gap: boolean; // 장부 매출이 기대치의 40% 미만 → 일별 POS 미연동
}
/** 장부 매출이 POS 기대치의 이 비율 미만이면 일별 POS 미연동으로 본다. */
export const POS_DAILY_COVERAGE_GAP = 0.4;

export function posDailyCoverage(
  records: readonly PosMonth[], storeIds: readonly StoreId[], from: string, to: string, today: string, txs: readonly Tx[],
): PosDailyCoverage | null {
  const end = to < today ? to : today;
  if (from > end) return null;
  const daysByMonth = new Map<string, number>();
  for (let d = from; d <= end; d = addDays(d, 1)) {
    const m = d.slice(0, 7);
    daysByMonth.set(m, (daysByMonth.get(m) ?? 0) + 1);
  }
  const months: string[] = [];
  let posNet = 0, expected = 0, actual = 0;
  for (const [month, days] of daysByMonth) {
    const recs = records.filter((r) => storeIds.includes(r.storeId) && r.month === month && r.net > 0);
    if (!recs.length) continue;
    months.push(month);
    const dim = daysInMonth(month);
    for (const r of recs) {
      posNet += r.net;
      expected += (r.net * days) / dim;
      actual += txs.filter((t) => t.type === "매출" && t.storeId === r.storeId && t.date >= from && t.date <= end).reduce((a, t) => a + t.amount, 0);
    }
  }
  if (!months.length || !(expected > 0)) return null;
  expected = Math.round(expected);
  const ratio = Math.round((actual / expected) * 1000) / 10;
  return { months: months.sort(), posNet, expected, actual, ratio, gap: actual < expected * POS_DAILY_COVERAGE_GAP };
}

/** 월별 매출 추이: POS 월별 원본이 있는 달은 tx 합계 대신 POS 실매출로 바꾼다(더하지 않음). diff 도 다시 계산한다.
 *  단, 선택한 매장 범위를 POS 기록이 모두 덮는 달만 바꾼다(일부 매장만 POS 면 장부 매출 그대로). */
export type PosMonthPoint = MonthPoint & { pos?: boolean };
export function monthlySalesWithPos(months: readonly MonthPoint[], records: readonly PosMonth[], storeIds: readonly StoreId[]): PosMonthPoint[] {
  const by = new Map<string, { net: number; stores: Set<StoreId> }>();
  for (const r of records) {
    if (!storeIds.includes(r.storeId) || !(r.net > 0)) continue;
    const b = by.get(r.month) ?? { net: 0, stores: new Set<StoreId>() };
    b.net += r.net; b.stores.add(r.storeId); by.set(r.month, b);
  }
  const covered = (month: string) => { const b = by.get(month); return !!b && storeIds.every((s) => b.stores.has(s)); };
  const out: PosMonthPoint[] = months.map((m) => (covered(m.month) ? { ...m, sales: by.get(m.month)!.net, pos: true } : { ...m, pos: false }));
  out.forEach((o, i) => { o.diff = i > 0 && out[i - 1].sales > 0 ? changePct(o.sales, out[i - 1].sales) : null; });
  return out;
}
