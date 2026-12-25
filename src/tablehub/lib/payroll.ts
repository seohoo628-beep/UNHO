// 근태 집계와 급여 참고 계산(순수 함수). 실제 지급 판단은 대표가 한다.
import type { Attendance, Shift, Staff, StoreId, Tx } from "./types";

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
