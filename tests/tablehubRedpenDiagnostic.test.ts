// 「새는 돈 3초 빨간펜 진단서」 — 기준선 대비 초과(빨간펜) 판정, 월 누수 추정, 상위 3개 누수 포인트 + 1줄 처방 (2026-12-26).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildRedpenFromLedger, diagnoseRedpen, formatWon, monthLabelKo, monthRange, prevMonthOf, redpenText, REDPEN_RULES,
} from "../src/tablehub/lib/redpen";
import type { FixedCost, Tx } from "../src/tablehub/lib/types";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

let seq = 0;
const tx = (p: Partial<Tx>): Tx => ({ id: `rp-${++seq}`, kind: "tx", storeId: "daewoon", date: "2026-11-15", type: "지출", category: "기타 영업지출", amount: 0, ...p });

test("기준선: 인건비 30% · 식자재 35% · 마케팅·플랫폼 7% · 임대·관리비 10% (외식업 참고 범위)", () => {
  const by = Object.fromEntries(REDPEN_RULES.map((r) => [r.key, r.benchmarkPct]));
  assert.deepEqual(by, { labor: 30, food: 35, marketing: 7, rent: 10 });
});

test("빨간펜 판정: 기준을 넘은 비용 항목에 빨간펜, 초과분 = 금액 − 매출×기준%, 상위 3개는 누수 큰 순", () => {
  const d = diagnoseRedpen({
    storeName: "대운목장", month: "2026-11",
    amounts: { sales: 10_000_000, labor: 3_800_000, food: 3_400_000, marketing: 800_000, rent: 1_200_000, profit: 800_000 },
  });
  assert.equal(d.hasData, true);
  assert.equal(d.periodLabel, "2026년 11월");
  const it = Object.fromEntries(d.items.map((i) => [i.key, i]));

  // 인건비 38% → 기준 30% 초과: 3,800,000 − 3,000,000 = 800,000
  assert.equal(it.labor.level, "red");
  assert.equal(it.labor.ratioPct, 38);
  assert.equal(it.labor.benchmarkPct, 30);
  assert.equal(it.labor.gapPct, 8);
  assert.equal(it.labor.leak, 800_000);
  assert.ok(it.labor.sentence.includes("38%") && it.labor.sentence.includes("8%p"));

  // 식자재 34% → 기준 35% 이내: 빨간펜 없음, 누수 0
  assert.equal(it.food.level, "ok");
  assert.equal(it.food.ratioPct, 34);
  assert.equal(it.food.leak, 0);
  assert.ok(it.food.sentence.includes("기준 35% 이내"));

  // 마케팅·플랫폼 8% → 기준 7% 초과: 800,000 − 700,000 = 100,000
  assert.equal(it.marketing.level, "red");
  assert.equal(it.marketing.leak, 100_000);

  // 임대·관리비 12% → 기준 10% 초과: 1,200,000 − 1,000,000 = 200,000
  assert.equal(it.rent.level, "red");
  assert.equal(it.rent.leak, 200_000);

  // 영업이익률 8% → 기준 0% 이상 (빨간펜 없음)
  assert.equal(it.profit.level, "ok");
  assert.equal(it.profit.ratioPct, 8);
  assert.equal(it.profit.leak, 0);

  assert.equal(d.totalLeak, 800_000 + 100_000 + 200_000);
  assert.deepEqual(d.top3.map((i) => i.key), ["labor", "rent", "marketing"]);
  assert.equal(d.top3[0].leak, 800_000);
  assert.deepEqual(d.rest.map((i) => i.key), ["food", "profit"]);
  // top3 각각에 1줄 실행 처방이 붙는다
  assert.ok(d.top3.every((i) => i.action.length > 5));
  assert.ok(d.top3.every((i) => !i.action.includes("아꼈다") && !i.action.includes("절약")));
});

test("경계: 정확히 기준선(30%↑)이면 빨간펜이지만 초과 금액 0원이라 top3 에는 넣지 않는다", () => {
  const d = diagnoseRedpen({
    storeName: "더블랙", month: "2026-11",
    amounts: { sales: 1_000_000, labor: 300_000, food: 340_000, marketing: 0, rent: 0, profit: 360_000 },
  });
  const it = Object.fromEntries(d.items.map((i) => [i.key, i]));
  assert.equal(it.labor.level, "red");
  assert.equal(it.labor.leak, 0);
  assert.equal(it.food.level, "ok"); // 34% → 기준 35% 이내
  assert.equal(d.totalLeak, 0);
  assert.deepEqual(d.top3.map((i) => i.key), []);
  assert.ok(d.rest.some((i) => i.key === "labor"));

  const under = diagnoseRedpen({
    storeName: "더블랙", month: "2026-11",
    amounts: { sales: 1_000_000, labor: 299_000, food: 300_000, marketing: 69_000, rent: 99_000, profit: 233_000 },
  });
  for (const i of under.items.filter((x) => x.key !== "profit")) assert.equal(i.level, "ok", i.key);
});

test("영업이익률이 0% 미만(적자)이면 빨간펜 — 누수 합에는 넣지 않고 나머지 진단에 적자로 표시한다", () => {
  const d = diagnoseRedpen({
    storeName: "대운목장", month: "2026-11",
    amounts: { sales: 50_000_000, labor: 15_000_000, food: 16_500_000, marketing: 4_800_000, rent: 4_800_000, profit: -1_000_000 },
  });
  const it = Object.fromEntries(d.items.map((i) => [i.key, i]));
  assert.equal(it.profit.level, "red");
  assert.equal(it.profit.ratioPct, -2);
  assert.ok(it.profit.sentence.includes("적자"));
  assert.equal(it.profit.leak, 0);
  // 마케팅 9.6%(기준 7% 초과 → 1,300,000) · 인건비는 정확히 30%(빨간펜, 초과 0원) · 나머지는 기준 이내
  assert.equal(it.marketing.level, "red");
  assert.equal(it.marketing.leak, 4_800_000 - 3_500_000);
  assert.equal(it.labor.level, "red");
  assert.equal(it.labor.leak, 0);
  assert.deepEqual(d.top3.map((i) => i.key), ["marketing"]);
  assert.equal(d.totalLeak, 1_300_000);
  assert.ok(d.rest.some((i) => i.key === "profit" && i.level === "red"));
});

test("계산 불가: 매출 기록이 없거나 지출 기록이 없으면 추정하지 않고 「계산 불가」로 둔다", () => {
  const noSales = diagnoseRedpen({
    storeName: "새벽국밥", month: "2026-11",
    amounts: { sales: 0, labor: 1_000_000, food: 500_000, marketing: 0, rent: 1_000_000, profit: -2_500_000 },
  });
  assert.equal(noSales.hasData, false);
  assert.equal(noSales.totalLeak, 0);
  assert.deepEqual(noSales.top3, []);
  assert.ok(noSales.items.every((i) => i.level === "na"));
  assert.ok(noSales.naReason?.includes("매출"));

  const noExpense = diagnoseRedpen({
    storeName: "새벽국밥", month: "2026-11",
    amounts: { sales: 5_000_000, labor: 0, food: 0, marketing: 0, rent: 0, profit: 5_000_000, expenseTotal: 0 },
  });
  assert.equal(noExpense.hasData, false);
  assert.ok(noExpense.naReason?.includes("지출"));
  assert.equal(redpenText(noExpense).split("\n").length, 2);
});

test("장부에서 만들기: 분류(인건비·식자재·마케팅/플랫폼·임대료/관리비)를 그대로 쓰고, 고정비 월액과 이중 합산하지 않는다", () => {
  const txs: Tx[] = [
    tx({ type: "매출", channel: "홀", pay: "카드", category: "매장 매출", amount: 10_000_000 }),
    tx({ type: "지출", category: "인건비/급여", vendor: "급여이체", amount: 3_800_000 }),
    tx({ type: "지출", category: "식자재/주류", vendor: "한우물류", amount: 3_400_000 }),
    tx({ type: "지출", category: "마케팅/플랫폼", vendor: "캐치테이블", amount: 800_000 }),
    tx({ type: "지출", category: "임대료/관리비", vendor: "한성빌딩", amount: 1_200_000 }),
    tx({ type: "지출", category: "대출원리금/이자", vendor: "은행", amount: 2_000_000 }), // 비영업 → 진단서 비용에서 뺀다
    tx({ date: "2026-10-20", type: "지출", category: "식자재/주류", amount: 9_999_999 }), // 다른 달 → 무시
  ];
  const fixed: FixedCost[] = [
    { id: "fx1", kind: "fixed", storeId: "daewoon", name: "임대료", category: "임대료", monthly: 1_200_000 },
    { id: "fx2", kind: "fixed", storeId: "daewoon", name: "인터넷", category: "통신", monthly: 50_000 },
  ];
  const d = buildRedpenFromLedger({ storeId: "daewoon", storeName: "대운목장&구도로통닭", month: "2026-11", txs, fixed });
  const it = Object.fromEntries(d.items.map((i) => [i.key, i]));
  assert.equal(d.sales, 10_000_000);
  assert.equal(it.labor.amount, 3_800_000);
  assert.equal(it.labor.ratioPct, 38);
  assert.equal(it.labor.leak, 800_000);
  assert.equal(it.food.amount, 3_400_000);
  assert.equal(it.marketing.amount, 800_000);
  assert.equal(it.marketing.leak, 100_000);
  assert.equal(it.rent.amount, 1_200_000); // 장부 임대료만 — 고정비 월액은 더하지 않음
  assert.equal(it.rent.leak, 200_000);
  // 영업이익 = 10M − 3.8M − 3.4M − 0.8M − 1.2M = 0.8M (비영업 2M 제외, 통신 고정비 5만은 임대료가 장부에 있어 통째로 건너뜀)
  assert.equal(d.profit, 800_000);
  assert.equal(it.profit.level, "ok");
  assert.equal(d.totalLeak, 1_100_000);
  assert.deepEqual(d.top3.map((i) => i.key), ["labor", "rent", "marketing"]);

  // POS 월별 실매출이 있으면 매출은 POS 실매출로 바꾸고(이중 합산 금지) 지출은 그대로 뺀다
  const withPos = buildRedpenFromLedger({ storeId: "daewoon", storeName: "대운목장&구도로통닭", month: "2026-11", txs, fixed, posNet: 20_000_000 });
  assert.equal(withPos.sales, 20_000_000);
  assert.equal(withPos.profit, 20_000_000 - (10_000_000 - 800_000));
  const pit = Object.fromEntries(withPos.items.map((i) => [i.key, i]));
  assert.equal(pit.labor.level, "ok"); // 19.0%
  assert.equal(withPos.totalLeak, 0);

  // 장부에 인건비 지출이 없으면 인건비 추정치를 넣어 계산한다
  const noLaborTx = txs.filter((t) => t.category !== "인건비/급여");
  const est = buildRedpenFromLedger({ storeId: "daewoon", storeName: "대운목장", month: "2026-11", txs: noLaborTx, fixed, laborEstimate: { amount: 3_200_000, estimated: true } });
  const eit = Object.fromEntries(est.items.map((i) => [i.key, i]));
  assert.equal(eit.labor.amount, 3_200_000);
  assert.equal(eit.labor.level, "red"); // 32%
  assert.equal(eit.labor.leak, 200_000);
});

test("문구·날짜 도우미: 월 표기, 전 달, 월 범위, 카톡 요약 문구", () => {
  assert.equal(monthLabelKo("2026-11"), "2026년 11월");
  assert.equal(monthLabelKo("2027-01"), "2027년 1월");
  assert.equal(prevMonthOf("2026-12-26"), "2026-11");
  assert.equal(prevMonthOf("2027-01-03"), "2026-12");
  assert.deepEqual(monthRange("2026-11"), { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(monthRange("2026-02"), { from: "2026-02-01", to: "2026-02-28" });
  assert.equal(formatWon(1234567), "1,234,567원");

  const d = diagnoseRedpen({
    storeName: "대운목장", month: "2026-11",
    amounts: { sales: 10_000_000, labor: 3_800_000, food: 3_400_000, marketing: 800_000, rent: 1_200_000, profit: 800_000 },
  });
  const text = redpenText(d);
  assert.ok(text.includes("[지난달 빨간펜 진단서] 대운목장 · 2026년 11월"));
  assert.ok(text.includes("확인된 샐 수 있는 돈: 월 1,100,000원"));
  assert.ok(text.includes("1. 인건비 38% · 기준 30%보다 8%p 높음 — 월 800,000원 초과"));
  assert.ok(text.includes("처방:"));
  assert.ok(text.includes("식자재 34% · 기준 35% 이내"));
});

test("화면 소스: 빨간펜 밑줄·동그라미, 이미지 저장·공유 버튼, 내부 용어(와우포인트) 없음 · /tablehub 와 /tablehub/analysis 에서 바로 열린다", () => {
  const card = src("../src/tablehub/components/RedpenDiagnostic.tsx");
  for (const k of ["3초 빨간펜 진단서", "확인된 샐 수 있는 돈", "이미지 저장", "카톡 공유", "문구 복사", "th-rp-pen", "th-rp-circle", "RedpenDiagnosticTrigger"]) assert.ok(card.includes(k), k);
  for (const bad of ["와우포인트", "아꼈다", "절약된다"]) assert.ok(!card.includes(bad), bad);
  const css = src("../src/app/tablehub/tablehub.css");
  for (const k of [".th-rp-paper", ".th-rp-pen", ".th-rp-circle", ".th-rp-amt", "#C8322B"]) assert.ok(css.includes(k), k);
  const home = src("../src/app/tablehub/page.tsx");
  assert.ok(home.includes("import { RedpenDiagnosticTrigger }"));
  assert.ok(home.includes("<RedpenDiagnosticTrigger />"));
  const analysis = src("../src/app/tablehub/analysis/page.tsx");
  assert.ok(analysis.includes("새는 돈 3초 빨간펜 진단서"));
  assert.ok(analysis.includes('<RedpenDiagnosticTrigger label="빨간펜 진단서 열기"'));
  // 카드 문구에는 와우포인트가 없다
  assert.ok(!analysis.includes("와우포인트"));
});
