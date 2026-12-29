// 출퇴근 체크(QR/GPS) → 급여·주휴수당 자동 연결 (2026-12-26 PR-C).
// GPS 반경 판정·QR(롤링/고정 카드) 검증 수준, 지각·조퇴·연장·휴게 계산, 주차별(월~일) 15시간·개근 판정, 권한 가드.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  attendanceMetrics, gpsVerdict, isOwnAttendance, punchVerdict, sanitizeGpsIssue, sanitizeGpsNote,
  shiftNetHours, validPoint, weekStart, weeklySummary, weeksOfMonth, workedHours,
} from "../src/tablehub/lib/attendance";
import { calcPay, shiftHours } from "../src/tablehub/lib/payroll";
import { isCardToken, makeCardToken, makeQrToken, verifyCardToken, verifyQrToken } from "../src/tablehub/lib/geo";
import { canOf } from "../src/tablehub/lib/types";
import type { Attendance, Shift, Staff } from "../src/tablehub/lib/types";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const kst = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+09:00`).toISOString();
const staffHourly: Staff = { id: "s1", kind: "staff", storeId: "black", name: "김직원", role: "홀", wageType: "시급", wage: 11000, active: true };
const mkShift = (date: string, start = "17:00", end = "23:00", staffId = "s1"): Shift => ({ id: `sh-${date}`, kind: "shift", storeId: "black", staffId, date, start, end });
const mkAtt = (date: string, inT = "17:00", outT = "23:00", staffId = "s1"): Attendance => ({
  id: `at-${date}`, kind: "attendance", storeId: "black", staffId, staffName: "김직원", date,
  inAt: inT ? kst(date, inT) : undefined, outAt: outT ? kst(date, outT) : undefined, verify: "검증됨",
});

test("GPS 반경 검증: 거리·위치 오차 허용(최대 50m)·잘못된 좌표 거부", () => {
  const store = { lat: 37.5665, lng: 126.978, radiusM: 100 };
  assert.equal(gpsVerdict(store, { lat: 37.5665, lng: 126.978, accuracy: 10 }).ok, true);
  // 위도 약 0.001도 ≈ 111m
  const far = gpsVerdict(store, { lat: 37.5675, lng: 126.978, accuracy: 0 });
  assert.equal(far.ok, false); assert.equal(far.reason, "outside"); assert.ok((far.dist ?? 0) > 100 && (far.dist ?? 0) < 120);
  // 위치 오차 20m 를 허용 폭에 더해 반경 100 + 20 = 120 안이면 통과
  assert.equal(gpsVerdict(store, { lat: 37.5675, lng: 126.978, accuracy: 20 }).ok, true);
  // 오차가 아무리 커도 허용 폭은 50m 까지: 반경 50 + 50 = 100 < 111 → 반경 밖
  assert.equal(gpsVerdict({ ...store, radiusM: 50 }, { lat: 37.5675, lng: 126.978, accuracy: 500 }).ok, false);
  // 매장 위치 미등록
  assert.equal(gpsVerdict({ lat: null, lng: null }, { lat: 37.5, lng: 127 }).reason, "no_location");
  // 브라우저 좌표가 없거나 범위 밖·NaN 이면 위치 없음으로 본다(지어내지 않는다)
  assert.equal(validPoint(undefined, undefined, undefined), null);
  assert.equal(validPoint(91, 127, 5), null);
  assert.equal(validPoint(37.5, 181, 5), null);
  assert.equal(validPoint(Number.NaN, 127, 5), null);
  assert.deepEqual(validPoint(37.5, 127, -3), { lat: 37.5, lng: 127, accuracy: 0 });
});

test("출퇴근 판정: GPS·롤링 QR·고정 QR 카드의 검증 수준과 차단 사유", () => {
  const store = { lat: 37.5665, lng: 126.978, radiusM: 100 };
  const inside = { lat: 37.5665, lng: 126.978, accuracy: 10 };
  const outside = { lat: 37.5675, lng: 126.978, accuracy: 0 };
  // 반경 안 + QR 없음 → 검증됨
  assert.deepEqual(pick(punchVerdict({ hasLocation: true, pos: inside, store, qrKind: "none" })), { allowed: true, verify: "검증됨", gpsOk: true });
  // 위치 확인 불가 + QR 없음 → 차단(사유 문구)
  const denied = punchVerdict({ hasLocation: true, pos: null, store, qrKind: "none" });
  assert.equal(denied.allowed, false); assert.ok(denied.error?.includes("위치"));
  // 반경 밖 + QR 없음 → 차단, 거리 안내
  const out = punchVerdict({ hasLocation: true, pos: outside, store, qrKind: "none" });
  assert.equal(out.allowed, false); assert.ok(out.error?.includes("반경 밖")); assert.ok(out.error?.includes("m)"));
  // 위치 권한 거부 + 30초 롤링 QR → QR만으로 검증됨(카운터 앞 증거)
  assert.equal(punchVerdict({ hasLocation: true, pos: null, store, qrKind: "rolling" }).verify, "검증됨");
  // QR 필수 매장에서 위치 없이 롤링 QR → 허용하되 부분 검증
  const req = punchVerdict({ qrRequired: true, hasLocation: true, pos: null, store, qrKind: "rolling" });
  assert.equal(req.allowed, true); assert.equal(req.verify, "부분 검증");
  // 고정 QR 카드: 사진으로 찍을 수 있어 GPS 반경 안일 때만 검증됨, 위치 확인 불가면 부분 검증(사유 기록)
  const cardOnly = punchVerdict({ hasLocation: true, pos: null, store, qrKind: "card" });
  assert.equal(cardOnly.allowed, true); assert.equal(cardOnly.verify, "부분 검증");
  assert.equal(punchVerdict({ qrRequired: true, hasLocation: true, pos: null, store, qrKind: "card" }).verify, "부분 검증");
  assert.equal(punchVerdict({ hasLocation: true, pos: outside, store, qrKind: "card" }).verify, "부분 검증");
  assert.equal(punchVerdict({ hasLocation: true, pos: inside, store, qrKind: "card" }).verify, "검증됨");
  // 매장 위치가 아직 없는 매장은 고정 QR 카드만으로 검증
  assert.equal(punchVerdict({ qrRequired: true, hasLocation: false, pos: null, store: {}, qrKind: "card" }).verify, "검증됨");
  assert.equal(punchVerdict({ hasLocation: false, pos: null, store: {}, qrKind: "none" }).allowed, false);
  // 사유는 정해진 값만 저장
  assert.equal(sanitizeGpsIssue("denied"), "denied");
  assert.equal(sanitizeGpsIssue("hacked"), undefined);
  assert.equal(sanitizeGpsNote("  매장 안쪽  "), "매장 안쪽");
  assert.equal(sanitizeGpsNote("x".repeat(300))?.length, 120);
  assert.equal(sanitizeGpsNote("   "), undefined);
});
function pick(v: { allowed: boolean; verify: string; gpsOk: boolean }) { return { allowed: v.allowed, verify: v.verify, gpsOk: v.gpsOk }; }

test("매장 고정 QR 카드 토큰: 서명·매장·재발급(nonce) 검증, 롤링 토큰과 형식 분리", () => {
  const secret = "qr-secret";
  const t = makeCardToken(secret, "black", "nonce-1");
  assert.equal(isCardToken(t), true);
  assert.equal(verifyCardToken(secret, "black", t, "nonce-1"), true);
  assert.equal(verifyCardToken(secret, "black", t, "nonce-2"), false); // 재발급하면 예전 카드 무효
  assert.equal(verifyCardToken(secret, "daewoon", t, "nonce-1"), false); // 다른 매장
  assert.equal(verifyCardToken("other-secret", "black", t, "nonce-1"), false);
  assert.equal(verifyCardToken(secret, "black", t.slice(0, -1) + (t.endsWith("0") ? "1" : "0"), "nonce-1"), false);
  assert.equal(isCardToken(makeQrToken(secret, "black", 1_800_000_000_000)), false);
  // 30초 롤링 QR 검증기는 고정 카드 토큰을 통과시키지 않는다
  assert.equal(verifyQrToken(secret, "black", t, 1_800_000_000_000), false);
  // 같은 고정 카드는 시간이 지나도(30초 창과 무관) 유효하다
  assert.equal(verifyCardToken(secret, "black", t, "nonce-1"), true);
});

test("지각·조퇴·연장·휴게 자동 계산", () => {
  const sh = mkShift("2026-12-07");
  assert.equal(shiftHours(sh), 6);
  assert.equal(shiftNetHours(sh), 5.5); // 6시간 − 법정 휴게 30분
  assert.equal(shiftNetHours({ ...sh, breakMin: 0 }), 6); // 근무표에 휴게 0분이 적혀 있으면 그 값
  assert.equal(shiftNetHours({ start: "09:00", end: "18:00" }), 8); // 9시간 − 1시간
  assert.equal(workedHours(mkAtt("2026-12-07", "10:00", "19:00")), 8);
  assert.equal(workedHours(mkAtt("2026-12-07", "17:00", "23:30")), 6); // 6.5시간 − 30분

  // 12분 지각, 40분 연장
  const late = attendanceMetrics(sh, mkAtt("2026-12-07", "17:12", "23:40"), true);
  assert.equal(late.status, "지각"); assert.equal(late.lateMin, 12); assert.equal(late.earlyMin, 0); assert.equal(late.overtimeMin, 40);
  assert.equal(late.breakMin, 30); assert.equal(late.workedHours, 5.97); assert.equal(late.scheduledHours, 5.5);
  // 30분 조퇴
  const early = attendanceMetrics(sh, mkAtt("2026-12-07", "17:00", "22:30"), true);
  assert.equal(early.status, "조퇴"); assert.equal(early.earlyMin, 30); assert.equal(early.overtimeMin, 0);
  // 5분 허용 오차 안쪽은 정상
  const grace = attendanceMetrics(sh, mkAtt("2026-12-07", "17:05", "23:04"), true);
  assert.equal(grace.status, "정상"); assert.equal(grace.lateMin, 0); assert.equal(grace.earlyMin, 0); assert.equal(grace.overtimeMin, 0);
  // 퇴근 미기록
  assert.equal(attendanceMetrics(sh, mkAtt("2026-12-07", "17:00", ""), true).status, "퇴근 미기록");
  // 근무표 없음 → 연장 계산 없음, 실근무만
  const noShift = attendanceMetrics(undefined, mkAtt("2026-12-07", "17:00", "23:00"), true);
  assert.equal(noShift.status, "스케줄 없음"); assert.equal(noShift.overtimeMin, 0); assert.equal(noShift.workedHours, 5.5);
  // 자정 넘는 근무(22:00–02:00): 종료 시각을 다음 날로 보고 연장 계산
  const nightShift = mkShift("2026-12-07", "22:00", "02:00");
  const night = attendanceMetrics(nightShift, mkAtt("2026-12-08", "02:20", ""), false);
  assert.equal(night.status, "정상");
});

test("주휴수당: 주차별(월~일) 소정근로 15시간 이상 + 개근", () => {
  const ws = weekStart("2026-12-10");
  assert.equal(ws, "2026-12-07");
  const days = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
  const shifts = days.map((d) => mkShift(d)); // 월~금 17:00–23:00, 하루 소정 5.5h → 주 27.5h
  const atts = days.map((d) => mkAtt(d));
  const full = weeklySummary("s1", ws, shifts, atts, { wage: 11000, today: "2026-12-14" });
  assert.equal(full.basis, "schedule"); assert.equal(full.regularHours, 27.5); assert.equal(full.over15, true);
  assert.equal(full.perfect, true); assert.equal(full.eligible, true);
  assert.equal(full.holidayHours, 5.5); // 27.5 ÷ 40 × 8
  assert.equal(full.holidayPay, Math.round((27.5 / 40) * 8 * 11000)); // 60,500
  assert.equal(full.final, true);
  assert.equal(full.weekEnd, "2026-12-13");

  // 하루 결근 → 개근 아님 → 주휴수당 0
  const absent = weeklySummary("s1", ws, shifts, atts.filter((a) => a.date !== "2026-12-09"), { wage: 11000, today: "2026-12-14" });
  assert.equal(absent.absentDays, 1); assert.equal(absent.perfect, false); assert.equal(absent.over15, true);
  assert.equal(absent.eligible, false); assert.equal(absent.holidayPay, 0);
  assert.equal(absent.rows[2].status, "결근"); assert.equal(absent.rows[2].absent, true);

  // 주 15시간 미만(5.5h × 2 = 11h) → 대상 아님
  const short = weeklySummary("s1", ws, shifts.slice(0, 2), atts.slice(0, 2), { wage: 11000, today: "2026-12-14" });
  assert.equal(short.regularHours, 11); assert.equal(short.over15, false); assert.equal(short.eligible, false); assert.equal(short.holidayPay, 0);
  // 딱 15시간(5.5h × 3 = 16.5h)은 대상
  const over = weeklySummary("s1", ws, shifts.slice(0, 3), atts.slice(0, 3), { wage: 11000, today: "2026-12-14" });
  assert.equal(over.regularHours, 16.5); assert.equal(over.eligible, true);
  assert.equal(over.holidayPay, Math.round((16.5 / 40) * 8 * 11000));

  // 주 40시간 초과 → 40시간 기준(최대 8시간분)으로 캡
  const longDays = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"];
  const longShifts = longDays.map((d) => mkShift(d, "09:00", "18:00")); // 하루 소정 8h × 7 = 56h
  const long = weeklySummary("s1", ws, longShifts, longDays.map((d) => mkAtt(d, "09:00", "18:00")), { wage: 10000, today: "2026-12-14" });
  assert.equal(long.regularHours, 56); assert.equal(long.holidayHours, 8); assert.equal(long.holidayPay, 80000);

  // 근무표가 없으면 실근무 시간으로 15시간 이상만 본다(기존 계산 호환)
  const noSchedule = weeklySummary("s1", ws, [], ["2026-12-07", "2026-12-08", "2026-12-09"].map((d) => mkAtt(d, "10:00", "16:00")), { wage: 11000, today: "2026-12-14" });
  assert.equal(noSchedule.basis, "actual"); assert.equal(noSchedule.regularHours, 16.5); assert.equal(noSchedule.eligible, true);
  assert.equal(noSchedule.holidayPay, Math.round((16.5 / 40) * 8 * 11000));

  // 진행 중인 주(오늘 12/24): 오늘·미래의 근무표는 결근으로 보지 않고 예상으로 계산
  const inProgressShifts = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25"].map((d) => mkShift(d));
  const inProgress = weeklySummary("s1", "2026-12-21", inProgressShifts, ["2026-12-21", "2026-12-22", "2026-12-23"].map((d) => mkAtt(d)), { wage: 11000, today: "2026-12-24" });
  assert.equal(inProgress.absentDays, 0); assert.equal(inProgress.eligible, true); assert.equal(inProgress.final, false); assert.ok(inProgress.reason.includes("진행 중"));
  // 그런데 어제(12/23)까지 중 하루가 비면 결근
  const missed = weeklySummary("s1", "2026-12-21", inProgressShifts, ["2026-12-21", "2026-12-23"].map((d) => mkAtt(d)), { wage: 11000, today: "2026-12-24" });
  assert.equal(missed.absentDays, 1); assert.equal(missed.eligible, false);
});

test("월 귀속: 일요일이 그 달에 있는 주가 그 달 주휴수당, 월급제·대표는 기존 기준 유지", () => {
  assert.deepEqual(weeksOfMonth("2026-12"), ["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"]);
  assert.deepEqual(weeksOfMonth("2027-01"), ["2026-12-28", "2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25"]);

  // 2026-12-07 주(월~금 5.5h × 5 = 27.5h) 개근
  const days = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
  const shifts = days.map((d) => mkShift(d));
  const atts = days.map((d) => mkAtt(d));
  const p = calcPay(staffHourly, atts, "2026-12", { minWage: 10320, fivePlus: false, shifts, today: "2026-12-26" });
  assert.equal(p.hours, 27.5); assert.equal(p.base, Math.round(27.5 * 11000));
  assert.equal(p.weeklyHoliday, Math.round((27.5 / 40) * 8 * 11000));
  assert.equal(p.weeks.length, 4); assert.equal(p.weeks[1].weekStart, "2026-12-07"); assert.equal(p.weeks[1].eligible, true);
  assert.equal(p.total, p.base + p.weeklyHoliday);
  assert.equal(p.lateCount, 0); assert.equal(p.earlyCount, 0); assert.equal(p.overtimeHours, 0);

  // 하루 결근하면 그 주 주휴수당이 빠진다
  const absent = calcPay(staffHourly, atts.filter((a) => a.date !== "2026-12-10"), "2026-12", { minWage: 10320, fivePlus: false, shifts, today: "2026-12-26" });
  assert.equal(absent.weeklyHoliday, 0);
  assert.equal(absent.hours, 22);

  // 월 경계: 11/30(월)이 포함된 주는 12월에 귀속, 12/28(월) 주는 다음 해 1월에 귀속
  const boundaryShifts = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"].map((d) => mkShift(d));
  const boundaryAtts = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"].map((d) => mkAtt(d));
  const dec = calcPay(staffHourly, boundaryAtts, "2026-12", { minWage: 10320, fivePlus: false, shifts: boundaryShifts, today: "2027-01-10" });
  const jan = calcPay(staffHourly, boundaryAtts, "2027-01", { minWage: 10320, fivePlus: false, shifts: boundaryShifts, today: "2027-01-10" });
  assert.equal(dec.weeks[0].weekStart, "2026-11-30"); assert.equal(dec.weeks[0].eligible, true);
  assert.equal(dec.weeks.filter((w) => w.weekStart === "2026-12-28").length, 0);
  assert.equal(jan.weeks[0].weekStart, "2026-12-28"); assert.equal(jan.weeks[0].eligible, true);
  assert.equal(jan.weeklyHoliday, Math.round((22 / 40) * 8 * 11000));

  // 월급제(대표·정규직)는 근태·근무표와 관계없이 월급 그대로
  const monthly: Staff = { ...staffHourly, id: "s2", name: "대표", wageType: "월급", wage: 5000000 };
  const m = calcPay(monthly, atts, "2026-12", { minWage: 10320, fivePlus: false, shifts, today: "2026-12-26" });
  assert.equal(m.base, 5000000); assert.equal(m.total, 5000000); assert.equal(m.weeklyHoliday, 0); assert.deepEqual(m.weeks, []);
});

test("권한 가드: 직원(staff)은 본인 근태만, 고정 QR 발급·재발급과 급여 합산은 매니저 이상", () => {
  assert.deepEqual(canOf("staff"), { staff: false, settings: false, members: false, ledger: false });
  assert.deepEqual(canOf("manager"), { staff: true, settings: false, members: false, ledger: false });
  assert.equal(canOf("owner").staff, true); assert.equal(canOf("master").members, true);

  assert.equal(isOwnAttendance({ memberId: "member-a", staffId: "s1", staffName: "김직원" }, { memberId: "member-a", name: "김직원" }), true);
  assert.equal(isOwnAttendance({ memberId: "member-b", staffId: "s2", staffName: "김직원" }, { memberId: "member-a", name: "김직원" }), false);
  assert.equal(isOwnAttendance({ staffId: "s1", staffName: "김직원" }, { memberId: "member-a", name: "김직원" }), true); // 오래된 기록(이름으로)
  assert.equal(isOwnAttendance({ staffId: "s2", staffName: "박직원" }, { memberId: "member-a", name: "김직원" }), false);
  assert.equal(isOwnAttendance({ staffId: "user-member-a", staffName: "김직원" }, { memberId: "member-a", name: "김직원" }), true);

  const actions = src("../src/tablehub/server/actions.ts");
  const tenant = src("../src/tablehub/lib/tenant.ts");
  assert.ok(actions.includes("visibleRecordsFor(")); // 직원 역할 부트스트랩은 공용 격리 필터를 거친다
  assert.ok(tenant.includes("isOwnAttendance(r as Attendance, { memberId: viewer.memberId, name: viewer.name ?? \"\" })")); // 직원 역할 부트스트랩에서 타 직원 근태 제외
  // 고정 QR 발급·재발급은 canOf(role).staff 가드
  const cardFns = actions.slice(actions.indexOf("export async function thQrCard"), actions.indexOf("export interface PunchInput"));
  assert.equal((cardFns.match(/if \(!canOf\(w\.role\)\.staff\) throw/g) ?? []).length, 2);
  assert.ok(tenant.includes('SYSTEM_KINDS = ["member", "photo", "push", "notice", "poskey", "audit", "qrcard", "invite"]')); // 화면 저장으로 못 만든다
  assert.ok(src("../src/tablehub/server/db.ts").includes("photo,member,push,notice,poskey,audit,qrcard,invite")); // 토큰은 화면으로 내보내지 않는다
  // 급여 합산 탭·고정 QR 카드 섹션은 매니저 이상에게만 그려진다
  assert.ok(src("../src/app/tablehub/attendance/page.tsx").includes("th.can.staff ? [\"출퇴근 기록\", \"주휴·급여 집계\", \"근무표\"] : [\"출퇴근 기록\"]"));
  assert.ok(src("../src/app/tablehub/attendance/qr/page.tsx").includes("{th.can.staff ? ("));
});
