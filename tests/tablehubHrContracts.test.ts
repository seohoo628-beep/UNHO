// 근로계약서 자동 작성·급여명세서 발행·세무 전달용 월말 CSV(2026-12-26).
// 1) 연도별 최저임금 상수와 최저시급 검증 경고·주휴수당 계산
// 2) 근로계약서 필수 기재사항·문구
// 3) 2026년 4대보험·인적용역 3.3% / 2027년 인적용역 2.2% 연도별 요율 분기와 급여명세서
// 4) 세무사 전달용 CSV(UTF-8 BOM)·열 구성
// 5) 직원(staff) 권한 가드(클라이언트·서버)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BOM, MIN_WAGE_TABLE, TAX_EXPORT_HEADERS, buildContractDoc, buildPayslip, buildTaxExportRow, buildTaxExportRows,
  contractShareText, employmentTypeOf, hiddenKindsFor, hrDocAccess, hourlyWageOf, minWageCheck, minWageForYear,
  monthlyPaidHours, payDateOf, payslipShareText, scheduleOf, shiftHoursOf, taxExportCsv, taxExportFilename, weeklyHolidayPay,
} from "../src/tablehub/lib/hrDocs";
import { calcPayslipNumbers } from "../src/tablehub/lib/hrDocs";
import { calcTaxAndInsurance, payrollYearInfo, withholdingRateFor } from "../src/tablehub/lib/payroll";
import { canOf } from "../src/tablehub/lib/types";
import type { Attendance, Staff, StoreSettings } from "../src/tablehub/lib/types";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

const settings: Partial<StoreSettings> = {
  storeName: "대운목장&구도로통닭 신사점", ceo: "최운호", bizNo: "000-00-00000", address: "서울 강남구 신사동 예시로 1", fivePlus: false,
};
const baseStaff = (p: Partial<Staff>): Staff => ({
  id: "st-1", kind: "staff", storeId: "daewoon", name: "김영일", role: "주방", phone: "010-0000-0000",
  wageType: "월급", wage: 3700000, taxType: "four_ins", hireDate: "2026-11-01", active: true,
  workDays: ["월", "화", "수", "목", "금"], workStart: "10:00", workEnd: "19:00", breakMin: 60,
  payDay: 10, mealAllowance: 200000, bankAccount: "예시은행 110-000-000000", memo: "예시 메모", ...p,
});

test("최저임금 상수: 2026년 10,320원(고용노동부고시 제2025-47호), 2027년 10,700원, 2025년 10,030원", () => {
  const y26 = minWageForYear(2026);
  assert.equal(y26.hourly, 10320);
  assert.equal(y26.monthly, 2156880); // 월 환산 209시간 기준
  assert.equal(y26.exact, true);
  assert.ok(y26.source.includes("고용노동부고시 제2025-47호"));
  assert.ok(y26.source.includes("2026.1.1~12.31"));

  const y27 = minWageForYear(2027);
  assert.equal(y27.hourly, 10700);
  assert.equal(y27.monthly, 2236300);
  assert.ok(y27.source.includes("고용노동부고시 제2026-60호"));

  assert.equal(minWageForYear(2025).hourly, 10030);
  assert.equal(minWageForYear(2025).monthly, 2096270);

  // 고시 전 연도는 가장 최근 고시값으로 검증하고 exact=false 로 알린다.
  const future = minWageForYear(2030);
  assert.equal(future.exact, false);
  assert.equal(future.hourly, 10700);
  assert.ok(future.note.includes("고시 전"));
  assert.deepEqual(MIN_WAGE_TABLE.map((e) => e.year), [2025, 2026, 2027]);
});

test("최저시급 자동 검증: 시급제는 시급 그대로, 월급제는 주 소정근로시간 기준 환산 시급으로 비교", () => {
  // 시급 10,000원 < 2026년 10,320원 → 경고
  const low = minWageCheck({ wageType: "시급", wage: 10000, year: 2026 });
  assert.equal(low.below, true);
  assert.equal(low.hourlyEquivalent, 10000);
  assert.equal(low.minWage, 10320);
  assert.equal(low.monthlyMin, 2156880);
  assert.ok(low.message.includes("최저임금 미만"));
  assert.ok(low.message.includes("10,320"));

  // 경계값: 시급 10,320원 → 이상
  assert.equal(minWageCheck({ wageType: "시급", wage: 10320, year: 2026 }).below, false);
  // 2027년: 시급 10,500원은 10,700원 미만
  assert.equal(minWageCheck({ wageType: "시급", wage: 10500, year: 2027 }).below, true);
  assert.equal(minWageCheck({ wageType: "시급", wage: 10700, year: 2027 }).below, false);

  // 월급 2,156,880원(40시간) = 209시간 × 10,320원 → 경계값
  const okMonthly = minWageCheck({ wageType: "월급", wage: 2156880, weeklyHours: 40, year: 2026 });
  assert.equal(okMonthly.below, false);
  assert.equal(okMonthly.hourlyEquivalent, 10320);
  assert.equal(okMonthly.monthlyMin, 2156880);
  // 2,150,000원은 미만
  const lowMonthly = minWageCheck({ wageType: "월급", wage: 2150000, weeklyHours: 40, year: 2026 });
  assert.equal(lowMonthly.below, true);
  assert.ok(lowMonthly.message.includes("2,156,880"));
  // 3,200,000원 → 환산 시급 15,311원
  assert.equal(hourlyWageOf({ wageType: "월급", wage: 3200000, weeklyHours: 40 }), 15311);

  // 주 20시간 단시간 월급: 주휴 4시간 포함 월 유급 104.29시간 기준
  assert.equal(monthlyPaidHours(20), 104.29);
  const pt = minWageCheck({ wageType: "월급", wage: 1000000, weeklyHours: 20, year: 2026 });
  assert.equal(pt.below, true);
  assert.ok(pt.monthlyMin > 1000000 && pt.monthlyMin < 1100000);
  const ptOk = minWageCheck({ wageType: "월급", wage: 1080000, weeklyHours: 20, year: 2026 });
  assert.equal(ptOk.below, false);
});

test("주휴수당: 주 15시간 이상 (주 근무시간 ÷ 40) × 8시간 × 시급(최대 8시간분)", () => {
  const full = weeklyHolidayPay(40, 10320);
  assert.equal(full.eligible, true);
  assert.equal(full.hours, 8);
  assert.equal(full.weekly, 82560);
  assert.equal(full.monthly, 358743); // 82,560 × 365/7/12

  const half = weeklyHolidayPay(20, 10320);
  assert.equal(half.eligible, true);
  assert.equal(half.hours, 4);
  assert.equal(half.weekly, 41280);
  assert.equal(half.monthly, 179371);

  const edge = weeklyHolidayPay(15, 10320);
  assert.equal(edge.eligible, true);
  assert.equal(edge.hours, 3);
  assert.equal(edge.weekly, 30960);

  const under = weeklyHolidayPay(14.9, 10320);
  assert.equal(under.eligible, false);
  assert.equal(under.weekly, 0);
  assert.ok(under.note.includes("15시간 미만"));

  // 주 40시간 초과 근무도 주휴는 최대 8시간분
  assert.equal(weeklyHolidayPay(50, 10320).hours, 8);
});

test("근무 조건: 요일·시간·휴게 → 하루·주 소정근로시간, 자정 넘는 근무, 기본값 표시", () => {
  assert.equal(shiftHoursOf("10:00", "19:00", 60), 8);
  assert.equal(shiftHoursOf("17:00", "23:00", 30), 5.5);
  assert.equal(shiftHoursOf("22:00", "02:00", 0), 4); // 자정을 넘겨 끝나는 야간 근무
  assert.equal(shiftHoursOf("22:00", "02:00", 30), 3.5);

  const s = scheduleOf(baseStaff({ workDays: ["토", "월", "수"], workStart: "17:00", workEnd: "23:00", breakMin: 30 }));
  assert.deepEqual(s.workDays, ["월", "수", "토"]); // 월~일 순으로 정렬
  assert.equal(s.dailyHours, 5.5);
  assert.equal(s.weeklyHours, 16.5);
  assert.equal(s.assumed, false);

  // 값이 없는 기존 직원은 기본값(월~금 10:00~19:00, 휴게 60분 = 주 40시간)으로 채우고 assumed=true
  const d = scheduleOf({});
  assert.deepEqual(d.workDays, ["월", "화", "수", "목", "금"]);
  assert.equal(d.weeklyHours, 40);
  assert.equal(d.assumed, true);
});

test("고용형태: 저장값 우선, 없으면 직책·급여 형태로 기본값", () => {
  assert.equal(employmentTypeOf(baseStaff({ employmentType: "단시간" })), "단시간");
  assert.equal(employmentTypeOf(baseStaff({ employmentType: undefined, role: "대표" })), "대표");
  assert.equal(employmentTypeOf(baseStaff({ employmentType: undefined, role: "홀", wageType: "시급" })), "알바");
  assert.equal(employmentTypeOf(baseStaff({ employmentType: undefined, role: "주방", wageType: "월급" })), "정규직");
});

test("근로계약서: 직원 정보 자동 채움 + 필수 기재사항·최저임금 확인·주휴수당·계약기간", () => {
  const staff = baseStaff({});
  const doc = buildContractDoc({ staff, settings, storeName: "대운목장", today: "2026-12-26" });
  assert.equal(doc.title, "근로계약서");
  assert.equal(doc.employmentType, "정규직");
  assert.equal(doc.employer.name, "대운목장&구도로통닭 신사점");
  assert.equal(doc.employer.ceo, "최운호");
  assert.equal(doc.employee.name, "김영일");
  assert.equal(doc.contractPeriod.start, "2026-11-01");
  assert.equal(doc.contractPeriod.openEnded, true);
  assert.equal(doc.schedule.weeklyHours, 40);
  assert.equal(doc.schedule.breakMin, 60);
  assert.equal(doc.hourlyEquivalent, 17703); // 3,700,000 ÷ 209시간
  assert.equal(doc.monthlyPaidHours, 209);
  assert.equal(doc.payDay, 10);
  assert.equal(doc.minWage.year, 2026);
  assert.equal(doc.minWage.minWage, 10320);
  assert.equal(doc.minWage.below, false);
  assert.equal(doc.warnings.length, 0);

  // 기간의 정함이 있는 계약
  const fixed = buildContractDoc({ staff: baseStaff({ contractEnd: "2027-10-31" }), settings, storeName: "대운목장" });
  assert.equal(fixed.contractPeriod.openEnded, false);
  assert.equal(fixed.contractPeriod.end, "2027-10-31");

  // 시급 직원: 최저임금 미만 경고 + 주휴수당 계산
  const hourly = baseStaff({ wageType: "시급", wage: 10000, taxType: "withholding_33", workDays: ["월", "화", "수", "목", "금", "토"], workStart: "17:00", workEnd: "23:00", breakMin: 30 });
  const hDoc = buildContractDoc({ staff: hourly, settings, storeName: "대운목장" });
  assert.equal(hDoc.schedule.weeklyHours, 33);
  assert.equal(hDoc.weeklyHoliday.eligible, true);
  assert.equal(hDoc.weeklyHoliday.hours, 6.6); // 33/40 × 8
  assert.equal(hDoc.weeklyHoliday.weekly, 66000); // 6.6h × 10,000원
  assert.equal(hDoc.minWage.below, true);
  assert.ok(hDoc.warnings.some((w) => w.includes("최저임금 미만")));

  // 근무 조건이 비어 있는 기존 직원: 기본값 가정을 경고로 알린다
  const blank = buildContractDoc({ staff: baseStaff({ workDays: undefined, workStart: undefined, workEnd: undefined, breakMin: undefined, hireDate: undefined }), settings, storeName: "대운목장", today: "2026-12-26" });
  assert.equal(blank.schedule.assumed, true);
  assert.ok(blank.warnings.some((w) => w.includes("기본값")));
  assert.ok(blank.warnings.some((w) => w.includes("입사일")));
  assert.equal(blank.minWage.year, 2026); // 입사일이 없으면 today의 연도

  // 대표는 근로계약서 대상 안내
  const ceo = buildContractDoc({ staff: baseStaff({ role: "대표", employmentType: "대표" }), settings, storeName: "대운목장" });
  assert.ok(ceo.warnings.some((w) => w.includes("대표")));

  // 카톡 공유 문구
  const text = contractShareText(doc);
  assert.ok(text.includes("김영일님"));
  assert.ok(text.includes("기간의 정함 없음"));
  assert.ok(text.includes("10:00~19:00"));
  assert.ok(text.includes("월급 3,700,000원"));
  assert.ok(text.includes("매월 10일"));
  assert.ok(contractShareText(fixed).includes("2027-10-31"));
});

test("급여명세서 2026-12 4대보험: 기본급·비과세 식대, 4대보험 공제, 실수령액(소득세 별도 안내)", () => {
  const staff = baseStaff({});
  const doc = buildPayslip({ staff, month: "2026-12", attendance: [], settings, storeName: "대운목장" });
  assert.equal(doc.monthLabel, "2026년 12월");
  assert.equal(doc.period.to, "2026-12-31");
  assert.equal(doc.paymentDate, "2027-01-10"); // 다음 달 10일 지급
  assert.equal(doc.taxTypeName, "4대보험");

  const earn = Object.fromEntries(doc.earnings.map((l) => [l.label, l.amount]));
  assert.equal(earn["기본급(월급)"], 3700000);
  assert.equal(earn["비과세 식대"], 200000);
  assert.equal(doc.earningsTotal, 3900000);
  assert.equal(doc.taxableGross, 3700000);
  assert.equal(doc.nonTaxable, 200000);

  const ded = Object.fromEntries(doc.deductions.map((l) => [l.label, l.amount]));
  assert.equal(ded["국민연금"], 175750);
  assert.equal(ded["건강보험"], 133010);
  assert.equal(ded["장기요양보험"], 17470);
  assert.equal(ded["고용보험"], 33300);
  assert.equal(ded["근로소득세"], 0);
  assert.equal(ded["지방소득세"], 0);
  assert.equal(doc.deductionTotal, 359530);
  assert.equal(doc.netPay, 3540470); // 3,900,000 − 359,530
  assert.equal(doc.employerBurden, 400600);
  assert.ok(doc.warnings.some((w) => w.includes("근로소득세·지방소득세가 입력되지 않았습니다")));
  assert.ok(doc.rateNote.includes("2026년 4대보험"));

  // 간이세액표에서 확인한 근로소득세·지방소득세를 입력하면 공제합계·실수령액에 반영된다
  const withTax = buildPayslip({
    staff: { ...staff, payslips: { "2026-12": { issuedAt: "2026-12-26T09:00:00.000Z", issuedBy: "운실장", incomeTax: 52000, localTax: 5200 } } },
    month: "2026-12", attendance: [], settings, storeName: "대운목장",
  });
  assert.equal(withTax.deductionTotal, 359530 + 52000 + 5200);
  assert.equal(withTax.netPay, 3900000 - 416730);
  assert.equal(withTax.issuedAt, "2026-12-26T09:00:00.000Z");
  assert.equal(withTax.issuedBy, "운실장");
  assert.ok(!withTax.warnings.some((w) => w.includes("입력되지 않았습니다")));
  assert.ok(payslipShareText(doc).includes("실수령액: 3,540,470원"));
  assert.ok(payslipShareText(doc).includes("급여명세서 · 2026년 12월"));
});

test("시급 직원 급여명세서: 근무시간 × 시급, 주휴수당, 4대보험", () => {
  // 2026-12-07(월) 10:00~19:00 = 9시간 − 휴게 1시간 = 8시간 → 8 × 10,320 = 82,560원, 그 주 8시간(15시간 미만) → 주휴 0
  const day: Attendance = { id: "at-1", kind: "attendance", storeId: "daewoon", staffId: "st-1", staffName: "김영일", date: "2026-12-07", inAt: "2026-12-07T10:00:00+09:00", outAt: "2026-12-07T19:00:00+09:00", verify: "검증됨" };
  const staff = baseStaff({ wageType: "시급", wage: 10320 });
  const doc = buildPayslip({ staff, month: "2026-12", attendance: [day], settings, storeName: "대운목장" });
  const earn = Object.fromEntries(doc.earnings.map((l) => [l.label, l.amount]));
  assert.equal(earn["기본급"], 82560);
  assert.equal(earn["주휴수당"], undefined); // 0원은 줄을 만들지 않는다
  assert.equal(doc.work.hours, 8);
  assert.equal(doc.work.days, 1);
  assert.equal(doc.taxableGross, 82560);
  // 2026년 하반기 국민연금 기준소득월액 하한 410,000원 → 19,470원, 건강보험료 하한 10,080원
  const ded = Object.fromEntries(doc.deductions.map((l) => [l.label, l.amount]));
  assert.equal(ded["국민연금"], 19470);
  assert.equal(ded["건강보험"], 10080);
  assert.equal(doc.minWage.below, false);
});

test("연도별 요율 분기: 2026년 인적용역 3.3% → 2027-01부터 2.2%, 4대보험은 2027년 고시 전까지 2026년 요율 참고", () => {
  assert.equal(withholdingRateFor("2026-12").label, "3.3%");
  assert.equal(withholdingRateFor("2027-01").label, "2.2%");
  assert.equal(payrollYearInfo("2026-12").fourInsConfirmed, true);
  assert.equal(payrollYearInfo("2027-01").fourInsConfirmed, false);
  assert.ok(payrollYearInfo("2027-01").note.includes("2.2%"));

  // 2026-12 3,000,000원 사업소득: 소득세 90,000 + 지방소득세 9,000 = 99,000
  const staff = baseStaff({ wageType: "월급", wage: 3000000, taxType: "withholding_33", mealAllowance: 0 });
  const d26 = buildPayslip({ staff, month: "2026-12", attendance: [], settings, storeName: "대운목장" });
  assert.equal(d26.taxTypeName, "3.3% 사업소득");
  let ded = Object.fromEntries(d26.deductions.map((l) => [l.label, l.amount]));
  assert.equal(ded["소득세"], 90000);
  assert.equal(ded["지방소득세"], 9000);
  assert.equal(ded["국민연금"], undefined); // 사업소득은 4대보험 공제 없음
  assert.equal(d26.deductionTotal, 99000);
  assert.equal(d26.netPay, 2901000);
  assert.equal(d26.employerBurden, 0);

  // 2027-01 같은 급여: 소득세 60,000 + 지방소득세 6,000 = 66,000 → 실수령 2,934,000
  const d27 = buildPayslip({ staff, month: "2027-01", attendance: [], settings, storeName: "대운목장" });
  assert.equal(d27.taxTypeName, "2.2% 사업소득");
  ded = Object.fromEntries(d27.deductions.map((l) => [l.label, l.amount]));
  assert.equal(ded["소득세"], 60000);
  assert.equal(ded["지방소득세"], 6000);
  assert.equal(d27.deductionTotal, 66000);
  assert.equal(d27.netPay, 2934000);
  assert.ok(d27.rateNote.includes("2.2%"));
  assert.ok(d27.warnings.some((w) => w.includes("귀속월 기준 2.2%")));

  // 4대보험은 2027년 요율 고시 전이라 2026년 요율로 참고 계산(같은 숫자)하고 경고를 남긴다
  assert.equal(calcTaxAndInsurance("four_ins", 3700000, "2027-01").employee, calcTaxAndInsurance("four_ins", 3700000, "2026-12").employee);
  const f27 = buildPayslip({ staff: baseStaff({}), month: "2027-01", attendance: [], settings, storeName: "대운목장" });
  assert.equal(f27.taxTypeName, "4대보험");
  assert.ok(f27.warnings.some((w) => w.includes("고시 전")));

  // 7월(2027-07) 최저임금은 10,700원 기준
  const lowIn2027 = minWageCheck({ wageType: "시급", wage: 10500, year: 2027 });
  assert.equal(lowIn2027.minWage, 10700);
});

test("세무사 전달용 월말 CSV: UTF-8 BOM, 열 구성, 4대보험/사업소득 공제·사업주부담·실수령액", () => {
  const staffList: Staff[] = [
    baseStaff({}), // 김영일 · 4대보험 · 월급 3,700,000 + 비과세 식대 200,000
    baseStaff({ id: "st-2", name: "박프리", role: "홀", wageType: "월급", wage: 3000000, taxType: "withholding_33", mealAllowance: 0, memo: "", bankAccount: "예시은행 110-000-000002" }),
    baseStaff({ id: "st-3", name: "이퇴사", active: false }),
  ];
  const rows = buildTaxExportRows({ staffList, month: "2026-12", attendance: [], settingsOf: () => settings });
  assert.equal(rows.length, 2); // 퇴사자는 제외
  assert.deepEqual(rows.map((r) => r.name), ["김영일", "박프리"]);

  const kim = rows[0];
  assert.equal(kim.employmentType, "정규직");
  assert.equal(kim.taxTypeName, "4대보험");
  assert.equal(kim.grossPay, 3900000);
  assert.equal(kim.nonTaxable, 200000);
  assert.equal(kim.pension, 175750);
  assert.equal(kim.health, 133010);
  assert.equal(kim.longTermCare, 17470);
  assert.equal(kim.employment, 33300);
  assert.equal(kim.incomeTax, 0);
  assert.equal(kim.localTax, 0);
  assert.equal(kim.deductionTotal, 359530);
  assert.equal(kim.netPay, 3540470);
  assert.equal(kim.employerBurden, 400600);
  assert.equal(kim.account, "예시은행 110-000-000000");
  assert.equal(kim.memo, "예시 메모");

  const park = rows[1];
  assert.equal(park.taxTypeName, "3.3% 사업소득");
  assert.equal(park.grossPay, 3000000);
  assert.equal(park.nonTaxable, 0);
  assert.equal(park.pension, 0);
  assert.equal(park.incomeTax, 90000);
  assert.equal(park.localTax, 9000);
  assert.equal(park.deductionTotal, 99000);
  assert.equal(park.netPay, 2901000);
  assert.equal(park.employerBurden, 0);

  // 2027-01: 인적용역 2.2% → 66,000원
  const park27 = buildTaxExportRow({ staff: staffList[1], month: "2027-01", attendance: [], settings });
  assert.equal(park27.incomeTax, 60000);
  assert.equal(park27.localTax, 6000);
  assert.equal(park27.deductionTotal, 66000);
  assert.equal(park27.netPay, 2934000);

  const csv = taxExportCsv(rows);
  assert.ok(csv.startsWith(BOM)); // UTF-8 BOM
  assert.equal(csv.charCodeAt(0), 0xfeff);
  const lines = csv.slice(1).split("\n");
  assert.equal(lines.length, 3);
  assert.equal(lines[0], TAX_EXPORT_HEADERS.join(","));
  for (const h of ["이름", "고용형태", "지급총액", "비과세식대", "국민연금", "건강보험", "장기요양보험", "고용보험", "소득세", "지방소득세", "공제합계", "실수령액", "사업주부담금", "계좌", "메모"]) {
    assert.ok(lines[0].split(",").includes(h), `열 누락: ${h}`);
  }
  assert.equal(lines[1], "김영일,정규직,4대보험,3900000,200000,175750,133010,17470,33300,0,0,359530,3540470,400600,예시은행 110-000-000000,예시 메모");
  assert.equal(lines[2], "박프리,정규직,3.3% 사업소득,3000000,0,0,0,0,0,90000,9000,99000,2901000,0,예시은행 110-000-000002,");
});

test("파일명·지급일 계산", () => {
  assert.equal(taxExportFilename("대운목장&구도로통닭 신사점", "2026-12"), "테이블허브_세무전달_대운목장&구도로통닭신사점_2026-12.csv");
  assert.equal(payDateOf("2026-12", 10), "2027-01-10");
  assert.equal(payDateOf("2026-12", 31), "2027-01-31");
  assert.equal(payDateOf("2027-01", 31), "2027-02-28"); // 2월 말일 보정
});

test("권한 가드: 직원(staff)·게스트는 계약서·급여명세서 목록과 급여 데이터에 접근할 수 없다", () => {
  // canOf: staff·guest 는 staff 권한 없음 → 화면 가드 + 서버 needKind 가 막는다
  assert.equal(canOf("staff").staff, false);
  assert.equal(canOf("guest").staff, false);
  assert.equal(canOf("manager").staff, true);
  assert.equal(canOf("owner").staff, true);
  assert.equal(canOf("master").staff, true);

  // 서버 부트스트랩: 직원·게스트에게는 직원 명부(kind="staff" — 급여·계약 조건·서명·급여명세서 교부 기록)를 내려 주지 않는다
  // 2026-12-29  장부 대표 권한 전용: 장부 기록(LEDGER_KINDS)은 매니저 이상에게도 내려가지 않는다.
  const LEDGER = ["tx", "fixed", "batch", "template", "vendor", "cashcount", "posmonth", "poshourly"];
  assert.deepEqual(hiddenKindsFor("staff"), ["staff", "compliance", "menucost", "dlvsettle", "alimtalk", ...LEDGER]);
  assert.deepEqual(hiddenKindsFor("guest"), ["staff", "compliance", "menucost", "dlvsettle", "alimtalk", ...LEDGER]);
  assert.deepEqual(hiddenKindsFor("manager"), LEDGER);
  assert.deepEqual(hiddenKindsFor("owner"), []);
  assert.deepEqual(hiddenKindsFor("master"), []);

  // 화면·기능 접근 판단
  assert.equal(hrDocAccess("staff").view, false);
  assert.equal(hrDocAccess("guest").view, false);
  assert.equal(hrDocAccess("manager").view, true);
  assert.equal(hrDocAccess("owner").view, true);
  assert.equal(hrDocAccess("master").view, true);
  assert.ok(hrDocAccess("staff").message.includes("매니저"));

  // 소스 가드: 화면은 th.can.staff 가 아니면 아무것도 그리지 않고, 서버는 hiddenKindsFor 로 직원 명부를 차단하며, 저장은 needKind 가 막는다
  const page = src("../src/app/tablehub/staff/contracts/page.tsx");
  assert.ok(page.includes("if (!th.can.staff)"));
  assert.ok(page.indexOf("if (!th.can.staff)") < page.indexOf("<ContractsClient"));
  const staffPage = src("../src/app/tablehub/staff/page.tsx");
  assert.ok(staffPage.includes("if (!th.can.staff)"));
  const actions = src("../src/tablehub/server/actions.ts");
  assert.ok(actions.includes("loadAll(hiddenKindsFor(w.role, w.ledger))"));
  assert.ok(actions.includes('(kind === "staff" || kind === "shift") && !can.staff'));
});

test("calcPayslipNumbers: 급여 참고 계산과 같은 숫자(세전 합계 = calcPay.total)", () => {
  const c = calcPayslipNumbers(baseStaff({}), "2026-12", [], settings);
  assert.equal(c.pay.total, 3700000);
  assert.equal(c.grossPay, 3900000);
  assert.equal(c.meal, 200000);
  assert.equal(c.tax.employee, 359530);
  assert.equal(c.netPay, 3540470);
});
