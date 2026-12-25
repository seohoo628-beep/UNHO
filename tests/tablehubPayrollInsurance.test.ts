import { test } from "node:test";
import assert from "node:assert/strict";
import { calcTaxAndInsurance, pensionBase, resolveTaxType, calcPay } from "../src/tablehub/lib/payroll";
import type { Attendance, Staff } from "../src/tablehub/lib/types";

// 2026년 4대사회보험 정보연계센터 모의계산(150인 미만, 월 급여 기준) 값과 대조한다.
const staff = (p: Partial<Staff>): Staff => ({ id: "st-1", kind: "staff", storeId: "black", name: "김영일", role: "홀", wageType: "월급", wage: 3700000, active: true, ...p });

test("2026 4대보험 — 김영일 월급 3,700,000원", () => {
  const r = calcTaxAndInsurance("four_ins", 3700000, "2026-12");
  assert.equal(r.pension, 175750);
  assert.equal(r.health, 133010);
  assert.equal(r.longTermCare, 17470);
  assert.equal(r.employment, 33300);
  assert.equal(r.employee, 359530);
  assert.equal(r.employerPension, 175750);
  assert.equal(r.employerHealth, 133010);
  assert.equal(r.employerLongTermCare, 17470);
  assert.equal(r.employerEmployment, 42550); // 0.9% + 고용안정·직능 0.25%
  assert.equal(r.industrialAccident, 31820); // 0.8% + 출퇴근재해 0.06%
  assert.equal(r.employer, 400600);
  assert.equal(r.net, 3340470); // 세전 − 4대보험(소득세 별도)
  assert.equal(r.totalCost, 4100600); // 세전 + 사업주 부담
});

test("2026 4대보험 — 김정희 월급 4,000,000원", () => {
  const r = calcTaxAndInsurance("four_ins", 4000000, "2026-12");
  assert.equal(r.pension, 190000);
  assert.equal(r.health, 143800);
  assert.equal(r.longTermCare, 18890);
  assert.equal(r.employment, 36000);
  assert.equal(r.employee, 388690);
  assert.equal(r.employerEmployment, 46000);
  assert.equal(r.industrialAccident, 34400);
  assert.equal(r.employer, 433090);
  assert.equal(r.net, 3611310);
  assert.equal(r.totalCost, 4433090);
});

test("3.3% 사업소득 — 소득세 3% + 지방소득세 0.3%, 각 10원 미만 절사, 사업주 부담 0원", () => {
  const a = calcTaxAndInsurance("withholding_33", 3700000, "2026-12");
  assert.equal(a.withholdingIncomeTax, 111000);
  assert.equal(a.withholdingLocalTax, 11100);
  assert.equal(a.employee, 122100);
  assert.equal(a.employer, 0);
  assert.equal(a.net, 3577900);
  assert.equal(a.totalCost, 3700000);

  const b = calcTaxAndInsurance("withholding_33", 4000000, "2026-12");
  assert.equal(b.withholdingIncomeTax, 120000);
  assert.equal(b.withholdingLocalTax, 12000);
  assert.equal(b.employee, 132000);
  assert.equal(b.net, 3868000);

  // 1,234,567원: 소득세 37,037.01 → 37,030 / 지방소득세 3,703 → 3,700
  const c = calcTaxAndInsurance("withholding_33", 1234567, "2026-12");
  assert.equal(c.withholdingIncomeTax, 37030);
  assert.equal(c.withholdingLocalTax, 3700);
  assert.equal(c.employee, 40730);
  assert.equal(c.net, 1193837);
});

test("미적용 — 공제 0원, 실수령 = 세전, 사업주 부담 0원", () => {
  const r = calcTaxAndInsurance("none", 4000000, "2026-12");
  assert.equal(r.employee, 0);
  assert.equal(r.employer, 0);
  assert.equal(r.net, 4000000);
  assert.equal(r.totalCost, 4000000);
  assert.equal(calcTaxAndInsurance("four_ins", 0, "2026-12").employee, 0);
});

test("기존 직원(taxType 없음)은 4대보험 기본값", () => {
  assert.equal(resolveTaxType(staff({})), "four_ins");
  assert.equal(resolveTaxType(staff({ taxType: undefined })), "four_ins");
  assert.equal(resolveTaxType(staff({ taxType: "withholding_33" })), "withholding_33");
  assert.equal(resolveTaxType(staff({ taxType: "none" })), "none");
});

test("국민연금 기준소득월액 상·하한 — 2026년 상반기 40만~637만, 하반기 41만~659만", () => {
  assert.equal(pensionBase(8000000, "2026-05"), 6370000);
  assert.equal(pensionBase(8000000, "2026-07"), 6590000);
  assert.equal(pensionBase(300000, "2026-05"), 400000);
  assert.equal(pensionBase(300000, "2026-07"), 410000);
  assert.equal(pensionBase(3700450, "2026-12"), 3700000); // 1,000원 미만 절사
  const high = calcTaxAndInsurance("four_ins", 10000000, "2026-12");
  assert.equal(high.pension, 313020); // 6,590,000 × 4.75% = 313,025 → 10원 미만 절사
  assert.equal(high.health, 359500);
});

test("건강보험료 하한·상한과 시급 급여에도 같은 기준 적용", () => {
  const low = calcTaxAndInsurance("four_ins", 100000, "2026-12");
  assert.equal(low.health, 10080); // 월 보험료 하한 노사 합산 20,160원의 절반
  const high = calcTaxAndInsurance("four_ins", 200000000, "2026-12");
  assert.equal(high.health, 4591740); // 근로자 몫 상한
  assert.equal(high.employerHealth, 4591740);

  // 시급 직원도 세전 합계(기본+주휴+연장·야간)에 같은 계산을 한다.
  const hourly: Staff = { id: "st-2", kind: "staff", storeId: "black", name: "시급 직원", role: "홀", wageType: "시급", wage: 10320, active: true };
  const day: Attendance = { id: "at-1", kind: "attendance", storeId: "black", staffId: "st-2", staffName: "시급 직원", date: "2026-12-07", inAt: "2026-12-07T10:00:00+09:00", outAt: "2026-12-07T19:00:00+09:00", verify: "검증됨" };
  const p = calcPay(hourly, [day], "2026-12", { minWage: 10320, fivePlus: false });
  assert.equal(p.total, 82560); // 8시간 × 10,320원
  const t = calcTaxAndInsurance(resolveTaxType(hourly), p.total, "2026-12");
  assert.equal(resolveTaxType(hourly), "four_ins");
  assert.equal(t.gross, 82560);
  assert.equal(t.pension, 19470); // 기준소득월액 하한 410,000원 × 4.75% = 19,475 → 10원 미만 절사
  assert.equal(t.health, 10080); // 건강보험료 하한
  assert.equal(t.employee, t.pension + t.health + t.longTermCare + t.employment);
});
