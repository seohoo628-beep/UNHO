// 근태 집계와 급여 참고 계산(순수 함수). 실제 지급 판단은 대표가 한다.
import type { Attendance, Shift, Staff, StoreId, TaxType, Tx } from "./types";

const H = 3600 * 1000;
export function workedHours(a: Pick<Attendance, "inAt" | "outAt">): number {
  if (!a.inAt || !a.outAt) return 0;
  const raw = (new Date(a.outAt).getTime() - new Date(a.inAt).getTime()) / H;
  if (raw <= 0) return 0;
  // 휴게시간: 4시간 이상 30분, 8시간 이상 1시간을 뺀다(근로기준법 제54조 기준 참고값).
  const rest = raw >= 8 ? 1 : raw >= 4 ? 0.5 : 0;
  return Math.round((raw - rest) * 100) / 100;
}

/** 22:00~06:00 구간 시간(한국 시간). */
export function nightHours(a: Pick<Attendance, "inAt" | "outAt">): number {
  if (!a.inAt || !a.outAt) return 0;
  let n = 0;
  const end = new Date(a.outAt).getTime();
  for (let t = new Date(a.inAt).getTime(); t < end; t += 15 * 60 * 1000) {
    const h = new Date(t + 9 * H).getUTCHours();
    if (h >= 22 || h < 6) n += 0.25;
  }
  return n;
}

// 주의 시작(월요일) 날짜
export function weekStart(date: string): string {
  const d = new Date(date + "T00:00:00Z");
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

export interface PayOpts { minWage: number; fivePlus: boolean }
export interface PayResult {
  staffId: string; name: string; wageType: string; wage: number;
  hours: number; days: number; base: number;
  weeklyHoliday: number; overtime: number; night: number; total: number;
  belowMinWage: boolean; missingOut: number;
}

/** 한 달 근태로 급여 참고액을 계산한다. 시급제만 시간 계산, 월급제는 월급 그대로. */
export function calcPay(staff: Staff, records: Attendance[], month: string, o: PayOpts): PayResult {
  const mine = records.filter((r) => r.staffId === staff.id && r.date.startsWith(month));
  const missingOut = mine.filter((r) => r.inAt && !r.outAt).length;
  const hours = Math.round(mine.reduce((a, r) => a + workedHours(r), 0) * 100) / 100;
  const days = new Set(mine.filter((r) => r.outAt).map((r) => r.date)).size;
  const res: PayResult = { staffId: staff.id, name: staff.name, wageType: staff.wageType, wage: staff.wage, hours, days, base: 0, weeklyHoliday: 0, overtime: 0, night: 0, total: 0, belowMinWage: false, missingOut };
  if (staff.wageType === "월급") { res.base = staff.wage; res.total = staff.wage; return res; }
  res.belowMinWage = staff.wage < o.minWage;
  res.base = Math.round(hours * staff.wage);
  // 주휴수당: 주 15시간 이상 근무한 주마다 (주 근무시간 ÷ 40) × 8시간 × 시급, 최대 8시간분.
  const byWeek = new Map<string, number>();
  for (const r of mine) byWeek.set(weekStart(r.date), (byWeek.get(weekStart(r.date)) ?? 0) + workedHours(r));
  for (const h of byWeek.values()) {
    if (h >= 15) res.weeklyHoliday += Math.round(Math.min(h, 40) / 40 * 8 * staff.wage);
    // 연장 가산(주 40시간 초과분 50%)은 상시 5인 이상 사업장만.
    if (o.fivePlus && h > 40) res.overtime += Math.round((h - 40) * staff.wage * 0.5);
  }
  if (o.fivePlus) res.night = Math.round(mine.reduce((a, r) => a + nightHours(r), 0) * staff.wage * 0.5);
  res.total = res.base + res.weeklyHoliday + res.overtime + res.night;
  return res;
}

// ── 2026년 대한민국 세금·4대보험 참고 계산 ─────────────────────────────
// 법정 요율(2026.1.1~12.31 적용)과 4대사회보험 정보연계센터 모의계산(2026년 기준)의
// 10원 미만 절사 방식을 따른다. 실제 고지액은 신고 보수월액·비과세·부양가족·산재업종요율에
// 따라 달라질 수 있어 참고용으로만 쓴다.
export const RATES_2026 = {
  // 국민연금법 부칙(법률 제20903호): 2026년 9.5% (근로자·사업주 각 4.75%)
  pension: { employee: 0.0475, employer: 0.0475 },
  // 국민건강보험법 시행령 제44조: 7.19% (각 3.595%)
  health: { total: 0.0719, employee: 0.03595, employer: 0.03595, minEmployee: 10080, maxEmployee: 4591740 },
  // 노인장기요양보험법 시행령 제4조: 소득 대비 0.9448% (건강보험료 × 0.9448% / 7.19%, 각 50%)
  longTermCare: { rate: 0.009448, ratio: 0.009448 / 0.0719 },
  // 고용보험: 실업급여 1.8%(각 0.9%) + 고용안정·직업능력개발 0.25%(150명 미만, 사업주만)
  employment: { employee: 0.009, employerUnemployment: 0.009, employerStability: 0.0025 },
  // 고용노동부고시 제2025-91호: 도소매·음식·숙박업 8‰ + 출퇴근재해 0.6‰ (사업주 전액)
  industrialAccident: 0.0086,
} as const;

export type FourInsRates = typeof RATES_2026;

// ── 연도별 요율표 ──────────────────────────────────────────────
// 급여 귀속월(YYYY-MM)의 연도로 그 달에 적용할 요율을 고른다.
// 2026년: 4대보험 요율 확정(위 RATES_2026) · 인적용역 원천징수 3.3%.
// 2027년: 인적용역 원천징수 2.2%(소득세법 제129조, 2027-01-01 시행, 지급일 기준).
//          4대보험 요율은 2026-12-26 기준 고시 전이라 2026년 요율을 참고값으로 계속 쓴다(확정 아님 표시).
export interface YearRates {
  year: number;
  fourIns: FourInsRates;
  fourInsConfirmed: boolean; // 그 해 4대보험 요율이 확정 고시되었는지
  note: string;
}
export const RATES_BY_YEAR: Readonly<Record<string, Omit<YearRates, "year">>> = {
  "2026": { fourIns: RATES_2026, fourInsConfirmed: true, note: "2026년 4대보험 법정 요율" },
  "2027": { fourIns: RATES_2026, fourInsConfirmed: false, note: "2027년 4대보험 요율 고시 전 — 2026년 요율로 참고 계산" },
};

/** 급여 귀속월의 연도에 맞는 4대보험 요율표. 표에 없는 해는 가장 최근 연도 요율을 참고값으로 쓴다. */
export function fourInsRatesFor(month: string): YearRates {
  const y = /^\d{4}/.test(String(month ?? "")) ? String(month).slice(0, 4) : "2026";
  const hit = RATES_BY_YEAR[y];
  if (hit) return { year: Number(y), ...hit };
  return { year: Number(y), fourIns: RATES_2026, fourInsConfirmed: false, note: `${y}년 4대보험 요율 미등록 — 2026년 요율로 참고 계산` };
}

/** 급여명세서·세무 엑셀에 표시할 그 달의 적용 요율 안내(원천징수율 + 4대보험 요율 확정 여부). */
export function payrollYearInfo(month: string): { year: number; withholding: WithholdingRate; fourInsConfirmed: boolean; note: string } {
  const y = fourInsRatesFor(month);
  return { year: y.year, withholding: withholdingRateFor(month), fourInsConfirmed: y.fourInsConfirmed, note: `${y.note} · 인적용역 원천징수 ${withholdingRateFor(month).label}(${withholdingRateFor(month).note})` };
}

// ── 인적용역(사업소득) 원천징수율 — 연도별 ────────────────────────
// 2026년까지 소득세 3% + 지방소득세 0.3% = 3.3%. 2027-01-01부터 소득세 2% + 지방소득세 0.2% = 2.2%로 내려간다.
// 화면·급여 계산은 월(YYYY-MM)을 넣어 그 달에 적용되는 요율을 고른다(3.3% 하드코딩 금지).
export interface WithholdingRate {
  from: string; // 이 날부터 적용(YYYY-MM-DD)
  total: number; // 합계 요율(0.033)
  income: number; // 소득세율(0.03)
  local: number; // 지방소득세율 — 소득세의 10%(0.10)
  label: string; // "3.3%" · "2.2%"
  note: string;
}
export const WITHHOLDING_RATES: readonly WithholdingRate[] = [
  { from: "2026-01-01", total: 0.033, income: 0.03, local: 0.10, label: "3.3%", note: "소득세 3% + 지방소득세 0.3%" },
  { from: "2027-01-01", total: 0.022, income: 0.02, local: 0.10, label: "2.2%", note: "소득세 2% + 지방소득세 0.2%" },
];

/** 그 달(YYYY-MM·YYYY-MM-DD)에 적용되는 인적용역 원천징수율. 2026년 3.3%, 2027-01-01부터 2.2%. */
export function withholdingRateFor(month: string): WithholdingRate {
  const m = String(month ?? "").slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(m)) return WITHHOLDING_RATES[0]; // 월을 모르면 기존 요율(3.3%)로 보수적으로 계산
  let cur = WITHHOLDING_RATES[0];
  for (const r of WITHHOLDING_RATES) if (m >= r.from.slice(0, 7)) cur = r;
  return cur;
}
/** 그 달의 원천징수 요율 표기("3.3%" · "2.2%"). */
export const withholdingLabel = (month: string) => withholdingRateFor(month).label;

/** 화면에 보여 줄 세금·보험 유형 이름. 사업소득은 그 달의 원천징수율(3.3% / 2027년부터 2.2%)을 붙인다. */
export function taxTypeLabel(t: TaxType, month?: string): string {
  if (t === "withholding_33") return `${withholdingLabel(month ?? "")} 사업소득`;
  return TAX_TYPE_LABEL[t];
}

export const TAX_TYPE_LABEL: Record<TaxType, string> = { four_ins: "4대보험", withholding_33: "3.3%", none: "미적용" };
export const TAX_TYPE_OPTIONS: { value: TaxType; label: string }[] = [
  { value: "four_ins", label: "4대보험" },
  { value: "withholding_33", label: "사업소득 원천징수 (2026년 3.3% · 2027년부터 2.2%)" },
  { value: "none", label: "미적용" },
];

/** 기존 직원(taxType 없음)은 4대보험으로 안전하게 본다. */
export function resolveTaxType(s: Pick<Staff, "taxType">): TaxType {
  return s.taxType === "withholding_33" || s.taxType === "none" ? s.taxType : "four_ins";
}

const floor10 = (n: number) => Math.floor((n + 1e-6) / 10) * 10;
const floor1000 = (n: number) => Math.floor((n + 1e-6) / 1000) * 1000;

/** 국민연금 기준소득월액: 1,000원 미만 절사 후 2026년 상·하한 적용(7월 1일부터 상·하한 변경). */
export function pensionBase(gross: number, month: string): number {
  const firstHalf = month <= "2026-06";
  const min = firstHalf ? 400000 : 410000;
  const max = firstHalf ? 6370000 : 6590000;
  return Math.min(Math.max(floor1000(Math.max(0, gross)), min), max);
}

export interface PayTax {
  taxType: TaxType;
  gross: number;
  employee: number; // 근로자 공제 합계(4대보험 또는 사업소득 원천징수)
  employer: number; // 사업주 부담 합계(4대보험 + 산재)
  net: number; // 예상 실수령(세전 − 근로자 공제, 근로소득 소득세 별도)
  totalCost: number; // 실질 인건비(세전 + 사업주 부담)
  pension: number; health: number; longTermCare: number; employment: number;
  employerPension: number; employerHealth: number; employerLongTermCare: number; employerEmployment: number; industrialAccident: number;
  withholdingIncomeTax: number; withholdingLocalTax: number;
}

/** 세전 급여액·직원별 세금·보험 유형·귀속 월로 참고 공제·부담액을 계산한다. 사업소득 원천징수율은 month의 연도 규칙(2026년 3.3% · 2027년부터 2.2%)을 따른다. */
export function calcTaxAndInsurance(taxType: TaxType, gross: number, month: string): PayTax {
  const g = Math.max(0, Math.round(gross));
  const res: PayTax = {
    taxType, gross: g, employee: 0, employer: 0, net: g, totalCost: g,
    pension: 0, health: 0, longTermCare: 0, employment: 0,
    employerPension: 0, employerHealth: 0, employerLongTermCare: 0, employerEmployment: 0, industrialAccident: 0,
    withholdingIncomeTax: 0, withholdingLocalTax: 0,
  };
  if (g <= 0 || taxType === "none") return res;
  if (taxType === "withholding_33") {
    // 소득세 + 지방소득세(소득세의 10%), 각각 10원 미만 절사(국고금관리법 제47조).
    // 요율은 귀속 월로 고른다: 2026년 소득세 3% + 지방소득세 0.3% = 3.3%, 2027-01-01부터 2% + 0.2% = 2.2%.
    const rate = withholdingRateFor(month);
    const income = floor10(g * rate.income);
    const local = floor10(income * rate.local);
    return { ...res, employee: income + local, net: g - income - local, withholdingIncomeTax: income, withholdingLocalTax: local };
  }
  // 4대보험 — 4대사회보험 정보연계센터 2026년 모의계산과 같은 10원 미만 절사.
  // 연도별 요율표(fourInsRatesFor)에서 귀속월의 연도를 골라 쓴다. 2027년 요율은 고시 전이라 2026년 값을 참고로 쓴다.
  const rates = fourInsRatesFor(month).fourIns;
  const base = pensionBase(g, month);
  const pension = floor10(base * rates.pension.employee);
  const employerPension = floor10(base * rates.pension.employer);
  const healthRaw = floor10(g * rates.health.total * 0.5);
  const health = Math.min(Math.max(healthRaw, rates.health.minEmployee), rates.health.maxEmployee);
  const employerHealth = health;
  const longTermCare = floor10(health * rates.longTermCare.ratio);
  const employerLongTermCare = longTermCare;
  const employment = floor10(g * rates.employment.employee);
  const employerEmployment = floor10(g * rates.employment.employerUnemployment) + floor10(g * rates.employment.employerStability);
  const industrialAccident = floor10(g * rates.industrialAccident);
  const employee = pension + health + longTermCare + employment;
  const employer = employerPension + employerHealth + employerLongTermCare + employerEmployment + industrialAccident;
  return { ...res, employee, employer, net: g - employee, totalCost: g + employer, pension, health, longTermCare, employment, employerPension, employerHealth, employerLongTermCare, employerEmployment, industrialAccident };
}

/** 기간 인건비 추정: 근태가 있으면 근태 기준, 없으면 명부 기준(월급 일할 / 시급×스케줄). */
export function estimateLabor(staff: Staff[], records: Attendance[], shifts: Shift[], from: string, to: string, daysInMonthOf: (m: string) => number): { amount: number; estimated: boolean } {
  let amount = 0, estimated = false;
  const days: string[] = [];
  for (let d = new Date(from + "T00:00:00Z"); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) days.push(d.toISOString().slice(0, 10));
  for (const s of staff.filter((x) => x.active)) {
    if (s.wageType === "월급") { for (const d of days) amount += s.wage / daysInMonthOf(d.slice(0, 7)); continue; }
    const att = records.filter((r) => r.staffId === s.id && r.date >= from && r.date <= to && r.outAt);
    if (att.length) { amount += att.reduce((a, r) => a + workedHours(r), 0) * s.wage; continue; }
    const sh = shifts.filter((x) => x.staffId === s.id && x.date >= from && x.date <= to);
    if (sh.length) { estimated = true; amount += sh.reduce((a, x) => a + shiftHours(x), 0) * s.wage; }
  }
  return { amount: Math.round(amount), estimated };
}

/** 그 매장·달의 장부(tx)에 실제 인건비 지출이 있는지(은행 출금의 인건비/급여 포함). */
export const hasLedgerLaborInMonth = (txs: readonly Tx[], storeId: StoreId, month: string) =>
  txs.some((t) => t.storeId === storeId && t.type !== "매출" && t.date.startsWith(month) && (t.category || "").includes("인건비"));

/**
 * 기간 인건비 추정 — 장부에 실제 인건비 지출이 있는 달은 그 달을 건너뛴다(급여 추정치와의 이중 합산 방지).
 * 나머지 달은 estimateLabor 와 같은 방식으로 계산한다.
 */
export function estimateLaborWithLedger(
  txs: readonly Tx[], storeId: StoreId, staff: Staff[], records: Attendance[], shifts: Shift[], from: string, to: string, daysInMonthOf: (m: string) => number,
): { amount: number; estimated: boolean } {
  let amount = 0, estimated = false;
  for (let d = from; d <= to; ) {
    const month = d.slice(0, 7), dim = daysInMonthOf(month);
    const monthEnd = `${month}-${String(dim).padStart(2, "0")}`;
    const segEnd = monthEnd < to ? monthEnd : to;
    if (!hasLedgerLaborInMonth(txs, storeId, month)) {
      const e = estimateLabor(staff, records, shifts, d, segEnd, daysInMonthOf);
      amount += e.amount; if (e.estimated) estimated = true;
    }
    const next = new Date(segEnd + "T00:00:00Z"); next.setUTCDate(next.getUTCDate() + 1);
    d = next.toISOString().slice(0, 10);
  }
  return { amount: Math.round(amount), estimated };
}

export function shiftHours(s: Pick<Shift, "start" | "end">): number {
  const m = (t: string) => { const [h, mi] = t.split(":").map(Number); return h * 60 + (mi || 0); };
  let diff = m(s.end) - m(s.start);
  if (diff <= 0) diff += 1440;
  return Math.round((diff / 60) * 100) / 100;
}

export type Punctuality = "정상" | "지각" | "조퇴" | "결근" | "퇴근 미기록" | "스케줄 없음";
/** 스케줄 대비 근태 판정. 5분까지는 지각으로 보지 않는다. */
export function judge(shift: Shift | undefined, att: Attendance | undefined, isPast: boolean): Punctuality {
  if (!shift) return att ? "스케줄 없음" : "스케줄 없음";
  if (!att || !att.inAt) return isPast ? "결근" : "정상";
  const kst = (iso: string) => { const d = new Date(new Date(iso).getTime() + 9 * H); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
  const m = (t: string) => { const [h, mi] = t.split(":").map(Number); return h * 60 + (mi || 0); };
  if (kst(att.inAt) > m(shift.start) + 5) return "지각";
  if (!att.outAt) return isPast ? "퇴근 미기록" : "정상";
  const end = m(shift.end) <= m(shift.start) ? m(shift.end) + 1440 : m(shift.end);
  let out = kst(att.outAt); if (out < m(shift.start)) out += 1440;
  if (out < end - 5) return "조퇴";
  return "정상";
}

export interface DocAlert { staffId: string; name: string; doc: string; date: string; daysLeft: number }
export function docAlerts(staff: Staff[], today: string, within = 30): DocAlert[] {
  const out: DocAlert[] = [];
  const left = (d: string) => Math.round((new Date(d + "T00:00:00Z").getTime() - new Date(today + "T00:00:00Z").getTime()) / 86400000);
  for (const s of staff.filter((x) => x.active)) {
    for (const [doc, date] of [["보건증", s.healthCertExpiry], ["근로계약", s.contractEnd]] as const) {
      if (!date) continue;
      const n = left(date);
      if (n <= within) out.push({ staffId: s.id, name: s.name, doc, date, daysLeft: n });
    }
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft);
}
