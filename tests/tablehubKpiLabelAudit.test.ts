// 테이블허브 KPI 숫자·라벨 전수 감사 — 장부·홈·손익·매출 분석·직원·근태 화면의 비율·부제·단위·부호 검산.
// 2026-01~12 대운목장 규모(매출 POS 619,765,490원 · 매입·지출 667,017,737원 · 식자재 210,200,000원)로
// 「식자재 원가율 160.5%」가 재현되지 않고, 조회 매출(POS)과 같은 분모로 33.9%가 나오는지 확인한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pnlRows, summarize } from "../src/tablehub/lib/finance";
import { monthlySales } from "../src/tablehub/lib/finance";
import { monthlySalesWithPos, posPeriodCoverage, posPeriodTotals, withPosSales } from "../src/tablehub/lib/posMonth";
import { deltaPctText, ledgerKpiCards, numText, optRateText, rateText, ratioText, signedPctText, signedWonText, wonText } from "../src/tablehub/lib/kpiLabels";
import type { PosMonth, Tx } from "../src/tablehub/lib/types";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

const tx = (p: Partial<Tx>): Tx => ({ id: Math.random().toString(36).slice(2), kind: "tx", storeId: "daewoon", date: "2026-12-01", type: "매출", category: "매장 매출", amount: 0, ...p });

/** 2026년 1~12월 POS 월별종합 — 합계 619,765,490원 · 3,978건. */
function pos2026(): PosMonth[] {
  const month = (m: number) => `2026-${String(m).padStart(2, "0")}`;
  return Array.from({ length: 12 }, (_, i) => {
    const net = 51_647_124 + (i === 0 ? 2 : 0);
    const count = 331 + (i === 0 ? 6 : 0);
    return {
      id: `posmonth-daewoon-${month(i + 1)}`, kind: "posmonth" as const, storeId: "daewoon" as const, dedupKey: `posmonth:daewoon:${month(i + 1)}`,
      month: month(i + 1), source: "firstpos" as const, businessDays: 30, gross: net, discount: 0, net, count, avgTicket: Math.round(net / count),
      supply: Math.round(net / 1.1), vat: net - Math.round(net / 1.1),
      payment: { total: net, cash: 0, cashReceipt: 0, card: net, other: 0 }, channel: { hall: net, takeout: 0, delivery: 0 },
    };
  });
}

/** 2026년 대운목장 장부: 일별 매출 tx 는 3개월치 130,966,000원뿐이지만 지출·식자재는 연간 667,017,737원. */
function annualLedger(): Tx[] {
  const txs: Tx[] = [];
  // 장부 일별 매출(2026-10~12, 상한 자료가 아직 연동 전이던 기간) — 합계 130,966,000원
  const bookSales = [43_655_000, 43_656_000, 43_655_000];
  bookSales.forEach((amt, i) => txs.push(tx({ id: `s${i}`, date: `2026-${10 + i}-15`, type: "매출", channel: "홀", category: "매장 매출", amount: amt })));
  txs.push(tx({ id: "food", date: "2026-06-30", type: "매입", category: "식자재/주류", amount: 210_200_000 }));
  txs.push(tx({ id: "labor", date: "2026-06-30", type: "지출", category: "인건비/급여", amount: 168_000_000 }));
  txs.push(tx({ id: "etc1", date: "2026-06-30", type: "지출", category: "소모품/수선", amount: 100_000_000 }));
  txs.push(tx({ id: "rent", date: "2026-06-30", type: "지출", category: "임대료/관리비", amount: 176_817_737 }));
  txs.push(tx({ id: "loan", date: "2026-06-30", type: "지출", category: "대출원리금/이자", amount: 12_000_000 }));
  return txs;
}

test("표기 규칙: 천 단위 콤마 · 원 단위 · 유니코드 마이너스(−) · 분모 0은 「—」", () => {
  assert.equal(numText(-23_913_500), "−23,913,500");
  assert.equal(numText(-0), "0"); // -0 은 0 ("-0" 금지)
  assert.equal(wonText(-0), "0원");
  assert.equal(wonText(-23_913_500), "−23,913,500원");
  assert.equal(wonText(0), "0원");
  assert.equal(signedWonText(1_200), "+1,200원");
  assert.equal(signedWonText(-56_000), "−56,000원");
  assert.equal(signedWonText(0), "0원");
  assert.equal(rateText(33.9, 619_765_490), "33.9%");
  assert.equal(rateText(-175.6, 1000), "−175.6%");
  assert.equal(optRateText(-25), "−25%");
  assert.equal(optRateText(null), "—");
  assert.equal(rateText(0, 0), "—");
  assert.equal(ratioText(1_000, 0), "—");
  assert.equal(ratioText(1_000, 4_000), "25%");
  assert.equal(signedPctText(-4.5), "−4.5%");
  assert.equal(signedPctText(4.5), "+4.5%");
  assert.equal(signedPctText(0), "0%");
  assert.equal(deltaPctText(-4.5), "▼ −4.5%");
  assert.equal(deltaPctText(12.3), "▲ +12.3%");
  assert.equal(deltaPctText(null), "직전 기간 자료 없음");
});

test("검산(2026 대운목장): 식자재 원가율은 장부 매출(130,966,000원)이 아니라 조회 매출(POS 619,765,490원)이 분모 → 33.9%, 160.5%가 아니다", () => {
  const txs = annualLedger();
  const pos = posPeriodTotals(pos2026(), ["daewoon"], "년", "2026-12-26")!;
  assert.equal(pos.net, 619_765_490);
  assert.equal(pos.count, 3_978);
  assert.equal(pos.months, 12);

  // 장부(tx)만 요약 — 장부 매출 130,966,000원 기준 원가율은 160.5% (화면에 나오던 잘못된 숫자의 원인)
  const sum = summarize({ txs, fixed: [], from: "2026-01-01", to: "2026-12-31", storeIds: ["daewoon"], includeNonOperating: true });
  assert.equal(sum.sales, 130_966_000);
  assert.equal(sum.food, 210_200_000);
  assert.equal(sum.labor, 168_000_000);
  assert.equal(sum.otherExpense, 288_817_737); // 영업 276,817,737 + 비영업 12,000,000
  assert.equal(sum.food + sum.otherExpense + sum.labor, 667_017_737);
  assert.equal(sum.costRate, 160.5); // 장부 매출 기준 — 이제 화면 원가율에 쓰지 않는다
  assert.equal(sum.nonOpCount, 1);
  assert.equal(sum.nonOpAmount, 12_000_000);

  // 화면과 같은 계산: POS 원본 실매출을 매출로 바꾸면 원가율·이익률이 POS 매출 기준으로 다시 계산된다
  const view = withPosSales(sum, pos.net);
  assert.equal(view.sales, 619_765_490);
  assert.equal(view.costRate, 33.9);
  assert.equal(view.profit, 619_765_490 - 667_017_737);

  const k = ledgerKpiCards({ sum, view, pos: { label: pos.label, count: pos.count, months: pos.months }, period: "년", pending: 0 });
  // 조회 매출 카드
  assert.equal(k.sales.label, "조회 매출");
  assert.equal(k.sales.value, "619,765,490");
  assert.equal(k.sales.unit, "원");
  assert.equal(k.sales.sub, "3,978건 · 2026년 POS 월별종합");
  // 매입·지출 카드 — 값은 장부 합계 그대로, 원가율은 조회 매출(POS) 대비
  assert.equal(k.expense.label, "매입·지출");
  assert.equal(k.expense.value, "667,017,737");
  assert.equal(k.expense.sub, "식자재 원가율 33.9% · POS 매출 대비");
  assert.ok(!k.expense.sub.includes("160.5"), "장부 매출 기준 160.5% 가 원가율로 나오면 안 된다");
  // 비영업 출금 각주
  assert.equal(k.nonOpNote, "매입·지출 합계에는 대출원리금·계좌이체 같은 비영업 출금 1건(12,000,000원)이 포함됩니다.");
  // 배달 수수료 — 배달 매출이 없으면 0원의 0% 대신 기록 없음
  assert.equal(k.fee.value, "0");
  assert.equal(k.fee.sub, "배달 매출 기록 없음 · 장부 기준");
  assert.equal(k.settle.value, "0");
});

test("검산: POS 기록이 연중 일부(3개월)만 있으면 매출 부제에 기록 개월 수를 밝힌다", () => {
  const txs = annualLedger();
  const pos = posPeriodTotals(pos2026().slice(9), ["daewoon"], "년", "2026-12-26")!;
  assert.equal(pos.months, 3);
  const sum = summarize({ txs, fixed: [], from: "2026-01-01", to: "2026-12-31", storeIds: ["daewoon"], includeNonOperating: true });
  const view = withPosSales(sum, pos.net);
  const k = ledgerKpiCards({ sum, view, pos: { label: pos.label, count: pos.count, months: pos.months }, period: "년", pending: 0 });
  assert.equal(k.sales.sub, "993건 · 2026년 POS 월별종합 (기록 3개월)");
  // 월간은 개월 수를 붙이지 않는다
  const posDec = posPeriodTotals(pos2026(), ["daewoon"], "월", "2026-12-01")!;
  const kMonth = ledgerKpiCards({ sum, view: withPosSales(sum, posDec.net), pos: { label: posDec.label, count: posDec.count, months: posDec.months }, period: "월", pending: 0 });
  assert.equal(kMonth.sales.sub, "331건 · 2026년 12월 POS 월별종합");
});

test("분모 0: 매출이 0이면 원가율·배달 수수료율을 0%로 적지 않고 「—」·기록 없음으로 적는다", () => {
  const txs = [tx({ id: "e", date: "2026-12-05", type: "지출", category: "소모품/수선", amount: 50_000 })];
  const sum = summarize({ txs, fixed: [], from: "2026-12-01", to: "2026-12-31", storeIds: ["daewoon"], includeNonOperating: true });
  const k = ledgerKpiCards({ sum, view: sum, pos: null, period: "월", pending: 0 });
  assert.equal(k.sales.value, "0");
  assert.equal(k.expense.value, "50,000");
  assert.equal(k.expense.sub, "식자재 원가율 — · 매출 기록 없음");
  assert.equal(k.fee.sub, "배달 매출 기록 없음");
  assert.equal(k.nonOpNote, null);
  // 장부(일·주 등 비POS)에서 매출이 있으면 장부 매출 기준 원가율을 쓴다
  const withSales = summarize({ txs: [...txs, tx({ id: "s", amount: 200_000, category: "매장 매출" })], fixed: [], from: "2026-12-01", to: "2026-12-31", storeIds: ["daewoon"], includeNonOperating: true });
  const k2 = ledgerKpiCards({ sum: withSales, view: withSales, pos: null, period: "월", pending: 0 });
  assert.equal(k2.sales.sub, "1건");
  assert.equal(k2.expense.sub, "식자재 원가율 0%"); // 분모(매출)가 있으므로 0%는 사실
});

test("손익(pnlRows): 매출이 0이면 매출 행도 100%가 아니라 null(화면 「—」), 매출이 있으면 매출 행 100%", () => {
  const zero = summarize({ txs: [tx({ type: "지출", category: "소모품/수선", amount: 10_000 })], fixed: [], from: "2026-12-01", to: "2026-12-31", storeIds: ["daewoon"] });
  assert.ok(pnlRows(zero).every((r) => r.rate === null));
  const some = summarize({
    txs: [tx({ amount: 1_000_000 }), tx({ type: "매입", category: "식자재/주류", amount: 350_000 })],
    fixed: [], from: "2026-12-01", to: "2026-12-31", storeIds: ["daewoon"],
  });
  const rows = pnlRows(some);
  assert.equal(rows[0].label, "매출"); assert.equal(rows[0].rate, 100);
  assert.equal(rows.find((r) => r.label === "식자재 원가")!.rate, 35);
});

test("매장 범위를 POS 기록이 모두 덮을 때만 POS 원본을 쓴다 — 일부 매장만 POS 면 장부 기준(원가율 왜곡 방지)", () => {
  const records = pos2026().map((r) => ({ ...r })); // 대운목장만 POS 기록
  assert.deepEqual(posPeriodCoverage(records, ["daewoon"], "월", "2026-12-01"), { posStores: ["daewoon"], missing: [], full: true });
  const cov = posPeriodCoverage(records, ["daewoon", "black"], "년", "2026-12-26");
  assert.deepEqual(cov, { posStores: ["daewoon"], missing: ["black"], full: false });

  const txs = annualLedger();
  const sum = summarize({ txs, fixed: [], from: "2026-01-01", to: "2026-12-31", storeIds: ["daewoon", "black"], includeNonOperating: true });
  const k = ledgerKpiCards({ sum, view: sum, pos: null, posPartial: { covered: 1, total: 2 }, period: "년", pending: 0 });
  assert.match(k.sales.sub, /POS 기록 1\/2개 매장만 있어 장부 기준/);
  assert.equal(k.posPartialNote, "POS 월별 기록이 1/2개 매장만 있어 매출·원가율은 장부(tx) 기준으로 표시했습니다.");
  assert.equal(k.expense.sub, `식자재 원가율 ${Math.round((sum.food / sum.sales) * 1000) / 10}%`); // 같은 장부 기준의 분모를 쓴다
  assert.equal(ledgerKpiCards({ sum, view: sum, pos: null, period: "년", pending: 0 }).posPartialNote, null);

  // 월별 추이: 범위를 POS 기록이 모두 덮는 달만 POS 실매출로 바꾼다
  const months = monthlySales(txs, ["daewoon", "black"], "2026-12", 12);
  const pts = monthlySalesWithPos(months, records, ["daewoon", "black"]);
  assert.ok(pts.every((p) => p.pos === false));
  const ptsOne = monthlySalesWithPos(months, records, ["daewoon"]);
  assert.ok(ptsOne.filter((p) => p.sales > 0).every((p) => p.pos === true));
});

test("매출 분석·마감 영수증·직원·근태: 부호·단위·중복 비율 라벨 정리", () => {
  // 화면 코드가 공통 표기 규칙(kpiLabels)을 쓰고, 잘못된 옛 문구가 남아 있지 않다
  const ledger = src("../src/app/tablehub/ledger/page.tsx");
  assert.ok(ledger.includes("ledgerKpiCards"));
  assert.ok(ledger.includes("kpi.expense.sub"));
  assert.ok(ledger.includes("kpi.nonOpNote"));
  assert.ok(ledger.includes("posPeriodCoverage"));
  assert.ok(ledger.includes("kpi.posPartialNote"));
  assert.ok(!ledger.includes("sub={`식자재 원가율 ${sum.costRate}%`}"), "장부 매출 기준 원가율을 KPI 부제로 쓰지 않는다");
  assert.ok(ledger.includes("금액(원)"));

  const home = src("../src/app/tablehub/page.tsx");
  assert.ok(home.includes("식자재 원가율 {rateText(sum.costRate, sum.sales)}"));
  assert.ok(home.includes("영업이익률 {rateText(sum.profitRate, sum.sales)}"));
  assert.ok(home.includes("지출은 장부 기준"));
  assert.ok(home.includes("posPeriodCoverage"));
  assert.ok(home.includes("posPartial"));
  assert.ok(!home.includes("· 원가율 {sum.costRate"));

  const hs = src("../src/tablehub/components/HomeSnapshot.tsx");
  assert.ok(hs.includes("지출(전체)"));
  assert.ok(hs.includes('data-cost="지출"'));

  const pnl = src("../src/app/tablehub/pnl/page.tsx");
  assert.ok(pnl.includes("일별 장부(tx) 기준"));
  assert.ok(pnl.includes("POS 월별 마감은 반영하지 않음"));
  assert.ok(pnl.includes("rateText(r.costRate, r.sales)"));
  assert.ok(pnl.includes("wonText(r.amount)"));
  assert.ok(pnl.includes("식자재 원가율"));
  assert.ok(pnl.includes("영업이익률"));
  assert.ok(pnl.includes("{optRateText(r.rate)}"));
  assert.ok(!pnl.includes("{r.amount.toLocaleString(\"ko-KR\")}"));

  const ui = src("../src/tablehub/components/ui.tsx");
  assert.ok(ui.includes("v < 0 ? \"▼ −\""));
  assert.ok(!ui.includes("{v > 0 ? \"▲ +\" : v < 0 ? \"▼ \" : \"\"}{v}%"));

  const analysis = src("../src/app/tablehub/analysis/page.tsx");
  assert.ok(analysis.includes("요일·시간대·현금은 일별 장부 기준"));
  assert.ok(analysis.includes("signedWonText(c.diff)"));
  assert.ok(analysis.includes("wonText(c.counted)"));
  assert.ok(!analysis.includes("`-${won(r.short)}`"));

  const panel = src("../src/tablehub/components/PosMonthPanel.tsx");
  assert.ok(panel.includes("signedPctText(d)"));
  assert.ok(panel.includes("ratioText(p.v, totals.net)"));
  const card = src("../src/tablehub/components/PosMonthSummaryCard.tsx");
  assert.ok(card.includes("deltaPctText(board.mom)"));
  const menu = src("../src/tablehub/components/MenuSalesPanel.tsx");
  assert.ok(menu.includes("sum.totalAmount > 0 ? `${it.share}%` : \"—\""));

  const receipt = src("../src/tablehub/components/ClosingReceiptCard.tsx");
  assert.ok(receipt.includes("wonText(-l.amount)"));
  assert.ok(receipt.includes("매출의 {keepPct}%가 내 것"));
  assert.ok(!receipt.includes("순이익률 {r.netRate}% · 매출의 {keepPct}%"), "같은 비율을 두 번 적지 않는다");

  const staff = src("../src/app/tablehub/staff/page.tsx");
  assert.ok(!staff.includes("−{won(p.tax.employee)}"), "공제가 0원일 때 −0원으로 적지 않는다");
  assert.ok(staff.includes("signedWonText(-p.tax.employee)"));
  assert.ok(staff.includes("signedWonText(-sum.employee)"));
  assert.ok(staff.includes("wonText(sum.gross)"));
  assert.ok(staff.includes("wonText(p.tax.net)"));

  const att = src("../src/app/tablehub/attendance/page.tsx");
  assert.ok(att.includes("taxTypeLabel(tt, month)"));
  assert.ok(att.includes("(원천징수 후)"));
  assert.ok(att.includes("(공제 없음)"));
  assert.ok(att.includes("시급제 직원"));
});
