// 보건증·영업신고증·위생교육 수료증 만료 관리 (2026-12-26):
//  · 발급일+1년 만료 제안(보건증·위생교육) · 영업신고증은 만료일 없음(정상)
//  · 정상 / D-30 임박 / D-7 긴급 / 만료 배지 경계값
//  · 직원 명부(healthCertExpiry)와 이어지는 보건증 · 매장 서류 기록 · 홈 배너용 알림
//  · 직원(staff) 접근 차단(화면·서버) · OCR 훅(thReadComplianceDoc) · 사진 증빙(thSavePhoto)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  COMPLIANCE_DOC_TYPES, addYears, buildComplianceItems, complianceAlertItems, complianceAlertLine, complianceCounts, complianceDdayText,
  complianceRecordId, complianceState, daysUntilDate, isComplianceAlert, suggestComplianceExpiry,
} from "../src/tablehub/lib/compliance";
import { buildSeed } from "../src/tablehub/lib/seed";
import { NAV } from "../src/tablehub/lib/nav";
import type { ComplianceRecord, Staff } from "../src/tablehub/lib/types";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const TODAY = "2026-12-26";

const staff = (p: Partial<Staff>): Staff => ({ id: "st-1", kind: "staff", storeId: "daewoon", name: "김직원", role: "홀", wageType: "시급", wage: 11000, active: true, ...p });
const rec = (p: Partial<ComplianceRecord> & { storeId: ComplianceRecord["storeId"]; docType: ComplianceRecord["docType"] }): ComplianceRecord =>
  ({ id: complianceRecordId(p.storeId, p.docType, p.staffId), kind: "compliance", ...p }) as ComplianceRecord;

test("문서 종류 3종: 보건증 · 영업신고증 · 위생교육", () => {
  assert.deepEqual([...COMPLIANCE_DOC_TYPES], ["보건증", "영업신고증", "위생교육"]);
  assert.equal(complianceRecordId("daewoon", "보건증", "st-1"), "cmp-daewoon-health-st-1");
  assert.equal(complianceRecordId("daewoon", "영업신고증"), "cmp-daewoon-bizreport-store");
  assert.equal(complianceRecordId("daewoon", "위생교육", "st-9"), "cmp-daewoon-hygiene-store"); // 매장 서류는 직원과 무관하게 한 id
});

test("발급일 + 1년 자동 만료 제안 — 보건증·위생교육은 1년 뒤, 영업신고증은 제안 없음", () => {
  assert.equal(addYears("2026-03-15"), "2027-03-15");
  assert.equal(addYears("2028-02-29"), "2029-02-28"); // 윤년 2/29 → 평년 2/28
  assert.equal(addYears("2026-12-26", 2), "2028-12-26");
  assert.equal(addYears("", 1), "");
  assert.equal(suggestComplianceExpiry("보건증", "2026-01-10"), "2027-01-10");
  assert.equal(suggestComplianceExpiry("위생교육", "2026-12-20"), "2027-12-20");
  assert.equal(suggestComplianceExpiry("영업신고증", "2026-12-20"), "");
  assert.equal(suggestComplianceExpiry("보건증", ""), "");
  assert.equal(daysUntilDate("2026-12-26", "2026-12-31"), 5);
  assert.equal(daysUntilDate("2026-12-26", "2026-12-25"), -1);
  assert.equal(daysUntilDate("2026-12-26", "2027-01-25"), 30);
});

test("배지 경계: 정상 / D-30 임박(8~30일) / D-7 긴급(0~7일) / 만료(지난 날)", () => {
  const s = (exp: string | null, o?: { noExpiryIsOk?: boolean; missing?: boolean }) => complianceState(exp, TODAY, o);
  assert.equal(s("2026-12-25").status, "expired");
  assert.equal(s("2026-12-25").label, "만료");
  assert.equal(s("2026-12-25").daysLeft, -1);
  assert.equal(complianceDdayText(s("2026-12-25")), "1일 지남");

  assert.equal(s("2026-12-26").status, "d7"); // 오늘이 만료일 = D-0 → 긴급
  assert.equal(s("2026-12-26").daysLeft, 0);
  assert.equal(s("2026-12-26").label, "D-7 긴급");
  assert.equal(complianceDdayText(s("2026-12-26")), "D-0");
  assert.equal(s("2027-01-02").status, "d7"); // 7일
  assert.equal(s("2027-01-02").daysLeft, 7);
  assert.equal(s("2026-12-30").status, "d7");

  assert.equal(s("2027-01-03").status, "d30"); // 8일
  assert.equal(s("2027-01-03").label, "D-30 임박");
  assert.equal(s("2027-01-25").status, "d30"); // 30일
  assert.equal(s("2027-01-25").daysLeft, 30);

  assert.equal(s("2027-01-26").status, "ok"); // 31일
  assert.equal(s("2027-01-26").label, "정상");
  assert.equal(s(null).status, "none");
  assert.equal(s(null).label, "만료일 없음");
  assert.equal(s(null, { missing: true }).label, "미등록");
  // 영업신고증처럼 유효기간이 없는 문서는 만료일이 비어도 정상
  assert.equal(s(null, { noExpiryIsOk: true }).status, "ok");
  assert.equal(s(null, { noExpiryIsOk: true }).label, "정상");
  assert.equal(s(null, { noExpiryIsOk: true }).daysLeft, null);
});

test("알림 대상은 D-30 이하(임박·긴급·만료)뿐 — 정상·미등록은 홈 배너에 올리지 않는다", () => {
  assert.equal(isComplianceAlert(complianceState("2026-12-25", TODAY)), true);
  assert.equal(isComplianceAlert(complianceState("2027-01-02", TODAY)), true);
  assert.equal(isComplianceAlert(complianceState("2027-01-20", TODAY)), true);
  assert.equal(isComplianceAlert(complianceState("2027-03-01", TODAY)), false);
  assert.equal(isComplianceAlert(complianceState(null, TODAY)), false);
  assert.equal(isComplianceAlert(complianceState(null, TODAY, { noExpiryIsOk: true })), false);
});

test("서류 현황 만들기: 직원 보건증은 직원 명부와 이어지고, 매장 서류·기록이 합쳐져 급한 순으로 정렬된다", () => {
  const staffList: Staff[] = [
    staff({ id: "st-1", name: "김직원", storeId: "daewoon", healthCertExpiry: "2027-01-07" }), // 12일 남음 → D-30
    staff({ id: "st-2", name: "박직원", storeId: "daewoon" }), // 만료일 없음 → 미등록
    staff({ id: "st-3", name: "이퇴사", storeId: "daewoon", active: false, healthCertExpiry: "2026-01-01" }), // 퇴사 → 제외
    staff({ id: "st-4", name: "다른매장", storeId: "black", healthCertExpiry: "2026-12-27" }), // 다른 매장 → 제외
  ];
  const records: ComplianceRecord[] = [
    rec({ storeId: "daewoon", docType: "위생교육", expiryDate: "2026-12-30", issuedDate: "2025-12-30" }), // D-4
    rec({ storeId: "daewoon", docType: "영업신고증", issuedDate: "2024-01-01" }), // 만료일 없음 → 정상
    rec({ storeId: "black", docType: "위생교육", expiryDate: "2026-12-20" }), // 다른 매장 → 제외
  ];
  const items = buildComplianceItems({ stores: ["daewoon"], storeNames: (id) => (id === "daewoon" ? "대운목장&구도로통닭" : id), staff: staffList, records, today: TODAY });
  assert.equal(items.length, 4); // 위생교육 + 영업신고증 + 김직원 보건증 + 박직원 보건증
  assert.equal(items[0].docType, "위생교육");
  assert.equal(items[0].state.status, "d7");
  assert.equal(items[0].state.daysLeft, 4);
  assert.equal(items[1].docType, "보건증");
  assert.equal(items[1].name, "김직원");
  assert.equal(items[1].derived, true); // compliance 기록이 없어 직원 명부 값에서 만든 항목
  assert.equal(items[1].record, null);
  assert.equal(items[1].state.status, "d30");
  assert.equal(items[1].state.daysLeft, 12);
  assert.equal(items[2].docType, "영업신고증");
  assert.equal(items[2].state.status, "ok"); // 유효기간 없는 서류 → 정상
  assert.equal(items[2].expiryDate, undefined);
  assert.equal(items[3].name, "박직원");
  assert.equal(items[3].missing, true);
  assert.equal(items[3].state.status, "none");
  assert.equal(items[3].state.label, "미등록");

  const alerts = complianceAlertItems(items);
  assert.deepEqual(alerts.map((a) => a.docType), ["위생교육", "보건증"]);
  assert.deepEqual(complianceCounts(items), { ok: 1, d30: 1, d7: 1, expired: 0, none: 1 });
  assert.equal(complianceAlertLine(alerts), "대운목장&구도로통닭 위생교육 D-4 · 김직원 보건증 D-12");
});

test("보건증 기록이 있으면 직원 명부 만료일을 우선한다 — 두 화면이 다른 날짜를 보이지 않게", () => {
  const staffList = [staff({ id: "st-1", name: "김직원", healthCertExpiry: "2027-02-10" })];
  const records: ComplianceRecord[] = [
    rec({ storeId: "daewoon", docType: "보건증", staffId: "st-1", staffName: "옛이름", expiryDate: "2027-01-01", issuedDate: "2026-01-01", photoId: "photo-1" }),
  ];
  const items = buildComplianceItems({ stores: ["daewoon"], storeNames: () => "대운목장&구도로통닭", staff: staffList, records, today: TODAY });
  assert.equal(items.length, 1); // 파생 항목이 따로 생기지 않는다
  assert.equal(items[0].id, "cmp-daewoon-health-st-1");
  assert.equal(items[0].derived, false);
  assert.equal(items[0].expiryDate, "2027-02-10"); // 직원 명부 값 우선
  assert.equal(items[0].state.status, "ok");
  assert.equal(items[0].name, "김직원"); // 직원이 지워지지 않은 경우 현재 이름
  assert.equal(items[0].photoId, "photo-1");
  // 직원이 지워진 뒤에도 기록은 남아 staffName 스냅샷으로 보인다
  const orphan = buildComplianceItems({ stores: ["daewoon"], storeNames: () => "대운목장&구도로통닭", staff: [], records, today: TODAY });
  assert.equal(orphan.length, 1);
  assert.equal(orphan[0].name, "옛이름");
  assert.equal(orphan[0].state.status, "d7"); // 2027-01-01 → 6일
});

test("체험 모드 예시 데이터에 만료·D-7·D-30·정상 서류가 모두 들어 있다", () => {
  const seed = buildSeed(TODAY);
  const cmp = seed.filter((r) => r.kind === "compliance") as ComplianceRecord[];
  assert.ok(cmp.length >= 8);
  const items = buildComplianceItems({
    stores: ["black", "daewoon", "saebyeok", "matignon"], storeNames: (id) => id,
    staff: seed.filter((r) => r.kind === "staff") as Staff[], records: cmp, today: TODAY,
  });
  const counts = complianceCounts(items);
  assert.ok(counts.expired >= 1 && counts.d7 >= 1 && counts.d30 >= 1 && counts.ok >= 1);
  assert.ok(cmp.every((r) => r.memo === "체험용 예시 서류"));
});

test("화면·권한·OCR: 서류 만료 관리 페이지, 홈 탑 배너, 직원(staff) 차단, 사진 증빙·OCR 훅", () => {
  const page = src("../src/app/tablehub/compliance/page.tsx");
  for (const k of ["서류 만료 관리", "보건증", "영업신고증", "위생교육", "D-7 긴급", "D-30 임박", "th-cmp-badge", "th-cmp-sum", "thReadComplianceDoc", "thSavePhoto", "thGetPhoto", "suggestComplianceExpiry", "healthCertExpiry", "매니저·대표 권한 전용 메뉴입니다"]) {
    assert.ok(page.includes(k), k);
  }
  const banner = src("../src/tablehub/components/ComplianceAlert.tsx");
  for (const k of ["complianceAlertItems", "th.can.staff", "th-cmp-alert", "href=\"/tablehub/compliance\"", "서류 만료 확인"]) assert.ok(banner.includes(k), k);
  const home = src("../src/app/tablehub/page.tsx");
  assert.ok(home.includes("import { ComplianceAlertBanner }"));
  assert.ok(home.includes("<ComplianceAlertBanner />"));
  // 홈 배너는 HomeSnapshot(홈 최상단)보다 위, 확인이 필요한 항목 카드보다 위
  assert.ok(home.indexOf("<ComplianceAlertBanner />") < home.indexOf("<HomeSnapshot"));
  assert.ok(home.indexOf("<ComplianceAlertBanner />") < home.indexOf("확인이 필요한 항목"));

  const nav = NAV.find((n) => n.href === "/tablehub/compliance");
  assert.ok(nav && nav.need === "staff" && nav.group === "TEAM & OPERATIONS");

  // 서버: 직원(staff)에게는 compliance·menucost·dlvsettle 를 내려보내지 않고(hiddenKindsFor) 저장도 막는다
  const actions = src("../src/tablehub/server/actions.ts");
  assert.ok(actions.includes("loadAll(hiddenKindsFor(w.role, w.ledger))"));
  // 2026-12-29 장부 대표 권한 전용: hiddenKindsFor 는 매니저 이상에게도 장부 기록(LEDGER_KINDS)을 내려보내지 않는다.
  assert.ok(src("../src/tablehub/lib/types.ts").includes('export const LEDGER_KINDS: readonly Kind[] = ["tx", "fixed", "batch", "template", "vendor", "cashcount", "posmonth", "poshourly"];'));
  assert.ok(src("../src/tablehub/lib/types.ts").includes('if (!can.ledger) hidden.push(...LEDGER_KINDS);'));
  assert.ok(actions.includes("(kind === \"dlvsettle\" || kind === \"menucost\" || kind === \"compliance\") && !can.staff"));
  assert.ok(actions.includes("export async function thReadComplianceDoc"));
  assert.ok(actions.includes("보건증(건강진단결과서)·영업신고증·식품위생교육 수료증"));

  const css = src("../src/app/tablehub/tablehub.css");
  for (const k of [".th-cmp-alert", ".th-cmp-sum", ".th-cmp-badge.st-expired", ".th-cmp-badge.st-d7", ".th-cmp-badge.st-d30", ".th-cmp-badge.st-ok", ".th-cmp-row", ".th-cmp-photo"]) assert.ok(css.includes(k), k);

  const notice = src("../src/tablehub/server/notice.ts");
  assert.ok(notice.includes("compliance: \"위생·보건 서류\"") && notice.includes("compliance: \"/tablehub/compliance\""));
  const types = src("../src/tablehub/lib/types.ts");
  assert.ok(types.includes("\"compliance\" | \"menucost\" | \"dlvsettle\"") && types.includes("export interface ComplianceRecord"));
});
