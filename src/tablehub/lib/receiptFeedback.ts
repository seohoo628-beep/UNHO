// 영수증·사진 입력 직후 보여 줄 "오늘 순익 · 이번 달 남은 돈" 변동 계산(순수 함수).
// 입력 전후 장부(tx)를 같은 summarize 엔진으로 계산해 차이만 말한다. 변동을 지어내지 않는다.
import { daysInMonth, summarize } from "./finance";
import type { FixedCost, StoreId, Tx } from "./types";

export interface ReceiptProfitInput {
  beforeTxs: readonly Tx[];
  afterTxs: readonly Tx[];
  storeIds: readonly StoreId[];
  date: string; // 기장한 거래일 YYYY-MM-DD
  fixed?: readonly FixedCost[];
}

export interface ReceiptProfitFeedback {
  dayDelta: number; // 그날 순익 변동(원). 오늘이면 오늘 순익 변동
  monthDelta: number; // 그 달 남은 돈 변동(원)
  dayLabel: string; // "오늘" 또는 "12/25"
  monthLabel: string; // "이번 달" 또는 "12월"
  dateLabel: string; // "12.26"
  hasChange: boolean;
}

const monthEnd = (month: string) => `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;

function profitOf(txs: readonly Tx[], fixed: readonly FixedCost[], storeIds: readonly StoreId[], from: string, to: string): number {
  return summarize({
    txs: [...txs],
    fixed: [...fixed],
    from, to,
    storeIds: [...storeIds],
  }).profit;
}

/** 입력 전후의 하루·월 순익 차이를 계산한다. 거래일이 오늘이면 "오늘 순익", 아니면 그 날짜로 표시한다. */
export function receiptProfitFeedback(i: ReceiptProfitInput, today = i.date): ReceiptProfitFeedback {
  const fixed = i.fixed ?? [];
  const dayBefore = profitOf(i.beforeTxs, fixed, i.storeIds, i.date, i.date);
  const dayAfter = profitOf(i.afterTxs, fixed, i.storeIds, i.date, i.date);
  const month = i.date.slice(0, 7);
  const from = `${month}-01`;
  const to = monthEnd(month);
  const monthBefore = profitOf(i.beforeTxs, fixed, i.storeIds, from, to);
  const monthAfter = profitOf(i.afterTxs, fixed, i.storeIds, from, to);
  const dayDelta = Math.round(dayAfter - dayBefore);
  const monthDelta = Math.round(monthAfter - monthBefore);
  const sameMonth = month === today.slice(0, 7);
  return {
    dayDelta,
    monthDelta,
    dayLabel: i.date === today ? "오늘" : `${Number(i.date.slice(5, 7))}/${Number(i.date.slice(8, 10))}`,
    monthLabel: sameMonth ? "이번 달" : `${Number(month.slice(5, 7))}월`,
    dateLabel: `${i.date.slice(5, 7)}.${i.date.slice(8, 10)}`,
    hasChange: dayDelta !== 0 || monthDelta !== 0,
  };
}

/** +1,234원 · −56,000원 · 0원. 숫자 앞에 부호를 붙이고 원 단위를 적는다. */
export function signedWon(n: number): string {
  const r = Math.round(n);
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toLocaleString("ko-KR")}원`;
}
/** 저장 뒤 장부 미리보기: 지운 기록은 빼고, 같은 id로 덮어쓴 기록은 옛것을 지운 뒤 새것만 남긴다(이중 합산 방지). */
export function mergeTxsAfterSave(beforeTxs: readonly Tx[], save: readonly Tx[], removedIds: readonly string[] = []): Tx[] {
  const removed = new Set(removedIds);
  const replaced = new Set(save.map((t) => t.id));
  return [...beforeTxs.filter((t) => !removed.has(t.id) && !replaced.has(t.id)), ...save];
}
