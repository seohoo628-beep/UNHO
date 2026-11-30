import { test } from "node:test";
import assert from "node:assert/strict";
import { supplyExVat, autoShipCost, cartons, saleCalc, totals, lotStock, daysUntil, expiryLevel, lastMonths, type MdtSettings, type MdtSale } from "../src/lib/mudangtea";

// 테스트용 값(실제 거래 조건과 무관)
const s: MdtSettings = { supplyPriceIncl: 1100, vatRate: 0.1, retailPrice: 3000, shipPerCarton: 500, boxesPerCarton: 10 };

test("공급가: VAT 포함 입력 → VAT 별도 환산", () => {
  assert.equal(Math.round(supplyExVat(s)!), 1000);
  assert.equal(supplyExVat(null), null);
  assert.equal(supplyExVat({ ...s, supplyPriceIncl: null }), null);
});

test("배송비: 카톤(1건)당, 올림", () => {
  assert.equal(autoShipCost(10, s), 500);
  assert.equal(autoShipCost(11, s), 1000);
  assert.equal(autoShipCost(0, s), null);
  assert.equal(cartons(21, s), 3);
  assert.equal(autoShipCost(5, { ...s, shipPerCarton: null }), null);
});

test("판매 1건 계산과 합계", () => {
  const a: MdtSale = { id: "a", saleDate: "2026-11-14", accountId: "x", lotId: "L1", qty: 10, unitPrice: 2000, shipCost: 500, note: "" };
  const b: MdtSale = { ...a, id: "b", qty: 5, shipCost: null, lotId: "" };
  assert.deepEqual(saleCalc(a, s), { revenue: 20000, cost: 10000, ship: 500, profit: 9500 });
  const t = totals([a, b], s);
  assert.equal(t.revenue, 30000); assert.equal(t.cost, 15000); assert.equal(t.ship, 500); assert.equal(t.profit, 14500); assert.equal(t.boxes, 15);
  assert.equal(saleCalc(a, null).cost, 0);
});

test("로트 재고 = 입고 − 그 로트 판매", () => {
  const sales = [{ id: "a", saleDate: "", accountId: "", lotId: "L1", qty: 7, unitPrice: 0, shipCost: 0, note: "" }, { id: "b", saleDate: "", accountId: "", lotId: "L2", qty: 3, unitPrice: 0, shipCost: 0, note: "" }];
  assert.equal(lotStock({ id: "L1", lotNo: "", receivedDate: "", expiry: "", qtyIn: 20, note: "" }, sales), 13);
});

test("유통기한 일수·등급, 최근 월", () => {
  assert.equal(daysUntil("2026-12-14", "2026-11-14"), 30);
  assert.equal(daysUntil("", "2026-11-14"), null);
  assert.equal(expiryLevel(-1), "past");
  assert.equal(expiryLevel(90), "urgent");
  assert.equal(expiryLevel(150), "watch");
  assert.equal(expiryLevel(400), "ok");
  assert.deepEqual(lastMonths("2026-02-10", 3), ["2025-12", "2026-01", "2026-02"]);
});

test("영업현황: 구분 — 기본 순서, 직접 추가, 예전 이름 정리", async () => {
  const { toLine, allLines, parseCustomLines, settingsIdOf } = await import("../src/lib/mudangtea");
  assert.equal(toLine(undefined), "무당티");
  assert.equal(toLine("기타 유통"), "기타");
  assert.equal(toLine(" 건어물 "), "건어물");
  assert.deepEqual(parseCustomLines('["건어물","김치","건어물",3,""]'), ["건어물"]);
  assert.deepEqual(parseCustomLines("깨진 값"), []);
  assert.deepEqual(allLines(["건어물"], ["무당티", "수산", "기타"]), ["주비", "무당티", "코코보틀", "김치", "야채 및 청과류", "건어물", "수산", "기타"]);
  assert.deepEqual([settingsIdOf("무당티"), settingsIdOf("주비"), settingsIdOf("기타"), settingsIdOf("김치")], ["main", "jubi", "etc", "김치"]);
});

test("영업현황: 수량 단위 — 저장값 우선, 없으면 김치·청과는 kg", async () => {
  const { parseUnits, unitOf } = await import("../src/lib/mudangtea");
  const saved = parseUnits('{"김치":"포기","주비":" ","x":3}');
  assert.deepEqual(saved, { "김치": "포기" });
  assert.deepEqual([unitOf("김치", saved), unitOf("야채 및 청과류", saved), unitOf("무당티", saved), unitOf("새구분")], ["포기", "kg", "박스", "박스"]);
  assert.deepEqual(parseUnits("깨진 값"), {});
});

test("상황판: 영업현황 이번 달 매출을 구분별로 합친다", async () => {
  const { salesByLine } = await import("../src/lib/situation");
  const r = salesByLine(
    [{ account_id: "a", qty: 2, unit_price: 1000 }, { account_id: "b", qty: 1, unit_price: 5000 }, { account_id: "c", qty: 3, unit_price: 1000 }, { account_id: "없음", qty: 1, unit_price: 100 }],
    [{ id: "a", line: "주비" }, { id: "b", line: "김치" }, { id: "c" }]
  );
  assert.deepEqual(r, { total: 10100, byLine: [{ line: "김치", revenue: 5000 }, { line: "무당티", revenue: 3100 }, { line: "주비", revenue: 2000 }] });
});

test("영업현황: 판매 구성 손익 — 무료배송 기준 이상만 본사 배송비, 품목 공급가로 원가", async () => {
  const { parseCatalogs, bundleCalc, productCosts, saleCalc } = await import("../src/lib/mudangtea");
  const c = parseCatalogs(JSON.stringify({ "주비": { products: [{ name: "앰플", cost: 5900 }, { name: "", cost: 1 }], bundles: [
    { name: "1세트", product: "앰플", qty: 1, retail: 55000, price: 29900, supplyIncl: 16400 },
    { name: "5세트", product: "앰플", qty: 5, retail: 275000, price: 135900, supplyIncl: 82000 },
    { name: "가격 없음" }], freeShipOver: 100000 } }))["주비"];
  assert.equal(c.products.length, 1);
  assert.equal(c.bundles.length, 2);
  const one = bundleCalc(c.bundles[0], c, 3000);
  assert.deepEqual([one.supplyEx, one.cost, one.ship, one.margin], [14909, 5900, 0, 9009]);
  const five = bundleCalc(c.bundles[1], c, 3000);
  assert.deepEqual([five.supplyEx, five.cost, five.ship, five.margin], [74545, 29500, 3000, 42045]);
  const s = { supplyPriceIncl: null, vatRate: 0.1, retailPrice: null, shipPerCarton: 3000, boxesPerCarton: 9999, productCosts: productCosts(c) };
  assert.deepEqual(saleCalc({ qty: 10, unitPrice: 14909, shipCost: 3000, product: "앰플" }, s), { revenue: 149090, cost: 59000, ship: 3000, profit: 87090 });
  assert.equal(saleCalc({ qty: 10, unitPrice: 14909, shipCost: 0 }, s).cost, 0);
  assert.deepEqual(parseCatalogs("깨진 값"), {});
});
