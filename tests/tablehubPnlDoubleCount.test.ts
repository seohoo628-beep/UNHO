// 테이블허브 손익 이중 합산·가짜 적자 방지 (2026-12-25):
// 1) 은행 출금으로 실제 임대료·공과금 등을 이미 넣은 달에는 월 고정비 추정치를 더하지 않는다.
// 2) 장부에 실제 인건비 지출이 있는 달에는 급여 추정치를 더하지 않는다.
// 3) 비영업 출금(분리 4분류)은 기본으로 영업손익에서 뺀다(includeNonOperating 으로 더해 볼 수 있다).
// 4) 일·주 기간에 POS 월 합계만 있고 일별 매출이 크게 비면(posDailyCoverage) 이익을 산출 보류한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { summarize, pnlRows, daysInMonth } from "../src/tablehub/lib/finance";
import { estimateLaborWithLedger } from "../src/tablehub/lib/payroll";
import { posDailyCoverage, posPeriodTotals, withPosSales, POS_DAILY_COVERAGE_GAP } from "../src/tablehub/lib/posMonth";
import type { FixedCost, PosMonth, Staff, Tx } from "../src/tablehub/lib/types";

let seq = 0;
const tx = (p: Partial<Tx>): Tx => ({
  id: `t-${++seq}`, kind: "tx", storeId: "daewoon", date: "2026-12-22", type: "지출",
  category: "기타 영업지출", amount: 0, ...p,
});
const fixed = (name: string, category: string, monthly: number, storeId: FixedCost["storeId"] = "daewoon"): FixedCost =>
  ({ id: `fx-${name}`, kind: "fixed", storeId, name, category, monthly });

test("고정비 이중 합산 방지: 실제 임대료·공과금 지출이 있는 달은 월 고정비 추정치를 더하지 않는다", () => {
  const fixedList = [
    fixed("임대료", "임대료", 4_000_000),
    fixed("관리비·공과금", "관리비", 3_700_000),
  ];
  // 2026년 1~11월에는 장부 지출이 없고, 12월에만 은행 출금(관리비/공과금)이 있다.
  const txs = [tx({ date: "2026-12-22", category: "공과금/통신/렌탈", amount: 500_000 })];
  const s = summarize({ txs, fixed: fixedList, from: "2026-01-01", to: "2026-12-31", storeIds: ["daewoon"] });
  assert.equal(s.fixed, 7_700_000 * 11); // 1~11월만 일할(월액 그대로) — 12월은 실제 지출로 대체
  assert.equal(s.fixedSkipped, 7_700_000);
  assert.equal(s.otherExpense, 500_000); // 실제 지출은 그대로 비용
  // 기간이 12월 일부 하루여도 그 달에 실제 고정비성 지출이 있으면 그 날 몫의 고정비를 더하지 않는다.
  const day = summarize({ txs, fixed: fixedList, from: "2026-12-22", to: "2026-12-22", storeIds: ["daewoon"] });
  assert.equal(day.fixed, 0);
  assert.equal(day.fixedSkipped, Math.round(7_700_000 / 31));
  // 실제 지출이 없는 매장은 예전처럼 고정비를 일할 계산한다.
  const other = summarize({ txs: [tx({ storeId: "black", amount: 10_000 })], fixed: [fixed("임대료", "임대료", 3_100_000, "black")], from: "2026-12-07", to: "2026-12-07", storeIds: ["black"] });
  assert.equal(other.fixed, 100_000);
  assert.equal(other.fixedSkipped, 0);
});

test("비영업 출금(분리 4분류)은 기본으로 영업손익에서 빼고, includeNonOperating 이면 더한다", () => {
  const txs = [
    tx({ type: "매출", channel: "홀", category: "매장 매출", amount: 1_000_000 }),
    tx({ type: "매입", category: "식자재/주류", amount: 100_000 }),
    tx({ category: "대출원리금/이자", amount: 30_000 }),
    tx({ category: "계좌간/내부이체", amount: 20_000 }),
    tx({ category: "개인/기타출금", amount: 50_000 }),
    tx({ category: "법인카드 결제", amount: 10_000 }),
  ];
  const base = { txs, fixed: [], from: "2026-12-01", to: "2026-12-31", storeIds: ["daewoon" as const] };
  const s = summarize(base);
  assert.equal(s.nonOpCount, 4);
  assert.equal(s.nonOpAmount, 110_000);
  assert.equal(s.otherExpense, 0);
  assert.equal(s.profit, 900_000);
  const inc = summarize({ ...base, includeNonOperating: true });
  assert.equal(inc.nonOpCount, 4);
  assert.equal(inc.otherExpense, 110_000);
  assert.equal(inc.profit, 790_000);
  // 비영업 분류가 아닌 지출은 그대로 비용이다.
  const normal = summarize({ ...base, txs: [tx({ type: "매출", amount: 1_000_000 }), tx({ category: "소모품/수선", amount: 10_000 })] });
  assert.equal(normal.nonOpCount, 0);
  assert.equal(normal.otherExpense, 10_000);
});

test("인건비 이중 합산 방지: 장부에 실제 인건비 지출이 있는 달은 급여 추정치를 더하지 않는다", () => {
  const staff: Staff[] = [{ id: "s1", kind: "staff", storeId: "daewoon", name: "직원", role: "홀", wageType: "월급", wage: 4_000_000, active: true }];
  const noLedger = estimateLaborWithLedger([], "daewoon", staff, [], [], "2026-01-01", "2026-12-31", daysInMonth);
  assert.equal(noLedger.amount, 4_000_000 * 12);
  const decLedger = [tx({ date: "2026-12-10", category: "인건비/급여", amount: 4_000_000 })];
  const withLedger = estimateLaborWithLedger(decLedger, "daewoon", staff, [], [], "2026-01-01", "2026-12-31", daysInMonth);
  assert.equal(withLedger.amount, 4_000_000 * 11); // 12월은 장부의 실제 인건비로 대체
  // 다른 달의 장부 인건비는 그 달만 건너뛴다.
  const onlyDec = estimateLaborWithLedger(decLedger, "daewoon", staff, [], [], "2026-12-01", "2026-12-31", daysInMonth);
  assert.equal(onlyDec.amount, 0);
  const onlyNov = estimateLaborWithLedger(decLedger, "daewoon", staff, [], [], "2026-11-01", "2026-11-30", daysInMonth);
  assert.equal(onlyNov.amount, 4_000_000);
});

// 대표님 화면 재현 (2026-12-25): 은행 출금 1,025건 685,273,905원 + 고정비, POS 연간 실매출 618,259,090원.
// 31건(54,781,168원)을 되돌려 994건 630,492,737원이 된 상태와 같은 숫자가 나와야 한다.
const AMOUNTS = {
  food: 208_496_654, labor: 233_379_048, rent: 55_406_500, utility: 12_332_845, tax: 17_925_000,
  marketing: 59_967_874, supply: 25_985_050, etc: 16_999_766,
  loan: 10_200_000, internal: 28_173_168, personal: 16_408_000,
};
const POS_NET_2026 = 618_259_090;
const WEEK_SALES = 1_565_200;

function incidentTxs(includeSeparated: boolean): Tx[] {
  const out: Tx[] = [];
  // 매출: 2026-12-23 영수증 1건만 (주간 합계 1,565,200원)
  out.push(tx({ date: "2026-12-23", type: "매출", channel: "홀", pay: "카드", category: "매장 매출", amount: WEEK_SALES }));
  // 월마다 공과금/통신/렌탈(=고정비성) 지출이 있다 → 그 달의 고정비 추정치를 더하지 않는다.
  const utilEach = Math.floor(AMOUNTS.utility / 12);
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, "0");
    out.push(tx({ date: `2026-${mm}-10`, type: "지출", category: "공과금/통신/렌탈", amount: utilEach + (m === 1 ? AMOUNTS.utility - utilEach * 12 : 0) }));
  }
  out.push(tx({ date: "2026-06-15", type: "매입", category: "식자재/주류", amount: AMOUNTS.food }));
  out.push(tx({ date: "2026-06-15", type: "지출", category: "인건비/급여", amount: AMOUNTS.labor }));
  out.push(tx({ date: "2026-06-15", type: "지출", category: "임대료/관리비", amount: AMOUNTS.rent }));
  out.push(tx({ date: "2026-06-15", type: "지출", category: "세금/4대보험", amount: AMOUNTS.tax }));
  out.push(tx({ date: "2026-06-15", type: "지출", category: "마케팅/플랫폼", amount: AMOUNTS.marketing }));
  out.push(tx({ date: "2026-06-15", type: "지출", category: "소모품/수선", amount: AMOUNTS.supply }));
  out.push(tx({ date: "2026-06-15", type: "지출", category: "기타 영업지출", amount: AMOUNTS.etc }));
  if (includeSeparated) {
    out.push(tx({ date: "2026-09-04", type: "지출", category: "대출원리금/이자", amount: AMOUNTS.loan }));
    out.push(tx({ date: "2026-09-04", type: "지출", category: "계좌간/내부이체", amount: AMOUNTS.internal }));
    out.push(tx({ date: "2026-10-01", type: "지출", category: "개인/기타출금", amount: AMOUNTS.personal }));
  }
  return out;
}

const POS_2026: PosMonth[] = (() => {
  const each = Math.round((POS_NET_2026 - 48_751_880) / 11);
  return Array.from({ length: 12 }, (_, i) => ({
    id: `posmonth-daewoon-2026-${String(i + 1).padStart(2, "0")}`, kind: "posmonth" as const, storeId: "daewoon" as const,
    month: `2026-${String(i + 1).padStart(2, "0")}`, source: "firstpos" as const, businessDays: 22, gross: 0, discount: 0,
    // 11월은 반올림 오차를 흡수해 연간 합계가 정확히 POS_NET_2026 이 되게 한다.
    net: i === 11 ? 48_751_880 : i === 10 ? POS_NET_2026 - 48_751_880 - each * 10 : each, count: 0, avgTicket: 0, supply: 0, vat: 0,
    payment: { total: 0, cash: 0, cashReceipt: 0, card: 0, other: 0 }, channel: { hall: 0, takeout: 0, delivery: 0 },
  }));
})();

test("대표님 화면 재현: 연간 총 비용 630,492,737원 · 영업이익 −12,233,647원 (−2.0%) — 고정비 이중 합산 없음", () => {
  const fixedList = [fixed("임대료", "임대료", 4_000_000), fixed("관리비·공과금", "관리비", 3_700_000)]; // 월 7,700,000 (연 92,400,000)
  const args = { fixed: fixedList, from: "2026-01-01", to: "2026-12-31", storeIds: ["daewoon" as const] };
  // 1,025건 상태(분리 31건 포함): 기본(비영업 제외)으로도 630,492,737원이 나와야 한다.
  const raw1025 = summarize({ ...args, txs: incidentTxs(true) });
  const pos = posPeriodTotals(POS_2026, ["daewoon"], "년", "2026-12-25");
  assert.ok(pos); assert.equal(pos!.net, POS_NET_2026);
  const sum1025 = withPosSales(raw1025, pos!.net);
  const cost1025 = sum1025.sales - sum1025.profit;
  assert.equal(raw1025.fixed, 0); // 실제 관리비·공과금 지출이 모든 달에 있어 고정비 추정치를 더하지 않음
  assert.ok(raw1025.fixedSkipped > 92_000_000);
  assert.equal(raw1025.nonOpCount, 3);
  assert.equal(raw1025.nonOpAmount, AMOUNTS.loan + AMOUNTS.internal + AMOUNTS.personal); // 54,781,168
  assert.equal(cost1025, 630_492_737);
  assert.equal(sum1025.profit, -12_233_647);
  assert.equal(sum1025.profitRate, -2);
  assert.equal(sum1025.costRate, 33.7);
  // 994건 상태(분리 31건 되돌림): 같은 630,492,737원.
  const raw994 = summarize({ ...args, txs: incidentTxs(false) });
  assert.equal(raw994.nonOpCount, 0);
  assert.equal(raw994.sales - raw994.profit, 630_492_737);
  // 분리 항목을 포함해 보면 은행 출금 전액 685,273,905원.
  const rawInc = summarize({ ...args, txs: incidentTxs(true), includeNonOperating: true });
  assert.equal(rawInc.sales - rawInc.profit, 685_273_905);
  assert.equal(pnlRows(sum1025).at(-1)!.amount, sum1025.profit);
});

test("주간 가짜 적자: POS 월 합계만 있고 일별 매출이 크게 비면 posDailyCoverage.gap = true", () => {
  const txs = incidentTxs(false);
  // 주 탭 2026-12-21 ~ 12-27 (오늘 12-25): 장부 매출 1,565,200원 vs 12월 POS 48,751,880원을 5/31 일할한 7,863,206원
  const wk = posDailyCoverage(POS_2026, ["daewoon"], "2026-12-21", "2026-12-27", "2026-12-25", txs);
  assert.ok(wk);
  assert.deepEqual(wk!.months, ["2026-12"]);
  assert.equal(wk!.posNet, 48_751_880);
  assert.equal(wk!.expected, Math.round((48_751_880 * 5) / 31));
  assert.equal(wk!.actual, WEEK_SALES);
  assert.equal(wk!.gap, true);
  assert.ok(wk!.ratio < POS_DAILY_COVERAGE_GAP * 100);
  // 하루(12-23)는 영수증 1,565,200원이 월 평균(1,572,641원)과 비슷해 gap 이 아니다(정상 영업일을 오해하지 않음).
  const day = posDailyCoverage(POS_2026, ["daewoon"], "2026-12-23", "2026-12-23", "2026-12-25", txs);
  assert.equal(day!.gap, false);
  // 매출이 안 적힌 날(12-24)은 gap = true → 이익률을 산출 보류한다.
  const missing = posDailyCoverage(POS_2026, ["daewoon"], "2026-12-24", "2026-12-24", "2026-12-25", txs);
  assert.equal(missing!.actual, 0);
  assert.equal(missing!.gap, true);
  // POS 월별 기록이 없는 달(2026-11 대신 2026-10? → 10월은 있으니 2025-12)은 null.
  assert.equal(posDailyCoverage(POS_2026, ["daewoon"], "2025-12-01", "2025-12-07", "2026-12-25", txs), null);
  // 매출이 POS 기대치대로 입력된 주는 gap = false.
  const healthy = [...txs.filter((t) => t.type !== "매출"), tx({ date: "2026-12-23", type: "매출", channel: "홀", category: "매장 매출", amount: 7_800_000 })];
  assert.equal(posDailyCoverage(POS_2026, ["daewoon"], "2026-12-21", "2026-12-27", "2026-12-25", healthy)!.gap, false);
});
