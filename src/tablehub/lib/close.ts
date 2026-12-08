// 일 매출 마감 입력: 채널·결제수단별 금액을 장부 기록으로 바꾼다(순수 함수).
import { DELIVERY_CHANNELS, type Channel, type StoreId, type Tx } from "./types";

export const CLOSE_HALL: Channel[] = ["홀", "포장"];
export const CLOSE_PAYS = ["카드", "현금", "기타"] as const; // 기타 = 계좌이체·간편결제 등
export type ClosePay = (typeof CLOSE_PAYS)[number];
export const CLOSE_MEMO = "일 마감 입력";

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

/** 저장할 기록과, 금액이 0 이 되어 지워야 할 id 를 돌려준다. */
export function buildCloseTxs(storeId: StoreId, date: string, a: CloseAmounts, feeRates: Partial<Record<Channel, number>>): { save: Tx[]; removeIds: string[] } {
  const save: Tx[] = [], removeIds: string[] = [];
  for (const { channel, pay } of closeCells()) {
    const id = closeId(storeId, date, channel, pay);
    const amount = Math.max(0, Math.round(a[closeKey(channel, pay)] ?? 0));
    if (!amount) { removeIds.push(id); continue; }
    const delivery = DELIVERY_CHANNELS.includes(channel);
    const fee = delivery ? Math.round((amount * (feeRates[channel] ?? 0)) / 100) : 0;
    save.push({ id, kind: "tx", storeId, date, type: "매출", channel, pay, category: delivery ? "배달 매출" : "매장 매출", amount, fee: fee || undefined, feeEstimated: fee > 0 || undefined, settle: fee ? amount - fee : undefined, memo: CLOSE_MEMO } as Tx);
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
