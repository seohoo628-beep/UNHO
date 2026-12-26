// 메뉴별 원가(레시피)·마진 분석 (2026-12-26):
//  · 판매가·식자재 원가·포장재/부자재 원가 → 원가율% · 개당 마진 · 월 총 공헌이익
//  · 「많이 팔리는데 남는 게 없는 메뉴」 = 판매량 상위권 & 원가율 기준(45%) 이상
//  · 원가 미등록 메뉴는 추정하지 않음 · 매장 범위·기간 필터 · 권한(매니저 이상)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MENU_COST_WARN_PCT, MENU_DANGER_BADGE, analyzeMenuMargin, findMenuCost, menuKey, menuUnitEconomics,
} from "../src/tablehub/lib/menuMargin";
import { buildSeed } from "../src/tablehub/lib/seed";
import type { MenuCostEntry, MenuSale } from "../src/tablehub/lib/types";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

const sale = (date: string, menu: string, qty: number, amount: number, storeId: MenuSale["storeId"] = "daewoon"): MenuSale =>
  ({ id: `ms-${date}-${menu}`, kind: "menusale", storeId, date, menu, qty, amount });
const cost = (menu: string, price: number, foodCost: number, packagingCost = 0, storeId: MenuCostEntry["storeId"] = "daewoon", id = `mc-${storeId}-${menu}`): MenuCostEntry =>
  ({ id, kind: "menucost", storeId, menu, price, foodCost, packagingCost });

const COSTS: MenuCostEntry[] = [
  cost("한우 등심", 52000, 14040, 1500), // 15,540 / 52,000 = 29.9%
  cost("구도로 통닭", 23000, 9500, 1400), // 10,900 / 23,000 = 47.4% ← 원가율 기준 초과
  cost("생맥주", 5000, 1200, 300), // 1,500 / 5,000 = 30.0%
];
const SALES: MenuSale[] = [
  sale("2026-12-20", "한우 등심", 10, 520_000),
  sale("2026-12-21", "한우 등심", 5, 260_000),
  sale("2026-12-20", "구도로 통닭", 20, 460_000),
  sale("2026-12-21", "구도로 통닭", 13, 299_000),
  sale("2026-12-20", "생맥주", 50, 250_000),
  sale("2026-12-21", "생맥주", 38, 190_000),
  // 다른 매장·다른 기간은 빠진다
  sale("2026-12-21", "한우 등심", 99, 5_148_000, "black"),
  sale("2026-11-30", "구도로 통닭", 50, 1_150_000),
];

test("메뉴 1개 단위 경제성: 원가 합계·원가율·개당 마진·마진율", () => {
  const u = menuUnitEconomics({ price: 23000, foodCost: 9500, packagingCost: 1400 });
  assert.equal(u.totalCost, 10_900);
  assert.equal(u.costRate, 47.4);
  assert.equal(u.marginPerUnit, 12_100);
  assert.equal(u.marginRate, 52.6);
  // 판매가 0이면 원가율·마진율은 null(0으로 나누지 않는다)
  const z = menuUnitEconomics({ price: 0, foodCost: 1000, packagingCost: 0 });
  assert.equal(z.costRate, null);
  assert.equal(z.marginRate, null);
  assert.equal(z.marginPerUnit, -1000);
  assert.equal(menuKey("  구도로  통닭 "), "구도로 통닭");
  assert.equal(MENU_COST_WARN_PCT, 45);
  assert.equal(MENU_DANGER_BADGE, "많이 팔리는데 남는 게 없음");
});

test("메뉴별 마진: 판매량 순위·원가율·개당 마진·월 총 공헌이익 · 많이 팔리는데 남는 게 없는 메뉴", () => {
  const a = analyzeMenuMargin({ sales: SALES, costs: COSTS, storeIds: ["daewoon"], from: "2026-12-01", to: "2026-12-31" });
  assert.equal(a.rows.length, 3);
  assert.deepEqual(a.rows.map((r) => r.menu), ["생맥주", "구도로 통닭", "한우 등심"]); // 판매 수량 순
  assert.deepEqual(a.rows.map((r) => r.salesRank), [1, 2, 3]);
  assert.equal(a.rows.reduce((s, r) => s + r.qty, 0), 88 + 33 + 15);
  const [beer, chicken, beef] = a.rows;

  assert.equal(beer.qty, 88);
  assert.equal(beer.costRate, 30);
  assert.equal(beer.marginPerUnit, 3500);
  assert.equal(beer.contribution, 308_000); // 3,500 × 88
  assert.equal(beer.lowMargin, false);

  assert.equal(chicken.qty, 33);
  assert.equal(chicken.costRate, 47.4);
  assert.equal(chicken.marginPerUnit, 12_100);
  assert.equal(chicken.contribution, 399_300); // 12,100 × 33
  assert.equal(chicken.lowMargin, true);
  assert.equal(chicken.highVolume, true);
  assert.equal(chicken.danger, true);

  assert.equal(beef.qty, 15);
  assert.equal(beef.costRate, 29.9);
  assert.equal(beef.marginPerUnit, 36_460);
  assert.equal(beef.contribution, 546_900); // 36,460 × 15
  assert.equal(beef.danger, false);

  // 판매 메뉴 3종 → 상위 3위 안 = 모두 상위권(메뉴가 적으면 전체), 원가율 기준을 넘은 구도로 통닭만 danger
  assert.equal(a.highVolumeCount, 3);
  assert.deepEqual(a.dangerMenus.map((r) => r.menu), ["구도로 통닭"]);
  assert.equal(a.registeredCount, 3);
  assert.equal(a.missingCount, 0);
  assert.equal(a.totalContribution, 546_900 + 399_300 + 308_000);
  assert.equal(a.totalContribution, 1_254_200);
  assert.equal(a.avgCostRate, 36.6); // (15,540×15 + 10,900×33 + 1,500×88) ÷ (52,000×15 + 23,000×33 + 5,000×88)
  assert.equal(a.warnRate, 45);
});

test("판매량 상위권 기준: 메뉴가 많으면 상위 30%(최소 3위) — 상위권 밖의 고원가 메뉴는 danger 가 아니다", () => {
  const sales: MenuSale[] = [];
  const costs: MenuCostEntry[] = [];
  for (let i = 1; i <= 12; i++) {
    const menu = `메뉴${i}`;
    const qty = 100 - i; // 1위 메뉴1(99개) … 12위 메뉴12(88개)
    sales.push(sale("2026-12-10", menu, qty, qty * 10000));
    // 4위·5위 메뉴는 원가율 60% (비싼 원가), 나머지는 30%
    costs.push(i === 4 || i === 5 ? cost(menu, 10000, 6000) : cost(menu, 10000, 3000));
  }
  const a = analyzeMenuMargin({ sales, costs, storeIds: ["daewoon"], from: "2026-12-01", to: "2026-12-31" });
  assert.equal(a.rows.length, 12);
  assert.equal(a.highVolumeCount, 4); // ceil(12 × 0.3) = 4
  const by = Object.fromEntries(a.rows.map((r) => [r.menu, r]));
  assert.equal(by["메뉴4"].highVolume, true);
  assert.equal(by["메뉴4"].lowMargin, true);
  assert.equal(by["메뉴4"].danger, true);
  assert.equal(by["메뉴5"].highVolume, false); // 5위 → 상위권 밖
  assert.equal(by["메뉴5"].lowMargin, true); // 원가율은 기준 초과
  assert.equal(by["메뉴5"].danger, false);
  assert.deepEqual(a.dangerMenus.map((r) => r.menu), ["메뉴4"]);
  // 원가율 기준을 넘게(50%) 바꾸면 danger 가 사라진다
  const a2 = analyzeMenuMargin({ sales, costs, storeIds: ["daewoon"], from: "2026-12-01", to: "2026-12-31", warnRate: 70 });
  assert.deepEqual(a2.dangerMenus, []);
  assert.equal(a2.warnRate, 70);
  assert.equal(a2.rows.find((r) => r.menu === "메뉴4")?.lowMargin, false);
});

test("원가 미등록 메뉴는 추정하지 않는다 · 원가만 등록된 메뉴도 보여 준다 · 기간·매장 필터", () => {
  const sales = [...SALES, sale("2026-12-22", "된장술밥", 10, 130_000)];
  const costs = [...COSTS, cost("치즈볶이", 15000, 4000, 500)]; // 기간 판매 없음
  const a = analyzeMenuMargin({ sales, costs, storeIds: ["daewoon"], from: "2026-12-01", to: "2026-12-31" });
  const by = Object.fromEntries(a.rows.map((r) => [r.menu, r]));
  assert.equal(by["된장술밥"].hasCost, false);
  assert.equal(by["된장술밥"].costRate, null);
  assert.equal(by["된장술밥"].marginPerUnit, null);
  assert.equal(by["된장술밥"].contribution, null);
  assert.equal(by["된장술밥"].danger, false);
  assert.equal(a.missingCount, 1);
  assert.equal(a.registeredCount, 4);
  // 원가만 등록된 메뉴는 맨 뒤에 qty 0
  assert.equal(a.rows[a.rows.length - 1].menu, "치즈볶이");
  assert.equal(by["치즈볶이"].qty, 0);
  assert.equal(by["치즈볶이"].hasCost, true);
  assert.equal(by["치즈볶이"].contribution, 0);
  assert.equal(by["치즈볶이"].salesRank, null);

  // 다른 매장 기록은 섞이지 않는다(black 한우 등심 99개 제외)
  assert.equal(by["한우 등심"].qty, 15);
  // 기간을 좁히면
  const oneDay = analyzeMenuMargin({ sales, costs, storeIds: ["daewoon"], from: "2026-12-20", to: "2026-12-20" });
  assert.equal(oneDay.rows.find((r) => r.menu === "한우 등심")?.qty, 10);
  assert.equal(oneDay.rows.find((r) => r.menu === "구도로 통닭")?.qty, 20);
  // 다른 매장 범위에서는 그 매장 원가 기록이 없으면 미등록으로 둔다
  const black = analyzeMenuMargin({ sales, costs, storeIds: ["black"], from: "2026-12-01", to: "2026-12-31" });
  assert.equal(black.rows.length, 1);
  assert.equal(black.rows[0].qty, 99);
  assert.equal(black.rows[0].hasCost, false); // 대운목장 원가를 끌어오지 않는다
  // 매장별 원가가 따로 있으면 그 매장 원가를 쓴다
  const withBlackCost = analyzeMenuMargin({ sales, costs: [...costs, cost("한우 등심", 52000, 20000, 1000, "black")], storeIds: ["black"], from: "2026-12-01", to: "2026-12-31" });
  assert.equal(withBlackCost.rows[0].costRate, 40.4); // 21,000 / 52,000
  assert.equal(withBlackCost.rows[0].lowMargin, false); // 40.4% < 기준 45%
  assert.equal(withBlackCost.rows[0].danger, false);
});

test("findMenuCost: 같은 매장·같은 메뉴 이름(공백 무시)의 원가 기록", () => {
  assert.equal(findMenuCost(COSTS, "daewoon", "구도로 통닭")?.price, 23000);
  assert.equal(findMenuCost(COSTS, "daewoon", " 구도로  통닭 ")?.price, 23000);
  assert.equal(findMenuCost(COSTS, "black", "구도로 통닭"), null);
  assert.equal(findMenuCost(COSTS, "daewoon", "없는 메뉴"), null);
});

test("체험 모드 메뉴 원가 예시: 대운목장 구도로 통닭이 「많이 팔리는데 남는 게 없는 메뉴」로 잡힌다", () => {
  const seed = buildSeed("2026-12-26");
  const sales = seed.filter((r) => r.kind === "menusale") as MenuSale[];
  const costs = seed.filter((r) => r.kind === "menucost") as MenuCostEntry[];
  const a = analyzeMenuMargin({ sales, costs, storeIds: ["daewoon"], from: "2026-12-01", to: "2026-12-26" });
  assert.equal(a.rows.length, 3);
  assert.equal(a.missingCount, 0);
  assert.deepEqual(a.dangerMenus.map((r) => r.menu), ["구도로 통닭"]);
  assert.ok(a.totalContribution > 0);
});

test("화면·권한: 메뉴별 판매량 탭 안 「원가·마진」 보기(?view=cost) · 많이 팔리는데 남는 게 없는 메뉴 강조 · 직원 차단", () => {
  const panel = src("../src/tablehub/components/MenuSalesPanel.tsx");
  assert.ok(panel.includes("import { MenuMarginPanel } from \"@th/components/MenuMarginPanel\""));
  assert.ok(panel.includes("원가·마진"));
  assert.ok(panel.includes("view === \"cost\""));
  assert.ok(panel.includes("get(\"view\") === \"cost\""));
  assert.ok(panel.includes("<MenuMarginPanel sales={mine} from={from} to={to} />"));
  // 기존 판매량 순위·기간·정렬은 그대로
  for (const k of ["총 판매 수량", "메뉴별 판매 순위", "MENU_SALES_RANGES", "MENU_SALES_SORTS"]) assert.ok(panel.includes(k), k);

  const mm = src("../src/tablehub/components/MenuMarginPanel.tsx");
  for (const k of ["원가 등록 메뉴", "평균 원가율", "월 총 공헌이익", "MENU_DANGER_BADGE", "식자재 원가", "포장재·부자재", "개당 마진", "원가율", "원가 미등록", "매니저 이상 권한에서만 열립니다", "th.can.staff", "th.save", "th.remove", "findMenuCost"]) {
    assert.ok(mm.includes(k), k);
  }
  assert.ok(mm.includes("analyzeMenuMargin"));

  const lib = src("../src/tablehub/lib/menuMargin.ts");
  assert.ok(lib.includes("MENU_COST_WARN_PCT = 45") && lib.includes("MENU_DANGER_BADGE"));

  const css = src("../src/app/tablehub/tablehub.css");
  for (const k of [".th-mm-danger", ".th-mm-row", ".th-mm-flag.red", ".th-mm-row.danger .bar i"]) assert.ok(css.includes(k), k);

  const notice = src("../src/tablehub/server/notice.ts");
  assert.ok(notice.includes("menucost: \"메뉴 원가\"") && notice.includes("/tablehub/analysis?tab=menu&view=cost"));
});
