// 「빨간펜 진단서」 조건부 1회 자동 팝업의 순수 로직(2026-12-26).
// · 홈(/tablehub)에 들어왔을 때 매장·사용자별로 아래 중 하나일 때만 한 번 띄운다.
//   1) 첫 진입: 저장된 기록이 없을 때
//   2) 새 달: 마지막으로 확인한 진단 대상 월(YYYY-MM)과 지금 진단 대상 월이 다를 때
//   3) 새 이상 징후: 경보 시그니처(빨간펜 항목 ID + 월 누수 금액 구간)가 달라지고 새 빨간펜 항목이 1개 이상 생겼을 때
// · 「이번 달 다시 보지 않기」를 누른 달(mutedMonth)에는 새 이상 징후가 생겨도 다시 띄우지 않는다.
// · 저장은 localStorage 전용(DB 마이그레이션 없음). window 가 없는 SSR 에서도 안전하게 동작하도록
//   브라우저 저장소 접근은 전부 try/catch 로 감싸고 null 로 떨어진다.
// · 숫자·계산식은 바꾸지 않는다. 진단서 숫자는 lib/redpen.ts 의 buildRedpenFromLedger 결과를 그대로 쓴다.

import { daysInMonth } from "./finance";
import { estimateLaborWithLedger } from "./payroll";
import { buildRedpenFromLedger, monthRange, type RedpenDiagnostic } from "./redpen";
import type { Attendance, FixedCost, PosMonth, Shift, Staff, StoreId, Tx } from "./types";

export const REDPEN_POPUP_KEY_PREFIX = "th-redpen-popup:";
/** 월 누수 금액 구간 크기(원). 시그니처에 「10만원 단위 구간」으로 들어간다. */
export const REDPEN_LEAK_BUCKET_WON = 100_000;

export interface RedpenPopupRecord {
  /** 마지막으로 확인한 진단 대상 월 "YYYY-MM" */
  lastMonth: string;
  /** 마지막으로 확인한 경보 시그니처 */
  lastSignature: string;
  /** 「이번 달 다시 보지 않기」를 누른 진단 대상 월 "YYYY-MM" */
  mutedMonth?: string;
  seenAt?: string;
}

export type RedpenPopupReason = "first" | "new-month" | "new-alert";

export interface RedpenPopupDecision {
  show: boolean;
  reason: RedpenPopupReason | null;
}

/** 브라우저 localStorage 와 테스트용 가짜 저장소가 함께 만족하는 최소 인터페이스. */
export interface RedpenStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function redpenPopupStorageKey(storeId: StoreId | string): string {
  return `${REDPEN_POPUP_KEY_PREFIX}${storeId}`;
}

/** window.localStorage 를 안전하게 꺼낸다. 서버(SSR)·시크릿 모드·차단 환경에서는 null. */
export function browserRedpenStorage(): RedpenStorageLike | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/** 진단서의 경보 시그니처 — 빨간펜(level=red) 항목 ID 목록 + 월 누수 추정 금액 10만원 단위 구간. */
export function redpenPopupSignature(d: Pick<RedpenDiagnostic, "items" | "totalLeak">): string {
  const reds = d.items.filter((i) => i.level === "red").map((i) => i.key).sort();
  const bucket = Math.floor(Math.max(0, d.totalLeak) / REDPEN_LEAK_BUCKET_WON);
  return `red=${reds.join("+") || "none"};leak=${bucket}`;
}

const SIGNATURE_RE = /^red=(none|[a-z0-9]+(?:\+[a-z0-9]+)*);leak=(\d+)$/;

/** 시그니처 문자열을 다시 항목 ID 목록과 누수 구간으로 읽는다. 형식이 깨졌으면 null. */
export function parseRedpenPopupSignature(sig: string | null | undefined): { reds: string[]; leakBucket: number } | null {
  if (typeof sig !== "string") return null;
  const m = SIGNATURE_RE.exec(sig);
  if (!m) return null;
  return { reds: m[1] === "none" ? [] : m[1].split("+"), leakBucket: Number(m[2]) };
}

/** 이전 시그니처에 없던 빨간펜 항목 수 = 신규 경보 수. */
export function countNewRedpenAlerts(prevSignature: string | null | undefined, currentSignature: string): number {
  const cur = parseRedpenPopupSignature(currentSignature);
  if (!cur) return 0;
  const prev = parseRedpenPopupSignature(prevSignature);
  const had = new Set(prev?.reds ?? []);
  return cur.reds.filter((k) => !had.has(k)).length;
}

/**
 * 지금 빨간펜 진단서를 자동으로 띄울지 판단한다(순수 함수).
 * record 가 null 이면 첫 진입 → 1회 표시.
 */
export function shouldShowRedpenPopup(args: { record: RedpenPopupRecord | null; month: string; signature: string }): RedpenPopupDecision {
  const { record, month, signature } = args;
  if (!parseRedpenPopupSignature(signature)) return { show: false, reason: null };
  if (!record) return { show: true, reason: "first" };
  if (record.mutedMonth === month) return { show: false, reason: null };
  if (record.lastMonth !== month) return { show: true, reason: "new-month" };
  if (record.lastSignature !== signature && countNewRedpenAlerts(record.lastSignature, signature) >= 1) {
    return { show: true, reason: "new-alert" };
  }
  return { show: false, reason: null };
}

/** 일반 닫기(X·확인·ESC) — 이번 달과 현재 시그니처를 기억해 같은 조건이면 다시 띄우지 않는다. */
export function markRedpenPopupSeen(
  prev: RedpenPopupRecord | null,
  args: { month: string; signature: string; now?: string },
): RedpenPopupRecord {
  const keepMute = prev?.mutedMonth === args.month ? args.month : undefined;
  return {
    lastMonth: args.month,
    lastSignature: args.signature,
    ...(keepMute ? { mutedMonth: keepMute } : {}),
    seenAt: args.now ?? new Date().toISOString(),
  };
}

/** 「이번 달 다시 보지 않기」 — 이 달에는 새 이상 징후가 생겨도 다시 띄우지 않는다. */
export function muteRedpenPopupForMonth(
  prev: RedpenPopupRecord | null,
  args: { month: string; signature: string; now?: string },
): RedpenPopupRecord {
  return { ...markRedpenPopupSeen(prev, args), mutedMonth: args.month };
}

const MONTH_RE = /^\d{4}-\d{2}$/;

/** 저장된 기록을 읽는다. 없거나 깨졌으면 null(첫 진입으로 본다). 저장소 접근 오류도 null. */
export function readRedpenPopupRecord(storage: RedpenStorageLike | null | undefined, storeId: StoreId | string): RedpenPopupRecord | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(redpenPopupStorageKey(storeId));
    if (!raw) return null;
    const obj = JSON.parse(raw) as Partial<RedpenPopupRecord> | null;
    if (!obj || typeof obj !== "object") return null;
    if (typeof obj.lastMonth !== "string" || !MONTH_RE.test(obj.lastMonth)) return null;
    if (typeof obj.lastSignature !== "string" || !parseRedpenPopupSignature(obj.lastSignature)) return null;
    const out: RedpenPopupRecord = { lastMonth: obj.lastMonth, lastSignature: obj.lastSignature };
    if (typeof obj.mutedMonth === "string" && MONTH_RE.test(obj.mutedMonth)) out.mutedMonth = obj.mutedMonth;
    if (typeof obj.seenAt === "string") out.seenAt = obj.seenAt;
    return out;
  } catch {
    return null;
  }
}

/** 매장(storeId)별 키로 기록을 저장한다. 저장에 성공하면 true. 저장소가 없거나 막혀 있으면 false. */
export function writeRedpenPopupRecord(storage: RedpenStorageLike | null | undefined, storeId: StoreId | string, record: RedpenPopupRecord): boolean {
  if (!storage) return false;
  try {
    storage.setItem(redpenPopupStorageKey(storeId), JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

/** 자동 팝업 상단에 붙는 한 줄 안내(왜 떴는지). */
export function redpenPopupReasonText(reason: RedpenPopupReason | null, newAlertCount = 0): string {
  if (reason === "first") return "첫 진단서입니다. 지난달 장부에서 기준을 넘긴 항목을 표시했습니다.";
  if (reason === "new-month") return "새 달이 되어 지난달 장부로 다시 진단했습니다.";
  if (reason === "new-alert") return newAlertCount > 0 ? `지난번 진단 이후 새 빨간펜 항목 ${newAlertCount}개가 생겼습니다.` : "지난번 진단 이후 새 빨간펜 항목이 생겼습니다.";
  return "";
}

export interface RedpenForStoreInput {
  storeId: StoreId;
  storeName: string;
  month: string; // YYYY-MM
  txs: readonly Tx[];
  fixed: readonly FixedCost[];
  staff: readonly Staff[];
  attendance: readonly Attendance[];
  shifts: readonly Shift[];
  posMonths: readonly PosMonth[];
}

/**
 * 매장·월의 빨간펜 진단서를 장부에서 만든다 — 팝업(자동)과 진단서 모달이 같은 계산을 쓰도록 한 곳에 모은다.
 * 계산은 기존과 똑같이 estimateLaborWithLedger → buildRedpenFromLedger 순서다(숫자 변경 없음).
 */
export function buildRedpenForStore(a: RedpenForStoreInput): RedpenDiagnostic {
  const { from, to } = monthRange(a.month);
  const staff = a.staff.filter((s) => s.storeId === a.storeId);
  const laborEstimate = estimateLaborWithLedger(a.txs, a.storeId, staff, [...a.attendance], [...a.shifts], from, to, daysInMonth);
  const posNet = a.posMonths.find((r) => r.storeId === a.storeId && r.month === a.month)?.net ?? null;
  return buildRedpenFromLedger({ storeId: a.storeId, storeName: a.storeName, month: a.month, txs: a.txs, fixed: a.fixed, laborEstimate, posNet });
}
