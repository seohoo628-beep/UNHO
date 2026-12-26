// 홈 상단 3숫자 요약(오늘 실매출 · 진짜 남은 돈(추정) · 전주 대비 %)의 날짜·증감률 계산(순수 함수).
// 숫자는 장부(tx)에 저장된 값만 쓴다. 지난주 같은 요일 기록이 없으면 가짜 숫자를 만들지 않고 null(기록 없음)을 돌려준다.
import { addDays } from "./finance";
import type { PosMonth, StoreId, Tx } from "./types";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

/** YYYY-MM-DD → "12월 26일 토요일" */
export function dateLabelKo(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${WEEKDAYS[d.getUTCDay()]}요일`;
}

/** 전주 같은 요일(7일 전) 날짜. */
export function sameWeekdayLastWeek(date: string): string {
  return addDays(date, -7);
}

/** 전주 같은 요일 대비 증감률(%). 지난주 또는 오늘 매출 기록이 없으면 null — 「기록 없음」으로 정직하게 표시한다. */
export function wowPct(todaySales: number, lastWeekSales: number): number | null {
  if (!(lastWeekSales > 0) || !(todaySales > 0)) return null;
  return Math.round(((todaySales - lastWeekSales) / lastWeekSales) * 1000) / 10;
}

/** 이 매장(범위)에 장부(tx)·이번 달 마감(posmonth) 기록이 하나라도 있는지. 없으면 새 매장 시작 안내를 띄운다. */
export function hasStoreData(txs: readonly Tx[], posMonths: readonly PosMonth[], storeIds: readonly StoreId[]): boolean {
  return txs.some((t) => storeIds.includes(t.storeId)) || posMonths.some((p) => storeIds.includes(p.storeId));
}
