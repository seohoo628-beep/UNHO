// 보건증·영업신고증·위생교육 수료증 만료 관리(순수 함수).
// · 직원 보건증은 기존 Staff.healthCertExpiry 와 이어진다(저장된 compliance 기록이 없으면 직원 명부 값으로 보여 준다).
// · 매장 서류(영업신고증·위생교육)는 매장 단위 compliance 기록으로 남긴다.
// · 만료일 기준 배지: 정상 / D-30 임박(31~30일 이내) / D-7 긴급(7일 이내) / 만료.
import type { ComplianceDocType, ComplianceRecord, Staff, StoreId } from "./types";

export const COMPLIANCE_DOC_TYPES: readonly ComplianceDocType[] = ["보건증", "영업신고증", "위생교육"];
export const COMPLIANCE_DOC_LABEL: Record<ComplianceDocType, string> = {
  보건증: "보건증(건강진단결과서)",
  영업신고증: "영업신고증",
  위생교육: "위생교육 수료증",
};

/** 기록 id 에 쓰는 짧은 영문 키. */
export function complianceDocKey(t: ComplianceDocType): "health" | "bizreport" | "hygiene" {
  return t === "보건증" ? "health" : t === "영업신고증" ? "bizreport" : "hygiene";
}

/** 같은 매장·서류·직원은 같은 id 로 덮어쓴다(중복 등록 방지). */
export function complianceRecordId(storeId: string, docType: ComplianceDocType, staffId?: string | null): string {
  const who = docType === "보건증" ? (staffId || "none") : "store";
  return `cmp-${storeId}-${complianceDocKey(docType)}-${who}`;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** YYYY-MM-DD 에 n년을 더한다. 2월 29일은 평년이면 2월 28일로 맞춘다. */
export function addYears(date: string, years = 1): string {
  if (!YMD.test(date)) return "";
  const y = Number(date.slice(0, 4)) + years;
  const m = Number(date.slice(5, 7));
  const d = Number(date.slice(8, 10));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/**
 * 발급일로부터 만료일을 제안한다.
 * · 보건증(건강진단결과서): 발급일 + 1년
 * · 위생교육 수료증: 수료일 + 1년(연 1회 갱신 기준)
 * · 영업신고증: 유효기간이 없어 제안하지 않는다(빈 문자열)
 */
export function suggestComplianceExpiry(docType: ComplianceDocType, issuedDate: string): string {
  if (!YMD.test(issuedDate)) return "";
  if (docType === "영업신고증") return "";
  return addYears(issuedDate, 1);
}

/** from → to 날짜 차이(일). to 가 미래면 양수. */
export function daysUntilDate(from: string, to: string): number {
  const a = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)));
  const b = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
  return Math.round((b - a) / 86400000);
}

export type ComplianceStatus = "ok" | "d30" | "d7" | "expired" | "none";
export const COMPLIANCE_STATUS_LABEL: Record<ComplianceStatus, string> = {
  ok: "정상",
  d30: "D-30 임박",
  d7: "D-7 긴급",
  expired: "만료",
  none: "미등록",
};

export interface ComplianceState {
  status: ComplianceStatus;
  daysLeft: number | null; // 만료일까지 남은 일(음수 = 지난 일). 만료일이 없으면 null
  label: string;
}

/**
 * 만료일과 오늘 날짜로 배지를 정한다.
 *  · expiryDate 가 없으면: noExpiryIsOk(영업신고증) → 정상, 아니면 none(미등록/만료일 없음)
 *  · 지났으면(daysLeft < 0) → 만료
 *  · 7일 이내(0~7) → D-7 긴급
 *  · 30일 이내(8~30) → D-30 임박
 *  · 그 밖 → 정상
 */
export function complianceState(expiryDate: string | null | undefined, today: string, o: { noExpiryIsOk?: boolean; missing?: boolean } = {}): ComplianceState {
  const exp = String(expiryDate ?? "").trim();
  if (!YMD.test(exp) || !YMD.test(today)) {
    if (o.noExpiryIsOk) return { status: "ok", daysLeft: null, label: COMPLIANCE_STATUS_LABEL.ok };
    return { status: "none", daysLeft: null, label: o.missing ? "미등록" : "만료일 없음" };
  }
  const daysLeft = daysUntilDate(today, exp);
  if (daysLeft < 0) return { status: "expired", daysLeft, label: COMPLIANCE_STATUS_LABEL.expired };
  if (daysLeft <= 7) return { status: "d7", daysLeft, label: COMPLIANCE_STATUS_LABEL.d7 };
  if (daysLeft <= 30) return { status: "d30", daysLeft, label: COMPLIANCE_STATUS_LABEL.d30 };
  return { status: "ok", daysLeft, label: COMPLIANCE_STATUS_LABEL.ok };
}

/** D-30 이하(임박·긴급·만료)라서 홈 배너·경고로 띄우는 상태인지. */
export function isComplianceAlert(s: ComplianceState): boolean {
  return s.status === "expired" || s.status === "d7" || s.status === "d30";
}

/** 화면에 한 줄로 보여 줄 D-day 문구. */
export function complianceDdayText(s: ComplianceState): string {
  if (s.daysLeft == null) return "";
  return s.daysLeft < 0 ? `${-s.daysLeft}일 지남` : `D-${s.daysLeft}`;
}

export interface ComplianceItem {
  id: string;
  storeId: StoreId;
  docType: ComplianceDocType;
  staffId: string | null;
  staffName: string | null;
  name: string; // 표시 이름 — 보건증은 직원 이름, 매장 서류는 매장 이름
  issuedDate?: string;
  expiryDate?: string;
  photoId: string | null;
  memo?: string;
  record: ComplianceRecord | null; // 저장된 기록. 없으면 직원 보건증 만료일에서 만든 파생 항목
  derived: boolean;
  missing: boolean; // 보건증 대상인데 발급일·만료일이 없는 직원
  state: ComplianceState;
}

const ORDER: Record<ComplianceStatus, number> = { expired: 0, d7: 1, d30: 2, ok: 3, none: 4 };

/**
 * 매장 범위의 서류 현황을 만든다.
 *  · compliance 기록(보건증·영업신고증·위생교육)을 먼저 넣고
 *  · 보건증 기록이 없는 재직 직원은 Staff.healthCertExpiry 로 파생 항목을 만든다(이미 직원 명부에 만료일이 있으므로).
 *  · 보건증은 직원 명부(Staff.healthCertExpiry)의 만료일을 우선한다 — 두 화면이 서로 다른 날짜를 보이지 않게.
 */
export function buildComplianceItems(p: {
  stores: readonly StoreId[];
  storeNames: (id: StoreId) => string;
  staff: readonly Staff[];
  records: readonly ComplianceRecord[];
  today: string;
}): ComplianceItem[] {
  const items: ComplianceItem[] = [];
  const seenStaffHealth = new Set<string>();
  const staffById = new Map(p.staff.map((s) => [s.id, s]));

  for (const r of p.records) {
    if (!p.stores.includes(r.storeId)) continue;
    if (!COMPLIANCE_DOC_TYPES.includes(r.docType)) continue;
    const staff = r.staffId ? staffById.get(r.staffId) : undefined;
    if (r.docType === "보건증" && r.staffId) seenStaffHealth.add(r.staffId);
    const staffExpiry = staff?.healthCertExpiry || "";
    const expiry = r.docType === "보건증" ? (staffExpiry || r.expiryDate || "") : (r.expiryDate || "");
    const name = r.docType === "보건증" ? (staff?.name || r.staffName || "직원 미지정") : p.storeNames(r.storeId);
    const state = complianceState(expiry || null, p.today, { noExpiryIsOk: r.docType === "영업신고증" });
    items.push({
      id: r.id, storeId: r.storeId, docType: r.docType, staffId: r.staffId ?? null,
      staffName: staff?.name ?? r.staffName ?? null, name,
      issuedDate: r.issuedDate, expiryDate: expiry || undefined, photoId: r.photoId ?? null, memo: r.memo,
      record: r, derived: false, missing: false, state,
    });
  }

  for (const s of p.staff) {
    if (!p.stores.includes(s.storeId) || !s.active) continue;
    if (seenStaffHealth.has(s.id)) continue;
    const expiry = s.healthCertExpiry || "";
    items.push({
      id: complianceRecordId(s.storeId, "보건증", s.id), storeId: s.storeId, docType: "보건증",
      staffId: s.id, staffName: s.name, name: s.name, expiryDate: expiry || undefined,
      photoId: null, record: null, derived: true, missing: !expiry,
      state: complianceState(expiry || null, p.today, { missing: !expiry }),
    });
  }

  items.sort((a, b) => {
    const o = ORDER[a.state.status] - ORDER[b.state.status];
    if (o) return o;
    const da = a.state.daysLeft ?? Number.MAX_SAFE_INTEGER;
    const db = b.state.daysLeft ?? Number.MAX_SAFE_INTEGER;
    if (da !== db) return da - db;
    const d = COMPLIANCE_DOC_TYPES.indexOf(a.docType) - COMPLIANCE_DOC_TYPES.indexOf(b.docType);
    if (d) return d;
    return a.name.localeCompare(b.name, "ko");
  });
  return items;
}

/** D-30 이하(만료·D-7·D-30)만, 급한 순(지난 것 먼저). */
export function complianceAlertItems(items: readonly ComplianceItem[]): ComplianceItem[] {
  return items.filter((i) => isComplianceAlert(i.state)).sort((a, b) => (a.state.daysLeft ?? 0) - (b.state.daysLeft ?? 0));
}

export function complianceCounts(items: readonly ComplianceItem[]): Record<ComplianceStatus, number> {
  const out: Record<ComplianceStatus, number> = { ok: 0, d30: 0, d7: 0, expired: 0, none: 0 };
  for (const i of items) out[i.state.status]++;
  return out;
}

/** 홈 배너용 한 줄 요약 — 급한 서류 2건까지. */
export function complianceAlertLine(alerts: readonly ComplianceItem[]): string {
  const label = (i: ComplianceItem) => i.state.status === "expired"
    ? `${i.name} ${i.docType} 만료(${-i.state.daysLeft!}일 지남)`
    : `${i.name} ${i.docType} D-${i.state.daysLeft}`;
  const head = alerts.slice(0, 2).map(label).join(" · ");
  return alerts.length > 2 ? `${head} 외 ${alerts.length - 2}건` : head;
}
