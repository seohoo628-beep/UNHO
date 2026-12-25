// 일 매출 마감 입력: 채널·결제수단별 금액을 장부 기록으로 바꾼다(순수 함수).
import { DELIVERY_CHANNELS, type CashCount, type Channel, type PosMonth, type StoreId, type Tx } from "./types";
import { posMonthCovers } from "./finance";

export const CLOSE_HALL: Channel[] = ["홀", "포장"];
export const CLOSE_PAYS = ["카드", "현금", "기타"] as const; // 기타 = 계좌이체·간편결제 등
export type ClosePay = (typeof CLOSE_PAYS)[number];
export const CLOSE_MEMO = "일 마감 입력";
export const RECEIPT_SALES_MEMO = "영수증 사진 입력";

/** 칸마다 정해진 id 를 쓰므로 같은 날짜를 다시 저장하면 덮어쓴다. */
export const closeId = (storeId: StoreId, date: string, channel: Channel, pay: string) => `close-${storeId}-${date}-${channel}-${pay}`;
export const isCloseTx = (t: Tx) => t.id.startsWith("close-");

export type CloseAmounts = Record<string, number>; // 키: `${channel}|${pay}`
export const closeKey = (channel: Channel, pay: string) => `${channel}|${pay}`;
export const closeCells = (): { channel: Channel; pay: string }[] => [
  ...CLOSE_HALL.flatMap((channel) => CLOSE_PAYS.map((pay) => ({ channel, pay: pay as string }))),
  ...DELIVERY_CHANNELS.map((channel) => ({ channel, pay: "배달앱정산" })),
];

export interface CloseTotals { hall: number; delivery: number; card: number; cash: number; etc: number; total: number }
export function closeTotals(a: CloseAmounts): CloseTotals {
  const t: CloseTotals = { hall: 0, delivery: 0, card: 0, cash: 0, etc: 0, total: 0 };
  for (const { channel, pay } of closeCells()) {
    const v = Math.max(0, Math.round(a[closeKey(channel, pay)] ?? 0));
    if (!v) continue;
    t.total += v;
    if (DELIVERY_CHANNELS.includes(channel)) t.delivery += v; else t.hall += v;
    if (pay === "카드") t.card += v; else if (pay === "현금") t.cash += v; else if (pay === "기타") t.etc += v;
  }
  return t;
}

export interface CloseTxOptions { memo?: string; discount?: number; photo?: string }
/** 저장할 기록과, 금액이 0 이 되어 지워야 할 id 를 돌려준다. 옵션은 영수증 사진 입력에서만 붙인다(할인·증빙·메모). */
export function buildCloseTxs(storeId: StoreId, date: string, a: CloseAmounts, feeRates: Partial<Record<Channel, number>>, opts: CloseTxOptions = {}): { save: Tx[]; removeIds: string[] } {
  const save: Tx[] = [], removeIds: string[] = [];
  for (const { channel, pay } of closeCells()) {
    const id = closeId(storeId, date, channel, pay);
    const amount = Math.max(0, Math.round(a[closeKey(channel, pay)] ?? 0));
    if (!amount) { removeIds.push(id); continue; }
    const delivery = DELIVERY_CHANNELS.includes(channel);
    const fee = delivery ? Math.round((amount * (feeRates[channel] ?? 0)) / 100) : 0;
    save.push({ id, kind: "tx", storeId, date, type: "매출", channel, pay, category: delivery ? "배달 매출" : "매장 매출", amount, fee: fee || undefined, feeEstimated: fee > 0 || undefined, settle: fee ? amount - fee : undefined, memo: opts.memo ?? CLOSE_MEMO } as Tx);
  }
  // 할인·증빙 사진은 첫 기록에만 남긴다(금액 합계에는 영향 없음).
  if (save.length) {
    if (opts.discount && opts.discount > 0) save[0].discount = Math.round(opts.discount);
    if (opts.photo) save[0].photo = opts.photo;
  }
  return { save, removeIds };
}

/** 이미 저장된 마감 기록을 입력 칸 값으로 되돌린다. */
export function closeAmountsOf(txs: Tx[], storeId: StoreId, date: string): CloseAmounts {
  const out: CloseAmounts = {};
  for (const { channel, pay } of closeCells()) {
    const t = txs.find((x) => x.id === closeId(storeId, date, channel, pay));
    if (t) out[closeKey(channel, pay)] = t.amount;
  }
  return out;
}

// ── 현금 시재 ───────────────────────────────────────────────
export const CASH_ALERT = 10000; // 차액이 이 금액 이상이면 확인 대상
export const cashCountId = (storeId: StoreId, date: string) => `cash-${storeId}-${date}`;
/** 금고에 있어야 할 현금 = 준비금 + 그날 현금 매출(홀·포장). */
export function buildCashCount(storeId: StoreId, date: string, a: CloseAmounts, float: number, counted: number, memo?: string): CashCount {
  const cashSales = closeTotals(a).cash;
  const expected = Math.max(0, Math.round(float)) + cashSales;
  return { id: cashCountId(storeId, date), kind: "cashcount", storeId, date, float: Math.max(0, Math.round(float)), cashSales, counted: Math.round(counted), expected, diff: Math.round(counted) - expected, memo: memo?.trim() || undefined };
}
export const cashOff = (c: CashCount) => Math.abs(c.diff) >= CASH_ALERT;

// ── 마감 누락 ───────────────────────────────────────────────
const dow = (d: string) => new Date(d + "T00:00:00Z").getUTCDay();
const shift = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
/**
 * 어제까지 최근 days 일 중 매출 기록이 하나도 없는 날을 매장별로 찾는다.
 * 매출을 한 번도 적지 않은 매장, 첫 기록 이전 날짜, 정기 휴무로 보이는 요일(직전 4주 같은 요일에 매출이 한 번도 없음)은 뺀다.
 * posMonths 를 주면 그 달이 POS 월별 종합(posmonth)에 있는 날짜는 뺀다(월별 POS만 있고 일별 장부가 없는 달의 오탐 방지).
 */
export function missingCloses(txs: Tx[], storeIds: StoreId[], today: string, days = 7, posMonths?: readonly PosMonth[] | null): { storeId: StoreId; dates: string[] }[] {
  const out: { storeId: StoreId; dates: string[] }[] = [];
  for (const storeId of storeIds) {
    const sold = new Set(txs.filter((t) => t.storeId === storeId && t.type === "매출").map((t) => t.date));
    if (!sold.size) continue;
    const first = [...sold].sort()[0];
    const dates: string[] = [];
    for (let i = days; i >= 1; i--) {
      const d = shift(today, -i);
      if (d <= first || sold.has(d)) continue;
      if (posMonthCovers(posMonths, storeId, d)) continue; // POS 월별 반영된 달
      const prev = [1, 2, 3, 4].map((w) => shift(d, -7 * w)).filter((x) => x >= first);
      if (prev.length >= 2 && prev.every((x) => !sold.has(x)) && dow(d) === dow(prev[0])) continue; // 정기 휴무 요일
      dates.push(d);
    }
    if (dates.length) out.push({ storeId, dates });
  }
  return out;
}
