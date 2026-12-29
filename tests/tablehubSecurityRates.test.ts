// 테이블허브 상용화 보안·요율(2026-12-26):
// 1) 직원(staff)은 장부(tx) 삭제 불가 — canDeleteRecord 로 서버·화면이 같은 규칙을 쓴다.
// 2) 수정·삭제 감사 로그의 이전 내용 요약(summarizeRecord)·변경 판별(isChanged).
// 3) 인적용역 원천징수율 2026년 3.3% → 2027-01-01부터 2.2%(소득세 2% + 지방소득세 0.2%).
import { test } from "node:test";
import assert from "node:assert/strict";
import { calcTaxAndInsurance, taxTypeLabel, withholdingLabel, withholdingRateFor } from "../src/tablehub/lib/payroll";
import { canDeleteRecord, isChanged, stableStringify, summarizeRecord, toAuditRow, TX_DELETE_DENIED } from "../src/tablehub/lib/audit";
import type { Tx } from "../src/tablehub/lib/types";

test("장부(tx) 삭제는 대표(owner·master)만 — 매니저·직원·게스트는 삭제 불가(2026-12-29 장부 대표 권한 전용)", () => {
  assert.equal(canDeleteRecord("staff", "tx"), false);
  assert.equal(canDeleteRecord("manager", "tx"), false);
  assert.equal(canDeleteRecord("owner", "tx"), true);
  assert.equal(canDeleteRecord("master", "tx"), true);
  assert.equal(canDeleteRecord("guest", "tx"), false);
  // 장부 밖 기록(예약·체크리스트 등)은 기존 권한 판단(needKind)만 본다.
  assert.equal(canDeleteRecord("staff", "reservation"), true);
  assert.equal(canDeleteRecord("staff", "checkItem"), true);
  assert.ok(TX_DELETE_DENIED.includes("대표"));
});

test("감사 로그: 이전 기록 요약과 변경 판별", () => {
  const prev: Tx = { id: "close-daewoon-2026-12-26-홀-카드", kind: "tx", storeId: "daewoon", date: "2026-12-26", type: "매출", channel: "홀", pay: "카드", category: "매장 매출", amount: 1250000, memo: "일 마감 입력" };
  const s = summarizeRecord(prev);
  assert.ok(s.includes("2026-12-26"));
  assert.ok(s.includes("매출"));
  assert.ok(s.includes("홀"));
  assert.ok(s.includes("1,250,000원"));
  assert.ok(s.includes("일 마감 입력"));

  const next: Tx = { ...prev, amount: 1350000 };
  assert.equal(isChanged(prev, next), true);
  assert.equal(isChanged(prev, { ...prev }), false);
  // 키 순서가 달라도 같은 내용이면 변경 아님
  assert.equal(stableStringify({ a: 1, b: { c: 2, d: 3 } }), stableStringify({ b: { d: 3, c: 2 }, a: 1 }));

  const row = toAuditRow("audit-1", { who: "김매니저", whoId: "member-1", whoRole: "manager", when: "2026-12-26T12:00:00.000Z", storeId: "daewoon", targetId: prev.id, targetKind: "tx", action: "delete", prevSummary: s });
  assert.equal(row.kind, "audit");
  assert.equal(row.store_id, "daewoon");
  assert.equal(row.data.action, "delete");
  assert.equal(row.data.prevSummary, s);
});

test("인적용역 원천징수율: 2026년 3.3%, 2027-01-01부터 2.2%", () => {
  assert.equal(withholdingRateFor("2026-01").label, "3.3%");
  assert.equal(withholdingRateFor("2026-12").label, "3.3%");
  assert.equal(withholdingRateFor("2027-01").label, "2.2%");
  assert.equal(withholdingRateFor("2027-01-01").label, "2.2%");
  assert.equal(withholdingRateFor("2028-05").label, "2.2%");
  // 월을 모르면 기존 요율(3.3%)로 보수적으로
  assert.equal(withholdingRateFor("").label, "3.3%");
  assert.equal(withholdingLabel("2027-01"), "2.2%");
  assert.equal(taxTypeLabel("withholding_33", "2026-12"), "3.3% 사업소득");
  assert.equal(taxTypeLabel("withholding_33", "2027-01"), "2.2% 사업소득");
  assert.equal(taxTypeLabel("four_ins", "2027-01"), "4대보험");
});

test("원천징수 계산: 2026-12 3.7M → 3.3%, 2027-01 같은 금액 → 2.2%(소득세 2% + 지방세 0.2%)", () => {
  const a = calcTaxAndInsurance("withholding_33", 3700000, "2026-12");
  assert.equal(a.withholdingIncomeTax, 111000);
  assert.equal(a.withholdingLocalTax, 11100);
  assert.equal(a.employee, 122100);
  assert.equal(a.net, 3577900);
  assert.equal(a.employer, 0);

  const b = calcTaxAndInsurance("withholding_33", 3700000, "2027-01");
  assert.equal(b.withholdingIncomeTax, 74000);
  assert.equal(b.withholdingLocalTax, 7400);
  assert.equal(b.employee, 81400); // 2.2%
  assert.equal(b.net, 3618600);
  assert.equal(b.totalCost, 3700000);

  // 1,234,567원: 소득세 24,691.34 → 24,690 / 지방소득세 2,469 → 2,460
  const c = calcTaxAndInsurance("withholding_33", 1234567, "2027-03");
  assert.equal(c.withholdingIncomeTax, 24690);
  assert.equal(c.withholdingLocalTax, 2460);
  assert.equal(c.employee, 27150);

  // 4대보험은 월별 요율 그대로(원천징수 변경과 무관)
  const d = calcTaxAndInsurance("four_ins", 3700000, "2027-01");
  assert.equal(d.employee, 359530);
});
