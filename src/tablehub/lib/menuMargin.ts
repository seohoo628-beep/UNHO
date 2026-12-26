// 메뉴별 원가(레시피)·마진 분석(순수 함수).
// 메뉴별 판매량(menusale)과 메뉴 원가(menucost: 판매가·식자재 원가·포장재/부자재 원가)를 메뉴 이름으로 이어
// 원가율% · 개당 마진 · 총 공헌이익을 계산하고, 「많이 팔리는데 남는 게 없는 메뉴」를 표시한다.
// · 원가율 기준(기본 45%) 이상 + 판매량 상위권 → danger.
// · 원가가 등록되지 않은 메뉴는 추정하지 않고 「원가 미등록」으로 둔다.
import type { MenuCostEntry, MenuSale, StoreId } from "./types";

/** 메뉴 원가율 경고 기준(%). 식자재 + 포장재/부자재 합계 ÷ 판매가. 이 값 이상이면 남는 게 적은 메뉴로 본다. */
export const MENU_COST_WARN_PCT = 45;
/** 판매량 상위권 기준 — 가장 많이 팔린 메뉴 3개 또는 판매 메뉴의 상위 30% 중 큰 쪽(메뉴가 적으면 전체). */
export const MENU_HIGH_VOLUME_TOP = 3;
export const MENU_HIGH_VOLUME_SHARE = 0.3;
export const MENU_DANGER_BADGE = "많이 팔리는데 남는 게 없음";

const round1 = (n: number) => Math.round(n * 10) / 10;
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/** 메뉴 이름 맞춤 키 — 앞뒤 공백·연속 공백·대소문자를 무시한다. */
export function menuKey(menu: string): string {
  return String(menu ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

export interface MenuUnitEconomics {
  price: number;
  foodCost: number;
  packagingCost: number;
  totalCost: number; // 식자재 + 포장재/부자재
  costRate: number | null; // 원가율 % (소수 1자리). 판매가 0이면 null
  marginPerUnit: number; // 개당 마진 = 판매가 − 원가 합계
  marginRate: number | null; // 마진율 % (소수 1자리)
}

/** 메뉴 1개의 단위 경제성(원가율·개당 마진). */
export function menuUnitEconomics(c: Pick<MenuCostEntry, "price" | "foodCost" | "packagingCost">): MenuUnitEconomics {
  const price = Math.max(0, num(c.price));
  const foodCost = Math.max(0, num(c.foodCost));
  const packagingCost = Math.max(0, num(c.packagingCost));
  const totalCost = foodCost + packagingCost;
  const costRate = price > 0 ? round1((totalCost / price) * 100) : null;
  const marginPerUnit = price - totalCost;
  const marginRate = price > 0 ? round1((marginPerUnit / price) * 100) : null;
  return { price, foodCost, packagingCost, totalCost, costRate, marginPerUnit, marginRate };
}

export interface MenuMarginRow {
  menu: string;
  key: string;
  qty: number; // 기간 판매 수량
  salesAmount: number; // 기간 판매 금액(menusale 합)
  salesRank: number | null; // 판매 수량 순위(팔린 메뉴만)
  hasCost: boolean; // 원가 등록 여부
  costId: string | null; // 연결된 menucost 기록 id
  price: number | null;
  foodCost: number | null;
  packagingCost: number | null;
  totalCost: number | null;
  costRate: number | null; // 원가율 %
  marginPerUnit: number | null; // 개당 마진(원)
  contribution: number | null; // 기간 총 공헌이익 = 개당 마진 × 판매 수량
  highVolume: boolean; // 판매량 상위권
  lowMargin: boolean; // 원가율 기준 이상
  danger: boolean; // 많이 팔리는데 남는 게 없음
}

export interface MenuMarginAnalysis {
  rows: MenuMarginRow[]; // 판매량 순(팔린 메뉴) → 원가만 등록된 메뉴
  registeredCount: number; // 원가 등록 메뉴 수
  missingCount: number; // 판매는 있는데 원가 미등록인 메뉴 수
  periodQty: number;
  avgCostRate: number | null; // 판매량 가중 평균 원가율(원가 등록 메뉴, 소수 1자리)
  totalContribution: number; // 원가 등록 메뉴의 기간 총 공헌이익 합
  dangerMenus: MenuMarginRow[]; // 「많이 팔리는데 남는 게 없는 메뉴」
  warnRate: number;
  highVolumeCount: number;
}

/**
 * 판매 기록(menusale)과 메뉴 원가(menucost)로 메뉴별 마진을 계산한다.
 *  · 판매 기록은 storeIds · 기간(from~to, 양 끝 포함)으로 거른다.
 *  · 같은 메뉴 이름이라도 매장별 원가가 따로 있으면 그 매장의 원가를 우선 쓰고, 없으면 같은 이름의 원가 기록을 쓴다(매장 범위 안에서만).
 *  · 원가가 없는 메뉴는 costRate·contribution 을 null 로 두고 추정하지 않는다.
 */
export function analyzeMenuMargin(p: {
  sales: readonly MenuSale[];
  costs: readonly MenuCostEntry[];
  storeIds?: readonly StoreId[];
  from?: string | null;
  to?: string | null;
  warnRate?: number;
}): MenuMarginAnalysis {
  const warnRate = p.warnRate ?? MENU_COST_WARN_PCT;
  const inStores = (id: StoreId) => !p.storeIds || p.storeIds.includes(id);
  const costs = p.costs.filter((c) => inStores(c.storeId) && menuKey(c.menu));

  type Sold = { menu: string; key: string; qty: number; amount: number; byStore: Map<StoreId, number> };
  const sold = new Map<string, Sold>();
  for (const s of p.sales) {
    if (!inStores(s.storeId)) continue;
    if (p.from && s.date < p.from) continue;
    if (p.to && s.date > p.to) continue;
    const menu = String(s.menu ?? "").trim();
    const key = menuKey(menu);
    if (!key) continue;
    const qty = Number(s.qty), amount = Number(s.amount);
    if (!Number.isFinite(qty) || !Number.isFinite(amount) || qty <= 0 || amount < 0) continue;
    const cur = sold.get(key);
    if (cur) { cur.qty += qty; cur.amount += amount; cur.byStore.set(s.storeId, (cur.byStore.get(s.storeId) ?? 0) + qty); }
    else sold.set(key, { menu, key, qty, amount, byStore: new Map([[s.storeId, qty]]) });
  }

  const costFor = (key: string, byStore?: Map<StoreId, number>): MenuCostEntry | null => {
    if (byStore && byStore.size) {
      const topStore = [...byStore.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const same = costs.find((c) => c.storeId === topStore && menuKey(c.menu) === key);
      if (same) return same;
    }
    return costs.find((c) => menuKey(c.menu) === key) ?? null;
  };

  const rowOf = (menu: string, key: string, qty: number, amount: number, c: MenuCostEntry | null): MenuMarginRow => {
    if (!c) {
      return { menu, key, qty, salesAmount: amount, salesRank: null, hasCost: false, costId: null, price: null, foodCost: null, packagingCost: null, totalCost: null, costRate: null, marginPerUnit: null, contribution: null, highVolume: false, lowMargin: false, danger: false };
    }
    const u = menuUnitEconomics(c);
    return {
      menu, key, qty, salesAmount: amount, salesRank: null, hasCost: true, costId: c.id,
      price: u.price, foodCost: u.foodCost, packagingCost: u.packagingCost, totalCost: u.totalCost,
      costRate: u.costRate, marginPerUnit: u.marginPerUnit, contribution: u.marginPerUnit * qty,
      highVolume: false, lowMargin: u.costRate != null && u.costRate >= warnRate, danger: false,
    };
  };

  const soldRows: MenuMarginRow[] = [...sold.values()].map((s) => rowOf(s.menu, s.key, s.qty, s.amount, costFor(s.key, s.byStore)));
  soldRows.sort((a, b) => b.qty - a.qty || b.salesAmount - a.salesAmount || a.menu.localeCompare(b.menu, "ko"));
  const soldCount = soldRows.length;
  const highVolumeCount = soldCount ? Math.min(soldCount, Math.max(MENU_HIGH_VOLUME_TOP, Math.ceil(soldCount * MENU_HIGH_VOLUME_SHARE))) : 0;
  soldRows.forEach((r, i) => {
    r.salesRank = i + 1;
    r.highVolume = i < highVolumeCount;
    r.danger = r.highVolume && r.lowMargin;
  });

  const costOnlyRows: MenuMarginRow[] = [];
  const seenCostIds = new Set<string>();
  for (const c of costs) {
    const key = menuKey(c.menu);
    if (sold.has(key)) continue;
    if (seenCostIds.has(c.id)) continue;
    seenCostIds.add(c.id);
    costOnlyRows.push(rowOf(String(c.menu).trim(), key, 0, 0, c));
  }
  costOnlyRows.sort((a, b) => a.menu.localeCompare(b.menu, "ko"));
  const rows = [...soldRows, ...costOnlyRows];

  const registered = rows.filter((r) => r.hasCost);
  let weightedCost = 0, weightedPrice = 0;
  for (const r of registered) {
    if (r.qty > 0 && r.totalCost != null && r.price != null) { weightedCost += r.totalCost * r.qty; weightedPrice += r.price * r.qty; }
  }
  const avgCostRate = weightedPrice > 0 ? round1((weightedCost / weightedPrice) * 100) : null;
  const totalContribution = registered.reduce((a, r) => a + (r.contribution ?? 0), 0);
  const dangerMenus = soldRows.filter((r) => r.danger);
  return {
    rows, registeredCount: registered.length, missingCount: soldRows.filter((r) => !r.hasCost).length,
    periodQty: soldRows.reduce((a, r) => a + r.qty, 0), avgCostRate, totalContribution, dangerMenus, warnRate, highVolumeCount,
  };
}

/** 그 매장에서 같은 메뉴 이름의 원가 기록을 찾는다(원가 입력 모달에서 기존 값 불러오기). */
export function findMenuCost(costs: readonly MenuCostEntry[], storeId: StoreId, menu: string): MenuCostEntry | null {
  const k = menuKey(menu);
  return costs.find((c) => c.storeId === storeId && menuKey(c.menu) === k) ?? null;
}
