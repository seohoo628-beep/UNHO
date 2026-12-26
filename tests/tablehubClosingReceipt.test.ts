// 마감 영수증 카드 — 「오늘 내 주머니에 진짜 남은 돈」 계산(2026-12-26).
// 실제 장부·고정비·명부·근태 값만 쓰고, 없는 항목은 0원 + 상태(기록 없음/일할 추정)로 밝힌다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildClosingReceipt, receiptText, weekdayOf } from "../src/tablehub/lib/closingReceipt";
import { daysInMonth, summarize } from "../src/tablehub/lib/finance";
import { estimateLaborWithLedger } from "../src/tablehub/lib/payroll";
import type { FixedCost, Staff, Tx } from "../src/tablehub/lib/types";

let seq = 0;
const tx = (p: Partial<Tx>): Tx => ({ id: `t-${++seq}`, kind: "tx", storeId: "daewoon", date: "2026-12-26", type: "지출", category: "기타 영업지출", amount: 0, ...p });

test("하루 마감 영수증: 매출 − (식자재+인건비+수수료+고정비 일할+기타) = 진짜 남은 돈, 대시보드 손익과 일치", () => {
  const txs: Tx[] = [
    // 일 매출 마감: 홀 카드 1,800,000 + 홀 현금 200,000 + 배달(배민) 300,000 (수수료 10% 추정 30,000)
    tx({ type: "매출", channel: "홀", pay: "카드", category: "매장 매출", amount: 1800000, id: "close-daewoon-2026-12-26-홀-카드" }),
    tx({ type: "매출", channel: "홀", pay: "현금", category: "매장 매출", amount: 200000, id: "close-daewoon-2026-12-26-홀-현금" }),
    tx({ type: "매출", channel: "배민", pay: "배달앱정산", category: "배달 매출", amount: 300000, fee: 30000, feeEstimated: true }),
    // 그날 지출: 식자재 420,000, 식대 아닌 소모품 30,000
    tx({ type: "매입", category: "식자재", vendor: "한우물류", amount: 420000 }),
    tx({ type: "지출", category: "소모품", vendor: "다이소", amount: 30000 }),
    // 다른 날·다른 매장 기록은 섞이면 안 된다
    tx({ date: "2026-12-25", type: "매입", category: "식자재", amount: 999999 }),
    tx({ storeId: "black", type: "매출", channel: "홀", pay: "카드", category: "매장 매출", amount: 777777 }),
  ];
  // 고정비: 임대 3,000,000 + 관리비 300,000 + 인터넷 50,000 = 월 3,350,000 → 12월 31일 일할 108,064.5…
  const fixed: FixedCost[] = [
    { id: "fx1", kind: "fixed", storeId: "daewoon", name: "임대료", category: "임대료", monthly: 3000000 },
    { id: "fx2", kind: "fixed", storeId: "daewoon", name: "관리비", category: "관리비", monthly: 300000 },
    { id: "fx3", kind: "fixed", storeId: "daewoon", name: "인터넷", category: "통신", monthly: 50000 },
  ];
  // 월급 직원 1명(월 3,100,000) → 12월 31일 일할 100,000. 근태 기록이 없으니 일할 추정.
  const staff: Staff[] = [{ id: "st1", kind: "staff", storeId: "daewoon", name: "김영일", role: "주방", wageType: "월급", wage: 3100000, active: true }];

  const r = buildClosingReceipt({ storeId: "daewoon", date: "2026-12-26", txs, fixed, staff, attendance: [], shifts: [] });

  assert.equal(r.hasSales, true);
  assert.equal(r.sales, 2300000);
  assert.equal(r.count, null); // 일 마감 칸은 영수건수를 모른다 → 미입력
  assert.equal(r.avgTicket, null);
  assert.equal(r.weekday, weekdayOf("2026-12-26"));
  assert.equal(r.weekday, "토");

  const line = Object.fromEntries(r.lines.map((l) => [l.key, l]));
  assert.equal(line.food.amount, 420000);
  assert.equal(line.food.status, "장부");
  assert.equal(line.labor.amount, 100000);
  assert.equal(line.labor.status, "일할 추정");
  assert.equal(line.fee.amount, 30000);
  assert.equal(line.fee.status, "수수료율 추정");
  assert.equal(line.fixed.amount, Math.round(3350000 / 31));
  assert.equal(line.fixed.status, "일할 추정");
  assert.equal(line.etc.amount, 30000);
  assert.equal(line.etc.status, "장부");

  // 차감 합계 = 매출 − 진짜 남은 돈
  assert.equal(r.totalOut, r.lines.reduce((a, l) => a + l.amount, 0));
  assert.equal(r.net, r.sales - r.totalOut);
  assert.equal(r.netRate, Math.round((r.net / r.sales) * 1000) / 10);

  // 대시보드·손익 계산(summarize + estimateLaborWithLedger)과 같은 숫자여야 한다
  const labor = estimateLaborWithLedger(txs, "daewoon", staff, [], [], "2026-12-26", "2026-12-26", daysInMonth);
  const sum = summarize({ txs, fixed, from: "2026-12-26", to: "2026-12-26", storeIds: ["daewoon"], laborByStore: { daewoon: labor } });
  assert.equal(r.net, sum.profit);
  assert.equal(r.netRate, sum.profitRate);
  assert.equal(r.sales, sum.sales);
});

test("기록이 없는 날: 매출 미입력이면 hasSales=false, 지출 항목은 0원 + 기록 없음", () => {
  const r = buildClosingReceipt({ storeId: "saebyeok", date: "2026-12-26", txs: [], fixed: [], staff: [], attendance: [], shifts: [] });
  assert.equal(r.hasSales, false);
  assert.equal(r.sales, 0);
  assert.equal(r.net, 0);
  assert.ok(r.lines.every((l) => l.amount === 0 && l.status === "기록 없음"));
});

test("POS 일별 기록이면 영수건수·객단가·총매출·할인을 보여 준다", () => {
  const txs: Tx[] = [
    tx({ type: "매출", channel: "홀", pay: "카드", category: "매장 매출", amount: 2000000, grossSales: 2200000, discount: 200000, receipts: 14, posSource: "firstpos" }),
    tx({ type: "매출", channel: "홀", pay: "현금", category: "매장 매출", amount: 500000, receipts: 4, posSource: "firstpos" }),
  ];
  const r = buildClosingReceipt({ storeId: "daewoon", date: "2026-12-26", txs, fixed: [], staff: [], attendance: [], shifts: [] });
  assert.equal(r.sales, 2500000);
  assert.equal(r.count, 18);
  assert.equal(r.avgTicket, Math.round(2500000 / 18));
  assert.equal(r.gross, 2200000);
  assert.equal(r.discount, 200000);
  assert.equal(r.posSource, true);
  // 빠져나간 돈이 없으면 진짜 남은 돈 = 매출 전액
  assert.equal(r.net, 2500000);
  assert.equal(r.netRate, 100);
  const text = receiptText("대운목장", r);
  assert.ok(text.includes("18건"));
  assert.ok(text.includes("오늘 내 주머니에 진짜 남은 돈 2,500,000원"));
});

test("장부에 그날 인건비·임대료 실지출이 있으면 그 값을 쓰고 이중 합산하지 않는다", () => {
  const txs: Tx[] = [
    tx({ type: "매출", channel: "홀", pay: "카드", category: "매장 매출", amount: 3000000 }),
    tx({ type: "지출", category: "인건비/급여", vendor: "급여이체", amount: 500000 }),
    tx({ type: "지출", category: "임대료/관리비", vendor: "건물주", amount: 3000000 }),
  ];
  const fixed: FixedCost[] = [{ id: "fx1", kind: "fixed", storeId: "daewoon", name: "임대료", category: "임대료", monthly: 3000000 }];
  const staff: Staff[] = [{ id: "st1", kind: "staff", storeId: "daewoon", name: "김영일", role: "주방", wageType: "월급", wage: 3100000, active: true }];
  // 같은 달 10일에도 급여 지출이 있다 → 이 달 인건비 추정은 건너뛴다(대시보드와 동일).
  txs.push(tx({ date: "2026-12-10", type: "지출", category: "인건비/급여", amount: 3100000 }));

  const r = buildClosingReceipt({ storeId: "daewoon", date: "2026-12-26", txs, fixed, staff, attendance: [], shifts: [] });
  const line = Object.fromEntries(r.lines.map((l) => [l.key, l]));
  assert.equal(line.labor.amount, 500000);
  assert.equal(line.labor.status, "장부");
  assert.equal(line.fixed.amount, 3000000); // 일할 추정 대신 장부 실지출
  assert.equal(line.fixed.status, "장부");
  assert.equal(line.etc.amount, 0);
  assert.equal(r.totalOut, 3500000);
  assert.equal(r.net, -500000);
  assert.equal(r.netRate, -16.7);
});
