// 근로계약서·급여명세서·세무사 전달용 월말 CSV — 순수 계산·문서 만들기(2026-12-26).
// DB 스키마를 바꾸지 않고 기존 직원 명부(Staff JSON)의 선택 필드만 쓴다(하위 호환).
// 급여·계약 정보는 모두 직원 명부(kind="staff")에 있어 서버가 직원·게스트에게 내려 주지 않는다(hiddenKindsFor).
import type { Attendance, EmploymentType, Role, Staff, StoreSettings, TaxType } from "./types";
import { EMPLOYMENT_TYPES, WORK_DAY_LABELS, canOf, hiddenKindsFor } from "./types";
import { calcPay, calcTaxAndInsurance, payrollYearInfo, resolveTaxType, taxTypeLabel, withholdingRateFor } from "./payroll";
import type { PayResult, PayTax } from "./payroll";
import { toCsv } from "./importer";

const won = (n: number) => Math.round(n).toLocaleString("ko-KR");
const WEEKS_PER_MONTH = 365 / 7 / 12; // 평균 한 달의 주 수(4.3452…)

// ── 화면·서버 권한 ────────────────────────────────────────────────
export interface HrDocAccess { view: boolean; message: string }
/** 근로계약서·급여명세서 목록·다운로드는 매니저 이상만. 직원(staff)·게스트는 열람 자체가 막힌다. */
export function hrDocAccess(role: Role | null | undefined): HrDocAccess {
  const r = (role || "guest") as Role;
  const view = canOf(r).staff;
  return { view, message: view ? "" : "근로계약서·급여명세서는 매니저·대표 권한에서만 열립니다." };
}
export { hiddenKindsFor };

// ── 최저임금 (연도별 상수 · 출처 명시) ──────────────────────────────
// 2026-12-26 웹 확인: 고용노동부 고시(최저임금위원회 공고·국가법령정보센터).
export interface MinWageEntry { year: number; hourly: number; monthly: number; source: string }
export const MIN_WAGE_TABLE: readonly MinWageEntry[] = [
  { year: 2025, hourly: 10030, monthly: 2096270, source: "고용노동부고시 제2024-50호(2024-08-05) · 2025.1.1~12.31 · 월 환산 209시간 2,096,270원" },
  { year: 2026, hourly: 10320, monthly: 2156880, source: "고용노동부고시 제2025-47호(2025-08-05) · 2026.1.1~12.31 · 월 환산 209시간 2,156,880원" },
  { year: 2027, hourly: 10700, monthly: 2236300, source: "고용노동부고시 제2026-60호(2026-08-05) · 2027.1.1~12.31 · 월 환산 209시간 2,236,300원" },
];
export interface MinWageYear extends MinWageEntry { exact: boolean; note: string }
/** 그 해 최저임금 시간급. 아직 고시 전인 해는 가장 최근 고시값으로 검증하고 exact=false 로 알린다. */
export function minWageForYear(year: number): MinWageYear {
  const hit = MIN_WAGE_TABLE.find((e) => e.year === year);
  if (hit) return { ...hit, exact: true, note: `${year}년 최저임금 시간급 ${won(hit.hourly)}원 · ${hit.source}` };
  const latest = MIN_WAGE_TABLE[MIN_WAGE_TABLE.length - 1];
  return { ...latest, exact: false, note: `${year}년 최저임금은 아직 고시 전이라 ${latest.year}년 고시값(${won(latest.hourly)}원)으로 검증했습니다.` };
}
export const MIN_WAGE_YEARS = MIN_WAGE_TABLE.map((e) => e.year);

// ── 근무 조건 ─────────────────────────────────────────────────────
function toMin(t: string): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t ?? ""));
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
}
/** 하루 근무시간(시간). 자정을 넘겨 끝나는 근무도 계산하고 휴게시간(분)을 뺀다. */
export function shiftHoursOf(start?: string, end?: string, breakMin = 0): number {
  const s = toMin(start ?? ""), e = toMin(end ?? "");
  if (!Number.isFinite(s) || !Number.isFinite(e)) return 0;
  let diff = e - s;
  if (diff <= 0) diff += 1440;
  return Math.max(0, Math.round(((diff - Math.max(0, breakMin || 0)) / 60) * 100) / 100);
}
export interface WorkSchedule { workDays: string[]; workStart: string; workEnd: string; breakMin: number; dailyHours: number; weeklyHours: number; assumed: boolean }
/** 직원에 저장된 근무 조건. 값이 없으면 기본값(월~금 10:00~19:00, 휴게 60분)으로 채우고 assumed=true 로 표시한다. */
export function scheduleOf(s: Pick<Staff, "workDays" | "workStart" | "workEnd" | "breakMin">): WorkSchedule {
  const workStart = s.workStart || "10:00";
  const workEnd = s.workEnd || "19:00";
  const workDays = s.workDays && s.workDays.length ? WORK_DAY_LABELS.filter((d) => s.workDays!.includes(d)) : ["월", "화", "수", "목", "금"];
  const breakMin = typeof s.breakMin === "number" ? s.breakMin : 60;
  const assumed = !s.workDays?.length || !s.workStart || !s.workEnd || typeof s.breakMin !== "number";
  const dailyHours = shiftHoursOf(workStart, workEnd, breakMin);
  return { workDays, workStart, workEnd, breakMin, dailyHours, weeklyHours: Math.round(dailyHours * workDays.length * 100) / 100, assumed };
}

/** 고용형태 기본값: 저장값 → 직책이 대표면 대표, 시급제면 알바, 그 밖엔 정규직. */
export function employmentTypeOf(s: Pick<Staff, "employmentType" | "role" | "wageType">): EmploymentType {
  if (s.employmentType && (EMPLOYMENT_TYPES as readonly string[]).includes(s.employmentType)) return s.employmentType;
  if (/대표|사장|오너/.test(s.role ?? "")) return "대표";
  return s.wageType === "시급" ? "알바" : "정규직";
}

/** 월 유급시간(주휴 포함). 주 40시간 이상은 최저임금 고시의 월 환산 기준시간 209시간을 쓴다. */
export function monthlyPaidHours(weeklyHours: number): number {
  if (weeklyHours >= 40) return 209;
  const paidWeekly = weeklyHours + (weeklyHours >= 15 ? (Math.min(weeklyHours, 40) / 40) * 8 : 0);
  return Math.round(paidWeekly * WEEKS_PER_MONTH * 100) / 100;
}

/** 월급을 시급으로 환산(주휴 포함 월 유급시간 기준). 시급제는 그대로. */
export function hourlyWageOf(input: { wageType: "시급" | "월급"; wage: number; weeklyHours?: number }): number {
  if (input.wageType === "시급") return Math.round(input.wage);
  const wh = input.weeklyHours && input.weeklyHours > 0 ? input.weeklyHours : 40;
  const mh = monthlyPaidHours(wh);
  return mh > 0 ? Math.round(input.wage / mh) : 0;
}

export interface WeeklyHoliday { eligible: boolean; hours: number; weekly: number; monthly: number; note: string }
/** 주휴수당: 주 15시간 이상 근무한 주는 (주 근무시간 ÷ 40) × 8시간 × 시급(최대 8시간분). */
export function weeklyHolidayPay(weeklyHours: number, hourlyWage: number): WeeklyHoliday {
  if (weeklyHours < 15 || hourlyWage <= 0) {
    return { eligible: false, hours: 0, weekly: 0, monthly: 0, note: "주 15시간 미만 — 주휴수당 대상이 아닙니다." };
  }
  const hours = Math.round((Math.min(weeklyHours, 40) / 40) * 8 * 100) / 100;
  const weekly = Math.round(hours * hourlyWage);
  const monthly = Math.round(weekly * WEEKS_PER_MONTH);
  return { eligible: true, hours, weekly, monthly, note: `주 ${weeklyHours}시간 → 주휴 ${hours}시간 × 시급 ${won(hourlyWage)}원 = 주 ${won(weekly)}원(월 환산 ${won(monthly)}원)` };
}

export interface MinWageCheck {
  year: number; minWage: number; source: string; exact: boolean;
  hourlyEquivalent: number; monthlyMin: number; below: boolean; message: string;
}
/** 시급·월급이 그 해 법정 최저임금 이상인지 검증한다. 월급제는 주 소정근로시간 기준 월 유급시간으로 환산해 비교한다. */
export function minWageCheck(input: { wageType: "시급" | "월급"; wage: number; weeklyHours?: number; year: number }): MinWageCheck {
  const mw = minWageForYear(input.year);
  const wh = input.weeklyHours && input.weeklyHours > 0 ? input.weeklyHours : 40;
  const mh = monthlyPaidHours(wh);
  const monthlyMin = Math.round(mw.hourly * mh);
  const hourlyEquivalent = hourlyWageOf({ wageType: input.wageType, wage: input.wage, weeklyHours: wh });
  const below = input.wageType === "시급" ? input.wage < mw.hourly : input.wage < monthlyMin;
  const base = input.wageType === "시급"
    ? `시급 ${won(input.wage)}원`
    : `월급 ${won(input.wage)}원(시급 환산 ${won(hourlyEquivalent)}원 · 월 유급 ${mh}시간)`;
  const message = below
    ? `최저임금 미만: ${base} < ${mw.year}년 최저임금 ${won(mw.hourly)}원${input.wageType === "월급" ? `(월 ${won(monthlyMin)}원)` : ""}. ${mw.exact ? "지급 전에 시급·급여를 올려 주세요." : "고시 전 연도라 최신 고시값으로 검증했습니다."}`
    : `${mw.year}년 최저임금 ${won(mw.hourly)}원 이상 — ${base}${input.wageType === "월급" ? ` ≥ 월 ${won(monthlyMin)}원` : ""}`;
  return { year: mw.year, minWage: mw.hourly, source: mw.source, exact: mw.exact, hourlyEquivalent, monthlyMin, below, message };
}

export interface EmployerInfo { name: string; ceo: string; bizNo: string; address: string }
/** 매장 설정에서 사용자(사업주) 정보를 읽는다. 없는 칸은 빈 문자열로 두고 서류에 빈칸으로 표시한다. */
export function employerOf(settings: Partial<StoreSettings> | undefined, storeName: string): EmployerInfo {
  return {
    name: (settings?.storeName || storeName || "").trim(),
    ceo: (settings?.ceo || "").trim(),
    bizNo: (settings?.bizNo || "").trim(),
    address: (settings?.address || "").trim(),
  };
}

// ── 근로계약서 ────────────────────────────────────────────────────
export interface ContractDoc {
  title: "근로계약서";
  employer: EmployerInfo;
  employee: { name: string; role: string; phone: string };
  employmentType: EmploymentType;
  contractPeriod: { start: string; end: string; openEnded: boolean };
  workplace: string;
  job: string;
  schedule: WorkSchedule;
  wageType: "시급" | "월급";
  wage: number;
  hourlyEquivalent: number;
  monthlyPaidHours: number;
  mealAllowance: number;
  payDay: number;
  paymentMethod: string;
  weeklyHoliday: WeeklyHoliday;
  minWage: MinWageCheck;
  annualLeave: string;
  holidays: string;
  socialInsurance: string;
  warnings: string[];
  issuedAt?: string;
  issuedBy?: string;
  signedAt?: string;
  signature?: string;
}
export function buildContractDoc(input: { staff: Staff; settings?: Partial<StoreSettings>; storeName: string; year?: number; today?: string }): ContractDoc {
  const { staff, settings, storeName } = input;
  const schedule = scheduleOf(staff);
  const start = staff.hireDate || "";
  const end = staff.contractEnd || "";
  const year = input.year ?? (Number((start || input.today || "").slice(0, 4)) || 2026);
  const wageType = staff.wageType;
  const hourlyEquivalent = hourlyWageOf({ wageType, wage: staff.wage, weeklyHours: schedule.weeklyHours });
  const mw = minWageCheck({ wageType, wage: staff.wage, weeklyHours: schedule.weeklyHours, year });
  const wh = weeklyHolidayPay(schedule.weeklyHours, hourlyEquivalent);
  const type = employmentTypeOf(staff);
  const taxType = resolveTaxType(staff);
  const payDay = staff.payDay && staff.payDay >= 1 && staff.payDay <= 31 ? Math.round(staff.payDay) : 10;
  const employer = employerOf(settings, storeName);
  const annualLeave = schedule.weeklyHours >= 15
    ? "근로기준법 제60조에 따름 — 1년 이상 계속 근로한 경우 15일 이상, 1년 미만인 경우 1개월 개근 시 1일의 유급휴가. 주 15시간 미만 근로자는 연차유급휴가가 적용되지 않습니다."
    : "주 15시간 미만 단시간 근로자 — 「근로기준법」 제60조 연차유급휴가는 적용되지 않습니다.";
  const holidays = "주휴일: 일요일 · 근로자의 날(5월 1일) 및 「관공서의 공휴일에 관한 규정」에 따른 공휴일(상시 5인 이상 사업장은 법정 유급휴일)";
  const socialInsurance = taxType === "four_ins"
    ? "국민연금·건강보험·고용보험·산재보험(4대보험) 가입 — 근로자와 사업주가 법정 비율대로 부담"
    : taxType === "withholding_33"
      ? "사업소득 원천징수(인적용역) — 2026년 3.3%(소득세 3% + 지방소득세 0.3%), 2027.1.1 지급분부터 2.2%(소득세 2% + 지방소득세 0.2%) · 사업주 4대보험 부담 없음"
      : "세금·보험 미적용(주 15시간 미만 등)";
  const warnings: string[] = [];
  if (mw.below) warnings.push(mw.message);
  if (schedule.assumed) warnings.push("근무 요일·시간·휴게시간이 저장되어 있지 않아 기본값(월~금 10:00~19:00, 휴게 60분)으로 표시했습니다. 확인 후 저장해 주세요.");
  if (!start) warnings.push("입사일(계약 시작일)이 비어 있습니다. 직원 명부에서 입사일을 넣어 주세요.");
  if (!employer.ceo || !employer.bizNo || !employer.address) warnings.push("사용자(사업자) 정보 일부가 비어 있습니다 — 매장 설정의 상호·대표자·사업자등록번호·주소를 확인해 주세요.");
  if (type === "대표") warnings.push("대표는 근로자가 아닌 사용자에 해당할 수 있어 표준 근로계약서 대상이 아닙니다.");
  return {
    title: "근로계약서",
    employer,
    employee: { name: staff.name, role: staff.role, phone: staff.phone || "" },
    employmentType: type,
    contractPeriod: { start, end, openEnded: !end },
    workplace: [employer.name, employer.address].filter(Boolean).join(" "),
    job: staff.role || "",
    schedule,
    wageType,
    wage: staff.wage,
    hourlyEquivalent,
    monthlyPaidHours: monthlyPaidHours(schedule.weeklyHours),
    mealAllowance: Math.max(0, Math.round(staff.mealAllowance ?? 0)),
    payDay,
    paymentMethod: staff.bankAccount ? `근로자 명의 예금통장 계좌이체 (${staff.bankAccount})` : "근로자 명의 예금통장 계좌이체",
    weeklyHoliday: wh,
    minWage: mw,
    annualLeave,
    holidays,
    socialInsurance,
    warnings,
    issuedAt: staff.contractIssuedAt,
    issuedBy: staff.contractIssuedBy,
    signedAt: staff.contractSignedAt,
    signature: staff.contractSignature,
  };
}

/** 근로계약서 카톡 공유 문구(복사용). */
export function contractShareText(d: ContractDoc): string {
  const period = d.contractPeriod.start
    ? `${d.contractPeriod.start} ~ ${d.contractPeriod.openEnded ? "기간의 정함 없음" : d.contractPeriod.end}`
    : "________";
  const wage = d.wageType === "시급"
    ? `시급 ${won(d.wage)}원${d.weeklyHoliday.eligible ? ` · 주휴수당 주 ${won(d.weeklyHoliday.weekly)}원 별도` : ""}`
    : `월급 ${won(d.wage)}원`;
  return [
    `[근로계약서 교부 안내 · ${d.employer.name || "매장"}]`,
    `${d.employee.name}님, 근로계약서를 보내드립니다.`,
    `· 계약기간: ${period}`,
    `· 고용형태: ${d.employmentType}${d.job ? ` (${d.job})` : ""}`,
    `· 근무: ${d.schedule.workDays.join("·")} ${d.schedule.workStart}~${d.schedule.workEnd} (휴게 ${d.schedule.breakMin}분)`,
    `· 급여: ${wage} · 지급일 매월 ${d.payDay}일`,
    "내용 확인 후 서명 부탁드립니다. 문의 사항은 매장으로 연락 주세요.",
  ].join("\n");
}

// ── 급여명세서 ────────────────────────────────────────────────────
export interface PayslipLine { label: string; amount: number; note?: string }
export interface PayrollCalc {
  pay: PayResult; taxType: TaxType; tax: PayTax; meal: number;
  incomeTax: number; localTax: number;
  grossPay: number; deductionTotal: number; netPay: number; employerBurden: number;
  schedule: WorkSchedule; hourlyEquivalent: number; minWage: MinWageCheck;
  rateNote: string; taxTypeName: string;
}

/**
 * 한 직원·한 달의 급여명세서 숫자. 기존 급여 계산(calcPay·calcTaxAndInsurance)을 그대로 쓴다.
 * 원천징수율은 귀속월(month) 기준: 2026년 3.3% → 2027-01부터 2.2%.
 * 4대보험 직원의 근로소득세·지방소득세는 명세서 교부 기록(staff.payslips[month])에 적어 둔 수기 입력값을 쓴다(없으면 0).
 */
export function calcPayslipNumbers(staff: Staff, month: string, attendance: Attendance[], settings?: Partial<StoreSettings>): PayrollCalc {
  const year = Number(String(month).slice(0, 4)) || 2026;
  const schedule = scheduleOf(staff);
  const mw = minWageCheck({ wageType: staff.wageType, wage: staff.wage, weeklyHours: schedule.weeklyHours, year });
  const pay = calcPay(staff, attendance, month, { minWage: mw.minWage, fivePlus: !!settings?.fivePlus });
  const taxType = resolveTaxType(staff);
  const meal = Math.max(0, Math.round(staff.mealAllowance ?? 0));
  const tax = calcTaxAndInsurance(taxType, pay.total, month);
  const issue = staff.payslips?.[month];
  const incomeTax = taxType === "four_ins" ? Math.max(0, Math.round(issue?.incomeTax ?? 0)) : tax.withholdingIncomeTax;
  const localTax = taxType === "four_ins" ? Math.max(0, Math.round(issue?.localTax ?? 0)) : tax.withholdingLocalTax;
  const deductionTotal = taxType === "four_ins" ? tax.employee + incomeTax + localTax : tax.employee;
  const grossPay = pay.total + meal;
  const yInfo = payrollYearInfo(month);
  const hourlyEquivalent = hourlyWageOf({ wageType: staff.wageType, wage: staff.wage, weeklyHours: schedule.weeklyHours });
  return {
    pay, taxType, tax, meal, incomeTax, localTax,
    grossPay, deductionTotal, netPay: grossPay - deductionTotal, employerBurden: tax.employer,
    schedule, hourlyEquivalent, minWage: mw,
    rateNote: yInfo.note, taxTypeName: taxTypeLabel(taxType, month),
  };
}

export function monthRange(month: string): { from: string; to: string; label: string } {
  const y = Number(month.slice(0, 4)) || 2026;
  const m = Number(month.slice(5, 7)) || 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}`, label: `${y}년 ${m}월` };
}

/** 귀속월 다음 달의 지급일(매월 payDay일). 말일을 넘기면 그 달 말일로 맞춘다. */
export function payDateOf(month: string, payDay = 10): string {
  const y = Number(month.slice(0, 4)) || 2026;
  const m = Number(month.slice(5, 7)) || 1;
  const d = new Date(Date.UTC(y, m, 1)); // 다음 달 1일
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const day = Math.min(Math.max(1, Math.round(payDay)), last);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export interface PayslipDoc {
  title: "급여명세서";
  month: string;
  monthLabel: string;
  employer: EmployerInfo;
  employee: { name: string; role: string; employmentType: EmploymentType; hireDate: string };
  period: { from: string; to: string };
  paymentDate: string;
  work: { days: number; hours: number; wageType: "시급" | "월급"; wage: number; weeklyHolidayEligible: boolean; fivePlus: boolean };
  earnings: PayslipLine[];
  earningsTotal: number;
  taxableGross: number;
  nonTaxable: number;
  deductions: PayslipLine[];
  deductionTotal: number;
  netPay: number;
  grossPay: number;
  taxType: TaxType;
  taxTypeName: string;
  rateNote: string;
  employerBurden: number;
  warnings: string[];
  minWage: MinWageCheck;
  issuedAt?: string;
  issuedBy?: string;
}
export function buildPayslip(input: { staff: Staff; month: string; attendance: Attendance[]; settings?: Partial<StoreSettings>; storeName: string }): PayslipDoc {
  const { staff, month, attendance, settings, storeName } = input;
  const c = calcPayslipNumbers(staff, month, attendance, settings);
  const range = monthRange(month);
  const employer = employerOf(settings, storeName);
  const type = employmentTypeOf(staff);
  const fivePlus = !!settings?.fivePlus;
  const earnings: PayslipLine[] = [];
  if (staff.wageType === "월급") {
    earnings.push({ label: "기본급(월급)", amount: c.pay.base, note: "월급제 — 약정 월급" });
  } else {
    earnings.push({ label: "기본급", amount: c.pay.base, note: `${c.pay.hours}시간 × 시급 ${won(staff.wage)}원` });
    if (c.pay.weeklyHoliday > 0) earnings.push({ label: "주휴수당", amount: c.pay.weeklyHoliday, note: "주 15시간 이상 근무한 주 기준" });
    if (c.pay.overtime > 0) earnings.push({ label: "연장근로수당", amount: c.pay.overtime, note: "주 40시간 초과분 × 50%(5인 이상)" });
    if (c.pay.night > 0) earnings.push({ label: "야간근로수당", amount: c.pay.night, note: "22:00~06:00 × 50%(5인 이상)" });
  }
  if (c.meal > 0) earnings.push({ label: "비과세 식대", amount: c.meal, note: "소득·4대보험 비과세" });

  const deductions: PayslipLine[] = [];
  if (c.taxType === "four_ins") {
    deductions.push({ label: "국민연금", amount: c.tax.pension, note: "근로자 4.75%" });
    deductions.push({ label: "건강보험", amount: c.tax.health, note: "근로자 3.595%" });
    deductions.push({ label: "장기요양보험", amount: c.tax.longTermCare, note: "건강보험료 × 비율" });
    deductions.push({ label: "고용보험", amount: c.tax.employment, note: "근로자 0.9%" });
    deductions.push({ label: "근로소득세", amount: c.incomeTax, note: c.incomeTax > 0 ? "간이세액표 기준" : "간이세액표 확인 필요(미입력)" });
    deductions.push({ label: "지방소득세", amount: c.localTax, note: c.localTax > 0 ? "근로소득세의 10%" : "간이세액표 확인 필요(미입력)" });
  } else if (c.taxType === "withholding_33") {
    const rate = withholdingRateFor(month);
    deductions.push({ label: "소득세", amount: c.tax.withholdingIncomeTax, note: `사업소득 ${rate.label} — 소득세 ${Math.round(rate.income * 100)}%` });
    deductions.push({ label: "지방소득세", amount: c.tax.withholdingLocalTax, note: `사업소득 ${rate.label} — 지방소득세 ${Math.round(rate.total * 100 - rate.income * 100)}%` });
  }

  const warnings: string[] = [];
  if (c.minWage.below) warnings.push(c.minWage.message);
  if (c.pay.missingOut > 0) warnings.push(`퇴근 기록이 없는 근무 ${c.pay.missingOut}건 — 근무시간이 적게 잡혔을 수 있습니다.`);
  if (c.taxType === "four_ins" && c.incomeTax === 0 && c.localTax === 0) warnings.push("근로소득세·지방소득세가 입력되지 않았습니다. 근로소득 간이세액표에서 확인해 입력하면 실수령액이 정확해집니다.");
  if (c.taxType === "withholding_33") warnings.push(`인적용역 원천징수율은 귀속월 기준 ${withholdingRateFor(month).label}로 계산했습니다(법령상 지급일 기준 — 지급일이 다음 해로 넘어가면 새 요율 확인).`);
  if (c.taxType === "four_ins" && !payrollYearInfo(month).fourInsConfirmed) warnings.push("그 해 4대보험 요율은 고시 전이라 2026년 요율로 참고 계산했습니다. 고시 후 세무사 확인이 필요합니다.");

  return {
    title: "급여명세서",
    month,
    monthLabel: range.label,
    employer,
    employee: { name: staff.name, role: staff.role, employmentType: type, hireDate: staff.hireDate || "" },
    period: { from: range.from, to: range.to },
    paymentDate: payDateOf(month, staff.payDay && staff.payDay >= 1 && staff.payDay <= 31 ? staff.payDay : 10),
    work: { days: c.pay.days, hours: c.pay.hours, wageType: staff.wageType, wage: staff.wage, weeklyHolidayEligible: c.pay.weeklyHoliday > 0 || (staff.wageType === "시급" && c.schedule.weeklyHours >= 15), fivePlus },
    earnings,
    earningsTotal: c.grossPay,
    taxableGross: c.pay.total,
    nonTaxable: c.meal,
    deductions,
    deductionTotal: c.deductionTotal,
    netPay: c.netPay,
    grossPay: c.grossPay,
    taxType: c.taxType,
    taxTypeName: c.taxTypeName,
    rateNote: c.rateNote,
    employerBurden: c.employerBurden,
    warnings,
    minWage: c.minWage,
    issuedAt: staff.payslips?.[month]?.issuedAt,
    issuedBy: staff.payslips?.[month]?.issuedBy,
  };
}

/** 급여명세서 카톡 공유 문구(복사용). */
export function payslipShareText(d: PayslipDoc): string {
  const lines = [
    `[급여명세서 · ${d.monthLabel}]`,
    `${d.employer.name || "매장"} ${d.employee.name}님`,
    ...d.earnings.map((l) => `· ${l.label}: ${won(l.amount)}원`),
    `· 지급총액: ${won(d.earningsTotal)}원`,
    ...d.deductions.filter((l) => l.amount > 0).map((l) => `· ${l.label}: −${won(l.amount)}원`),
    `· 공제합계: −${won(d.deductionTotal)}원`,
    `· 실수령액: ${won(d.netPay)}원`,
    `· 지급일: ${d.paymentDate}`,
  ];
  if (d.deductions.some((l) => (l.label === "근로소득세" || l.label === "지방소득세") && l.amount === 0)) lines.push("※ 근로소득세·지방소득세는 간이세액표 기준으로 별도 확인 후 기재합니다.");
  lines.push("명세서 확인 후 문의 사항은 매장으로 연락 주세요.");
  return lines.join("\n");
}

// ── 세무사 전달용 월말 엑셀(CSV · UTF-8 BOM) ─────────────────────────
export const TAX_EXPORT_HEADERS = [
  "이름", "고용형태", "세금·보험", "지급총액", "비과세식대",
  "국민연금", "건강보험", "장기요양보험", "고용보험", "소득세", "지방소득세",
  "공제합계", "실수령액", "사업주부담금", "계좌", "메모",
] as const;

export interface TaxExportRow {
  name: string; employmentType: EmploymentType; taxTypeName: string;
  grossPay: number; nonTaxable: number;
  pension: number; health: number; longTermCare: number; employment: number; incomeTax: number; localTax: number;
  deductionTotal: number; netPay: number; employerBurden: number; account: string; memo: string;
}
export function buildTaxExportRow(input: { staff: Staff; month: string; attendance: Attendance[]; settings?: Partial<StoreSettings> }): TaxExportRow {
  const { staff, month, attendance, settings } = input;
  const c = calcPayslipNumbers(staff, month, attendance, settings);
  return {
    name: staff.name,
    employmentType: employmentTypeOf(staff),
    taxTypeName: c.taxTypeName,
    grossPay: c.grossPay,
    nonTaxable: c.meal,
    pension: c.tax.pension,
    health: c.tax.health,
    longTermCare: c.tax.longTermCare,
    employment: c.tax.employment,
    incomeTax: c.incomeTax,
    localTax: c.localTax,
    deductionTotal: c.deductionTotal,
    netPay: c.netPay,
    employerBurden: c.employerBurden,
    account: staff.bankAccount || "",
    memo: staff.memo || "",
  };
}

/** 세무사 전달용 CSV. toCsv 가 맨 앞에 UTF-8 BOM(\\uFEFF)을 붙여 엑셀에서 한글이 깨지지 않는다. */
export function taxExportCsv(rows: TaxExportRow[]): string {
  return toCsv([
    [...TAX_EXPORT_HEADERS],
    ...rows.map((r) => [r.name, r.employmentType, r.taxTypeName, r.grossPay, r.nonTaxable, r.pension, r.health, r.longTermCare, r.employment, r.incomeTax, r.localTax, r.deductionTotal, r.netPay, r.employerBurden, r.account, r.memo]),
  ]);
}

/** 한 매장·한 달의 재직 직원 전원을 세무 엑셀 행으로 만든다(이름 순). */
export function buildTaxExportRows(input: { staffList: Staff[]; month: string; attendance: Attendance[]; settingsOf: (storeId: string) => Partial<StoreSettings> | undefined }): TaxExportRow[] {
  return input.staffList
    .filter((s) => s.active)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, "ko"))
    .map((s) => buildTaxExportRow({ staff: s, month: input.month, attendance: input.attendance, settings: input.settingsOf(s.storeId) }));
}

export function taxExportFilename(storeName: string, month: string): string {
  const safeStore = (storeName || "매장").replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, "");
  return `테이블허브_세무전달_${safeStore}_${month}.csv`;
}

export const BOM = "\uFEFF";
