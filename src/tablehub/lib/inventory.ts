// 식자재·원가(순수 함수).
import type { Ingredient, MenuSale, Recipe, StockCount, Tx } from "./types";

export interface MenuCost { menu: string; price: number; cost: number; rate: number; missing: number }
export function menuCost(recipe: Recipe, ings: Ingredient[]): MenuCost {
  const at = new Map(ings.map((i) => [i.id, i]));
  let cost = 0, missing = 0;
  for (const l of recipe.lines) { const i = at.get(l.ingredientId); if (!i) { missing++; continue; } cost += i.unitPrice * l.qty; }
  cost = Math.round(cost);
  return { menu: recipe.menu, price: recipe.price, cost, rate: recipe.price > 0 ? Math.round((cost / recipe.price) * 1000) / 10 : 0, missing };
}

const key = (s: string) => s.replace(/\s+/g, "").toLowerCase();

/** 판매 수량 × 레시피 = 식자재별 이론 사용량. */
export function theoreticalUsage(sales: MenuSale[], recipes: Recipe[]): Map<string, number> {
  const byMenu = new Map(recipes.map((r) => [`${r.storeId}:${key(r.menu)}`, r]));
  const use = new Map<string, number>();
  for (const s of sales) {
    const r = byMenu.get(`${s.storeId}:${key(s.menu)}`);
    if (!r) continue;
    for (const l of r.lines) use.set(l.ingredientId, (use.get(l.ingredientId) ?? 0) + l.qty * s.qty);
  }
  return use;
}

/** 레시피가 없는 판매 메뉴(등록 안내용). */
export function unmatchedMenus(sales: MenuSale[], recipes: Recipe[]): string[] {
  const have = new Set(recipes.map((r) => `${r.storeId}:${key(r.menu)}`));
  return [...new Set(sales.filter((s) => !have.has(`${s.storeId}:${key(s.menu)}`)).map((s) => s.menu))];
}

export interface PriceChange { ingredientId: string; name: string; prev: number; next: number; pct: number }
/** 매입 품목을 재고·단가에 반영한 새 식자재 목록과 10% 이상 오른 품목. */
export function applyPurchase(ings: Ingredient[], tx: Pick<Tx, "items" | "storeId" | "vendor">): { next: Ingredient[]; changes: PriceChange[] } {
  const changes: PriceChange[] = [];
  const next = ings.map((i) => ({ ...i }));
  for (const it of tx.items ?? []) {
    const hit = next.find((i) => i.storeId === tx.storeId && (i.id === it.ingredientId || key(i.name) === key(it.name)));
    if (!hit || !(it.qty > 0)) continue;
    hit.stock = Math.round((hit.stock + it.qty) * 1000) / 1000;
    if (it.unitPrice > 0 && it.unitPrice !== hit.unitPrice) {
      const pct = hit.unitPrice > 0 ? Math.round(((it.unitPrice - hit.unitPrice) / hit.unitPrice) * 1000) / 10 : 0;
      if (pct >= 10) changes.push({ ingredientId: hit.id, name: hit.name, prev: hit.unitPrice, next: it.unitPrice, pct });
      hit.prevPrice = hit.unitPrice;
      hit.unitPrice = it.unitPrice;
    }
    if (tx.vendor && !hit.vendor) hit.vendor = tx.vendor;
  }
  return { next, changes };
}

export interface OrderLine { ingredientId: string; name: string; unit: string; stock: number; safety: number; dailyUse: number; daysLeft: number | null; suggest: number; vendor: string }
/** 안전재고 미만이거나 N일 안에 바닥나는 품목 → 거래처별 발주 제안. */
export function orderSuggestions(ings: Ingredient[], usage7d: Map<string, number>, horizonDays = 3): Record<string, OrderLine[]> {
  const out: Record<string, OrderLine[]> = {};
  for (const i of ings) {
    const dailyUse = (usage7d.get(i.id) ?? 0) / 7;
    const daysLeft = dailyUse > 0 ? Math.round((i.stock / dailyUse) * 10) / 10 : null;
    const low = i.stock < i.safety;
    const soon = daysLeft != null && daysLeft <= horizonDays;
    if (!low && !soon) continue;
    const want = Math.max(i.safety * 2, dailyUse * 7);
    const suggest = Math.max(0, Math.ceil(want - i.stock));
    const v = i.vendor || "거래처 미지정";
    (out[v] ??= []).push({ ingredientId: i.id, name: i.name, unit: i.unit, stock: i.stock, safety: i.safety, dailyUse: Math.round(dailyUse * 10) / 10, daysLeft, suggest, vendor: v });
  }
  return out;
}

export function orderText(storeName: string, vendor: string, lines: OrderLine[], date: string): string {
  return [`[발주서] ${storeName}`, `거래처: ${vendor}`, `발주일: ${date}`, "", ...lines.map((l, n) => `${n + 1}. ${l.name} ${l.suggest}${l.unit}`), "", "납품 가능 일정을 회신 부탁드립니다."].join("\n");
}

/** 실사 로스율(%) = (이론 − 실사) ÷ 이론. */
export function lossRate(c: Pick<StockCount, "counted" | "theoretical">): number {
  return c.theoretical > 0 ? Math.round(((c.theoretical - c.counted) / c.theoretical) * 1000) / 10 : 0;
}

export function expiringSoon(ings: Ingredient[], today: string, days = 3): Ingredient[] {
  const limit = new Date(today + "T00:00:00"); limit.setDate(limit.getDate() + days);
  const lim = `${limit.getFullYear()}-${String(limit.getMonth() + 1).padStart(2, "0")}-${String(limit.getDate()).padStart(2, "0")}`;
  return ings.filter((i) => i.expiry && i.expiry <= lim);
}
