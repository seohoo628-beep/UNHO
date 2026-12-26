// 현장 출퇴근(QR/GPS) 판정과 주휴수당·근태 집계(순수 함수).
// 서버 액션(thPunch)과 화면(근태·급여)이 같은 판정식을 쓰도록 한 곳에 모은다.
import type { Attendance, GpsIssue, Shift } from "./types";
import { distanceM } from "./distance";

const H = 3600 * 1000;
const KST = 9 * H;
/** 지각·조퇴·연장 판정 허용 오차(분). 이 시간 안쪽은 정상으로 본다. */
export const GRACE_MIN = 5;

const round2 = (n: number) => Math.round(n * 100) / 100;
const pad2 = (n: number) => String(n).padStart(2, "0");
/** YYYY-MM-DD 에 일수를 더한 날짜(UTC 기준 날짜 연산). */
export function addDaysStr(date: string, days: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
const hmMinutes = (t: string) => {
  const [h, mi] = t.split(":").map(Number);
  return h * 60 + (mi || 0);
};
const kstMinutes = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + KST);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
const minsLabel = (n: number) => (n >= 60 ? `${Math.floor(n / 60)}시간${n % 60 ? ` ${n % 60}분` : ""}` : `${n}분`);

/** 주의 시작(월요일) 날짜. */
export function weekStart(date: string): string {
  const d = new Date(date + "T00:00:00Z");
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

export function shiftHours(s: Pick<Shift, "start" | "end">): number {
  let diff = hmMinutes(s.end) - hmMinutes(s.start);
  if (diff <= 0) diff += 1440;
  return round2(diff / 60);
}

/** 근로기준법 제54조 참고: 근무 시간이 4시간 이상이면 30분, 8시간 이상이면 1시간 휴게. */
export function statutoryRestMin(spanMin: number): number {
  const h = spanMin / 60;
  return h >= 8 ? 60 : h >= 4 ? 30 : 0;
}

/** 실제 근무 사이의 휴게시간(분). 근무표에 휴게가 적혀 있으면 그 값을, 없으면 법정 기준 참고값을 뺀다. */
export function restMinutes(a: Pick<Attendance, "inAt" | "outAt">, breakMin?: number): number {
  if (!a.inAt || !a.outAt) return 0;
  const span = (new Date(a.outAt).getTime() - new Date(a.inAt).getTime()) / 60000;
  if (!(span > 0)) return 0;
  if (breakMin != null && breakMin >= 0) return Math.min(breakMin, span);
  return statutoryRestMin(span);
}

/** 실근무 시간(시간 단위, 휴게 제외). */
export function workedHours(a: Pick<Attendance, "inAt" | "outAt">, breakMin?: number): number {
  if (!a.inAt || !a.outAt) return 0;
  const raw = (new Date(a.outAt).getTime() - new Date(a.inAt).getTime()) / H;
  if (!(raw > 0)) return 0;
  const rest = restMinutes(a, breakMin) / 60;
  return round2(Math.max(0, raw - rest));
}

/** 근무표 하루의 소정근로시간(시간 단위, 휴게 제외). */
export function shiftNetHours(s: Pick<Shift, "start" | "end" | "breakMin">): number {
  let diff = hmMinutes(s.end) - hmMinutes(s.start);
  if (diff <= 0) diff += 1440;
  const rest = s.breakMin != null && s.breakMin >= 0 ? Math.min(s.breakMin, diff) : statutoryRestMin(diff);
  return round2((diff - rest) / 60);
}

export type Punctuality = "정상" | "지각" | "조퇴" | "결근" | "퇴근 미기록" | "스케줄 없음";
/** 스케줄 대비 근태 판정. 5분까지는 지각으로 보지 않는다. */
export function judge(shift: Shift | undefined, att: Attendance | undefined, isPast: boolean): Punctuality {
  if (!shift) return "스케줄 없음";
  if (!att || !att.inAt) return isPast ? "결근" : "정상";
  const start = hmMinutes(shift.start);
  const inMin = kstMinutes(att.inAt);
  if (inMin > start + GRACE_MIN) return "지각";
  if (!att.outAt) return isPast ? "퇴근 미기록" : "정상";
  const end = hmMinutes(shift.end) <= start ? hmMinutes(shift.end) + 1440 : hmMinutes(shift.end);
  let out = kstMinutes(att.outAt);
  if (out < start) out += 1440;
  if (out < end - GRACE_MIN) return "조퇴";
  return "정상";
}

export interface AttMetrics {
  status: Punctuality;
  lateMin: number; // 지각(허용 5분을 넘은 분)
  earlyMin: number; // 조퇴(허용 5분을 넘은 분)
  overtimeMin: number; // 근무표 종료 시각을 넘긴 연장근무(분)
  breakMin: number; // 뺀 휴게시간(분)
  spanMin: number; // 출퇴근 사이 전체(분)
  workedHours: number; // 휴게를 뺀 실근무 시간
  scheduledHours: number; // 근무표 소정근로시간(휴게 제외, 근무표 없으면 0)
}

/** 한 건의 출퇴근 기록에서 지각·조퇴·연장·휴게·실근무를 계산한다. */
export function attendanceMetrics(shift: Shift | undefined, att: Attendance | undefined, isPast: boolean): AttMetrics {
  const status = judge(shift, att, isPast);
  const span = att?.inAt && att?.outAt ? Math.max(0, Math.round((new Date(att.outAt).getTime() - new Date(att.inAt).getTime()) / 60000)) : 0;
  const breakMin = att ? restMinutes(att, shift?.breakMin) : 0;
  const out: AttMetrics = {
    status,
    lateMin: 0, earlyMin: 0, overtimeMin: 0, breakMin,
    spanMin: span, workedHours: att ? workedHours(att, shift?.breakMin) : 0,
    scheduledHours: shift ? shiftNetHours(shift) : 0,
  };
  if (!shift || !att?.inAt) return out;
  const start = hmMinutes(shift.start);
  const end = hmMinutes(shift.end) <= start ? hmMinutes(shift.end) + 1440 : hmMinutes(shift.end);
  const inMin = kstMinutes(att.inAt);
  if (inMin > start + GRACE_MIN) out.lateMin = inMin - start;
  if (att.outAt) {
    let o = kstMinutes(att.outAt);
    if (o < start) o += 1440;
    if (o < end - GRACE_MIN) out.earlyMin = end - o;
    if (o > end + GRACE_MIN) out.overtimeMin = o - end; // 5분 허용치 안쪽 연장은 올리지 않는다
  }
  return out;
}

// ── GPS 반경 판정 ────────────────────────────────────────────────────
export interface GeoPoint { lat: number; lng: number; accuracy?: number }
export interface GeoStore { lat?: number | null; lng?: number | null; radiusM?: number | null }
export interface GpsVerdict { ok: boolean; dist?: number; acc?: number; limitM?: number; hasLocation: boolean; reason?: "no_location" | "no_position" | "outside" }

/** 브라우저가 준 좌표가 유효한지. 범위를 벗어나거나 숫자가 아니면 없는 것으로 본다(위치를 지어내지 않는다). */
export function validPoint(lat?: number | null, lng?: number | null, accuracy?: number | null): GeoPoint | null {
  if (lat == null || lng == null) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const acc = Number.isFinite(accuracy as number) && (accuracy as number) >= 0 ? Number(accuracy) : 0;
  return { lat: Number(lat), lng: Number(lng), accuracy: acc };
}

/** 매장 좌표와 현재 위치의 거리로 반경 안인지 판정. 위치 오차는 최대 50m 까지만 허용 폭에 더한다. */
export function gpsVerdict(store: GeoStore, pos: GeoPoint | null): GpsVerdict {
  const hasLocation = store.lat != null && store.lng != null && Number.isFinite(store.lat) && Number.isFinite(store.lng);
  if (!hasLocation) return { ok: false, hasLocation: false, reason: "no_location" };
  if (!pos) return { ok: false, hasLocation: true, reason: "no_position" };
  const dist = distanceM(Number(store.lat), Number(store.lng), pos.lat, pos.lng);
  const acc = Math.max(0, Math.min(pos.accuracy ?? 0, 50));
  const limit = (store.radiusM || 100) + acc;
  return { ok: dist <= limit, dist, acc: Math.round(pos.accuracy ?? 0), limitM: Math.round(limit), hasLocation: true, reason: dist <= limit ? undefined : "outside" };
}

// ── 출퇴근 판정(서버 thPunch 와 같은 식) ────────────────────────────────
export type QrKind = "rolling" | "card" | "none";
export interface PunchVerdictInput {
  qrRequired?: boolean;
  hasLocation: boolean;
  pos: GeoPoint | null;
  store?: GeoStore;
  qrKind: QrKind;
}
export interface PunchVerdict {
  gpsOk: boolean;
  dist?: number;
  verify: Attendance["verify"];
  allowed: boolean;
  error?: string;
}

/**
 * 출퇴근 기록을 받을지, 검증 수준을 무엇으로 남길지 정한다.
 * - 30초마다 바뀌는 롤링 QR은 카운터 앞에 있다는 증거라 QR만으로도 검증됨.
 * - 인쇄해 붙여 두는 고정 QR 카드는 사진으로도 찍을 수 있어, 매장 위치가 등록돼 있으면 GPS 반경 안일 때만 검증됨(아니면 부분 검증).
 * - GPS가 거부·미지원이어도 QR이 있으면 부분 검증으로 기록하고 사유를 남긴다.
 * - GPS도 QR도 없으면 받지 않는다.
 */
export function punchVerdict(i: PunchVerdictInput): PunchVerdict {
  const geo = gpsVerdict(i.store ?? {}, i.pos);
  const gpsOk = geo.hasLocation && geo.ok;
  const dist = geo.dist;
  const rolling = i.qrKind === "rolling";
  const card = i.qrKind === "card";
  const locOk = !i.hasLocation || gpsOk;
  const verified = i.qrRequired ? (rolling || card) && locOk : gpsOk || rolling || (card && locOk);
  const allowed = gpsOk || rolling || card;
  if (allowed) return { gpsOk, dist, verify: verified ? "검증됨" : "부분 검증", allowed: true };
  const error = !i.hasLocation
    ? "매장 위치가 아직 등록되지 않았습니다. 대표에게 설정의 매장 위치 등록을 요청하거나 매장 QR로 출근해 주세요."
    : !i.pos
      ? "현재 위치를 확인하지 못했습니다. 휴대폰 위치 권한을 허용하거나 매장 QR(카운터 화면 QR·고정 QR 카드)을 찍어 다시 시도해 주세요."
      : `매장 반경 밖입니다${dist != null ? ` (약 ${dist}m)` : ""}. 매장에서 다시 시도하거나 매장 QR로 출근해 주세요.`;
  return { gpsOk, dist, verify: "부분 검증", allowed: false, error };
}

export const GPS_ISSUE_LABEL: Record<GpsIssue, string> = {
  denied: "위치 권한을 거부함",
  unavailable: "기기 위치를 확인할 수 없음",
  timeout: "위치 확인 시간 초과",
  unsupported: "기기에서 위치 기능을 지원하지 않음",
  outside: "매장 반경 밖 (QR로 확인)",
};
export const GPS_ISSUE_OPTIONS: { value: GpsIssue; label: string }[] = (Object.keys(GPS_ISSUE_LABEL) as GpsIssue[]).map((value) => ({ value, label: GPS_ISSUE_LABEL[value] }));
export function sanitizeGpsIssue(v: unknown): GpsIssue | undefined {
  return typeof v === "string" && v in GPS_ISSUE_LABEL ? (v as GpsIssue) : undefined;
}
export function sanitizeGpsNote(v: unknown): string | undefined {
  const s = typeof v === "string" ? v.trim().slice(0, 120) : "";
  return s || undefined;
}

/** 직원(staff) 역할에는 본인 출퇴근 기록만 돌려주기 위한 판별. memberId 가 있으면 그것으로, 오래된 기록은 이름으로 가린다. */
export function isOwnAttendance(r: Pick<Attendance, "memberId" | "staffId" | "staffName">, who: { memberId?: string; name: string }): boolean {
  if (who.memberId) {
    if (r.memberId) return r.memberId === who.memberId;
    if (r.staffId === `user-${who.memberId}`) return true;
  }
  return !!who.name && r.staffName === who.name;
}

// ── 주차별(월~일) 근태 집계와 주휴수당 ─────────────────────────────────
export interface WeekRow {
  date: string; // YYYY-MM-DD
  dow: number; // 0=월 … 6=일
  shift?: Shift;
  att?: Attendance;
  status: Punctuality;
  absent: boolean;
  lateMin: number;
  earlyMin: number;
  overtimeMin: number;
  breakMin: number;
  workedHours: number;
  scheduledHours: number;
}
export type WeekBasis = "schedule" | "actual" | "none";
export interface WeekSummary {
  weekStart: string; // 월요일
  weekEnd: string; // 일요일
  rows: WeekRow[];
  scheduledDays: number; // 근무표에 있는 날
  attendedDays: number; // 출근한 날
  absentDays: number; // 근무표가 있는데 출근 기록이 없는 지난 날(결근)
  lateCount: number;
  earlyCount: number;
  scheduledHours: number; // 소정근로시간 합(근무표, 휴게 제외)
  workedHours: number; // 실근무 시간 합(휴게 제외)
  overtimeHours: number; // 근무표 종료를 넘긴 연장근무 합
  breakHours: number; // 뺀 휴게시간 합
  basis: WeekBasis; // 판정 기준: 근무표 / 실근무 / 기록 없음
  regularHours: number; // 15시간 판정에 쓴 소정근로시간(근무표가 없으면 실근무)
  over15: boolean; // 주 15시간 이상
  perfect: boolean; // 개근(결근 없음)
  eligible: boolean; // 주휴수당 대상
  holidayHours: number; // 주휴시간(최대 8시간)
  holidayPay: number; // 주휴수당(원)
  final: boolean; // 주가 끝났는지(일요일이 오늘보다 이전)
  reason: string; // 판정 사유(화면 표시용)
}

export interface WeekOpts { wage: number; today?: string }

/**
 * 한 주(월~일)의 근무표·출퇴근 기록으로 소정근로시간·개근·주휴수당을 판정한다.
 * - 근무표가 있으면: 소정근로시간 = 근무표 하루 합(휴게 제외), 개근 = 근무표가 있는 지난 날에 결근이 없음.
 * - 근무표가 없으면: 실근무 시간으로 15시간 이상만 본다(기존 계산 방식과 호환).
 * - 주휴수당 = (주 소정근로시간 ÷ 40) × 8 × 시급 (40시간을 넘으면 40시간 기준, 최대 8시간분).
 */
export function weeklySummary(staffId: string, ws: string, shifts: Shift[], records: Attendance[], o: WeekOpts): WeekSummary {
  const today = o.today;
  const days = Array.from({ length: 7 }, (_, i) => addDaysStr(ws, i));
  const rows: WeekRow[] = days.map((date, dow) => {
    const shift = shifts.find((s) => s.staffId === staffId && s.date === date);
    const atts = records.filter((r) => r.staffId === staffId && r.date === date).sort((a, b) => (a.inAt ?? "").localeCompare(b.inAt ?? ""));
    const first = atts.find((a) => a.inAt);
    // 같은 날 기록이 여러 건이면 가장 이른 출근·가장 늦은 퇴근(모두 닫힌 경우)으로 묶는다.
    const allClosed = atts.length > 0 && atts.every((a) => !!a.outAt);
    const merged: Attendance | undefined = first ? { ...first, outAt: allClosed ? atts[atts.length - 1].outAt : undefined } : undefined;
    const isPast = today ? date < today : true;
    const metrics = attendanceMetrics(shift, merged, isPast);
    const absent = !!shift && !first && isPast;
    const worked = atts.reduce((a, r) => a + workedHours(r, shift?.breakMin), 0);
    return {
      date, dow, shift, att: merged, status: metrics.status, absent,
      lateMin: metrics.lateMin, earlyMin: metrics.earlyMin, overtimeMin: metrics.overtimeMin, breakMin: metrics.breakMin,
      workedHours: round2(worked), scheduledHours: metrics.scheduledHours,
    };
  });
  const scheduledDays = rows.filter((r) => r.shift).length;
  const attendedDays = rows.filter((r) => r.att).length;
  const absentDays = rows.filter((r) => r.absent).length;
  const scheduledHours = round2(rows.reduce((a, r) => a + r.scheduledHours, 0));
  const worked = round2(rows.reduce((a, r) => a + r.workedHours, 0));
  const overtimeHours = round2(rows.reduce((a, r) => a + r.overtimeMin, 0) / 60);
  const breakHours = round2(rows.reduce((a, r) => a + r.breakMin, 0) / 60);
  const basis: WeekBasis = scheduledDays > 0 ? "schedule" : worked > 0 ? "actual" : "none";
  const regularHours = basis === "schedule" ? scheduledHours : worked;
  const over15 = regularHours >= 15;
  const perfect = basis === "schedule" ? absentDays === 0 : true;
  const eligible = over15 && perfect && o.wage > 0;
  const capped = Math.min(regularHours, 40);
  const holidayHours = eligible ? round2((capped / 40) * 8) : 0;
  const holidayPay = eligible ? Math.round((capped / 40) * 8 * o.wage) : 0;
  const weekEnd = days[6];
  const final = today ? weekEnd < today : true;
  let reason: string;
  if (basis === "none") reason = "근무 기록 없음";
  else if (!over15) reason = `${basis === "schedule" ? "소정" : "실근무"} ${regularHours}시간 · 15시간 미만`;
  else if (!perfect) reason = `결근 ${absentDays}일 · 개근 아님`;
  else reason = basis === "schedule" ? `개근 · 소정 ${regularHours}시간` : `근무표 없음 · 실근무 ${regularHours}시간 기준`;
  if (basis !== "none" && !final) reason += " · 진행 중(예상)";
  return {
    weekStart: ws, weekEnd, rows,
    scheduledDays, attendedDays, absentDays,
    lateCount: rows.filter((r) => r.lateMin > 0).length,
    earlyCount: rows.filter((r) => r.earlyMin > 0).length,
    scheduledHours, workedHours: worked, overtimeHours, breakHours,
    basis, regularHours, over15, perfect, eligible, holidayHours, holidayPay, final, reason,
  };
}

/** 한 달(YYYY-MM)의 주휴수당 귀속 주차 — 일요일(주 종료일)이 그 달에 있는 주의 월요일 목록(월~일 주차). */
export function weeksOfMonth(month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lastDate = `${month}-${pad2(lastDay)}`;
  const out: string[] = [];
  let ws = weekStart(`${month}-01`);
  for (let guard = 0; guard < 8; guard++) {
    const we = addDaysStr(ws, 6);
    if (we.slice(0, 7) === month) out.push(ws);
    if (ws > lastDate) break;
    ws = addDaysStr(ws, 7);
  }
  return out;
}

export function minutesText(n: number): string { return minsLabel(Math.max(0, Math.round(n))); }
