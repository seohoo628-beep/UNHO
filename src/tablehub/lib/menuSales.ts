// 매출 분석 「메뉴별 판매량」 탭 — menusale(메뉴·날짜별 판매 수량·매출) 집계·정렬·비중 (순수 함수).
// FirstPOS 상품별(000029) 동기화·엑셀 가져오기로 들어온 menusale 기록을 메뉴 이름으로 묶는다.
import { addDays } from "./finance";
import type { MenuSale, StoreId } from "./types";

export type MenuRangeKey = "전체" | "최근 7일" | "최근 30일";
export const MENU_SALES_RANGES: readonly MenuRangeKey[] = ["전체", "최근 7일", "최근 30일"];
export const MENU_SALES_DEFAULT_RANGE: MenuRangeKey = "전체";

export type MenuSortKey = "매출순" | "수량순";
export const MENU_SALES_SORTS: readonly MenuSortKey[] = ["매출순", "수량순"];
export const MENU_SALES_DEFAULT_SORT: MenuSortKey = "매출순";

export interface MenuRankItem {
  rank: number;
  menu: string;
  qty: number;
  amount: number;
  share: number; // 메뉴별 매출 합계 중 이 메뉴의 비중(%), 소수 1자리
  bar: number; // 가로 막대 길이(%). 매출 비중(share)과 같다
}

export interface MenuSalesSummary {
  items: MenuRankItem[];
  totalQty: number;
  totalAmount: number;
  menuCount: number;
  top: MenuRankItem | null; // 현재 정렬 기준 1위 메뉴
  from: string | null; // 집계에 들어간 날짜 범위(데이터가 없으면 null)
  to: string | null;
}

/** 기간 키 → 시작일(YYYY-MM-DD). 「전체」는 제한 없음(null). 오늘을 포함해 최근 7일/30일. */
export function menuSalesRangeFrom(range: MenuRangeKey, today: string): string | null {
  if (range === "최근 7일") return addDays(today, -6);
  if (range === "최근 30일") return addDays(today, -29);
  return null;
}

/** 매장 범위 안 menusale 기록의 가장 이른 날·가장 늦은 날. 기록이 없으면 null. */
export function menuSalesDateBounds(sales: readonly MenuSale[], storeIds?: readonly StoreId[]): { first: string; last: string } | null {
  let first: string | null = null, last: string | null = null;
  for (const r of sales) {
    if (storeIds && !storeIds.includes(r.storeId)) continue;
    if (!r.date) continue;
    if (!first || r.date < first) first = r.date;
    if (!last || r.date > last) last = r.date;
  }
  return first && last ? { first, last } : null;
}

/** 매장·기간(from~to, 양 끝 포함)으로 menusale 기록을 거른다. from/to 가 없으면 그쪽은 제한하지 않는다. */
export function filterMenuSales(
  sales: readonly MenuSale[],
  o: { storeIds?: readonly StoreId[]; from?: string | null; to?: string | null } = {},
): MenuSale[] {
  return sales.filter((r) => {
    if (o.storeIds && !o.storeIds.includes(r.storeId)) return false;
    if (o.from && r.date < o.from) return false;
    if (o.to && r.date > o.to) return false;
    return true;
  });
}

/**
 * 메뉴 이름으로 묶어 판매 수량·매출을 합치고, 고른 기준(매출순·수량순)으로 순위를 매긴다.
 *  · 값이 같으면 다른 지표 → 메뉴 이름 순으로 정렬을 고정한다.
 *  · share = 이 메뉴 매출 ÷ 메뉴별 매출 합계 × 100 (소수 1자리). 매출 합계가 0이면 0.
 *  · qty 가 0 이하이거나 매출이 음수인 줄은 쓰지 않는다.
 */
export function summarizeMenuSales(
  sales: readonly MenuSale[],
  o: { storeIds?: readonly StoreId[]; from?: string | null; to?: string | null; sort?: MenuSortKey } = {},
): MenuSalesSummary {
  const sort: MenuSortKey = o.sort ?? MENU_SALES_DEFAULT_SORT;
  const by = new Map<string, { menu: string; qty: number; amount: number }>();
  let from: string | null = null, to: string | null = null;
  for (const r of filterMenuSales(sales, o)) {
    const menu = String(r.menu ?? "").trim();
    if (!menu) continue;
    const qty = Number(r.qty), amount = Number(r.amount);
    if (!Number.isFinite(qty) || !Number.isFinite(amount) || qty <= 0 || amount < 0) continue;
    const cur = by.get(menu);
    if (cur) { cur.qty += qty; cur.amount += amount; } else by.set(menu, { menu, qty, amount });
    if (!from || r.date < from) from = r.date;
    if (!to || r.date > to) to = r.date;
  }
  const rows = [...by.values()];
  rows.sort((a, b) => {
    const primary = sort === "수량순" ? b.qty - a.qty : b.amount - a.amount;
    if (primary) return primary;
    const secondary = sort === "수량순" ? b.amount - a.amount : b.qty - a.qty;
    if (secondary) return secondary;
    return a.menu.localeCompare(b.menu, "ko");
  });
  const totalQty = rows.reduce((a, x) => a + x.qty, 0);
  const totalAmount = rows.reduce((a, x) => a + x.amount, 0);
  const shareOf = (amount: number) => (totalAmount > 0 ? Math.round((amount / totalAmount) * 1000) / 10 : 0);
  const items: MenuRankItem[] = rows.map((x, i) => {
    const share = shareOf(x.amount);
    return { rank: i + 1, menu: x.menu, qty: x.qty, amount: x.amount, share, bar: share };
  });
  return { items, totalQty, totalAmount, menuCount: items.length, top: items[0] ?? null, from, to };
}
