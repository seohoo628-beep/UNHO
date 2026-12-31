// 테이블허브 멀티테넌트 격리·권한 규칙(순수 함수).
// 서버 액션(actions.ts)과 단위 테스트가 같은 규칙을 본다.
// - 모든 접근은 "승인 때 배정된 매장(stores)" 안으로만 제한한다.
// - 직원(staff)은 직원 명부·타 직원 근태를 볼 수 없고, 설정·직원 기록을 쓸 수 없다.
import { LEDGER_KINDS, canOf, hiddenKindsFor, type AnyRecord, type Attendance, type Role } from "./types";
import { isOwnAttendance } from "./attendance";

// 화면 저장(thSave)으로는 다룰 수 없고 전용 함수로만 쓰는 기록 종류.
// member(계정) · poskey(포스 키) · qrcard(출근 QR 토큰) · invite(지점 초대 토큰)는 화면으로 내보내거나 저장하지 않는다.
export const SYSTEM_KINDS = ["member", "photo", "push", "notice", "poskey", "audit", "qrcard", "invite"] as const;
const SYSTEM_KIND_SET = new Set<string>(SYSTEM_KINDS);

export type Need = "staff" | "settings" | "members" | "ledger";
/** 장부(회계) 열람·수정은 대표(owner·master)만 — 화면·서버가 같은 문구를 쓴다. */
export const LEDGER_MSG = "대표 권한만 열람할 수 있습니다.";
export const NEED_MSG: Record<Need, string> = {
  staff: "매니저 이상 권한이 필요합니다.",
  settings: "대표 권한이 필요합니다.",
  members: "마스터(대표) 전용 기능입니다.",
  ledger: LEDGER_MSG,
};
const LEDGER_KIND_SET = new Set<string>(LEDGER_KINDS);
/** 장부 기록 종류인지(tx·fixed·batch·template·vendor·cashcount·posmonth·poshourly). */
export function isLedgerKind(kind: string): boolean {
  return LEDGER_KIND_SET.has(kind);
}
export const STORE_MSG = "매장을 선택해 주세요.";
export const UI_WRITE_DENIED_MSG = "이 기록은 화면에서 직접 바꿀 수 없습니다.";
export const ATTENDANCE_WRITE_DENIED_MSG = "근태 기록은 출퇴근 버튼으로만 남길 수 있습니다. 수정은 매니저에게 요청해 주세요.";

/** 역할이 요구 권한을 갖췄는지. 못 하면 사용자 안내 문장, 할 수 있으면 null. ledgerGrant = 매니저가 따로 받은 장부 권한. */
export function needError(role: Role, need?: Need, ledgerGrant?: boolean): string | null {
  if (!need) return null;
  return canOf(role, ledgerGrant)[need] ? null : NEED_MSG[need];
}

/** 장부(회계) 기록을 읽거나 쓸 수 있는 역할인지 — 대표(master·owner) 또는 장부 권한을 받은 매니저. */
export function canUseLedger(role: Role | string | null | undefined, ledgerGrant?: boolean): boolean {
  return !!canOf((role || "guest") as Role, ledgerGrant).ledger;
}

/** 그 매장이 이 계정에 배정돼 있는지. 배정되지 않았으면 안내 문장, 아니면 null. */
export function storeAccessError(stores: readonly string[] | null | undefined, storeId: string | null | undefined): string | null {
  if (!storeId || !Array.isArray(stores) || !stores.includes(storeId)) return STORE_MSG;
  return null;
}

/** 기록 종류별 쓰기 권한. 못 쓰면 안내 문장, 쓸 수 있으면 null. */
export function kindWriteError(role: Role, kind: string, ledgerGrant?: boolean): string | null {
  const can = canOf(role, ledgerGrant);
  if (SYSTEM_KIND_SET.has(kind)) return UI_WRITE_DENIED_MSG;
  // 장부(거래·고정비·가져오기 이력/양식·거래처·현금 시재·POS 매출 집계)는 대표 또는 장부 권한을 받은 매니저만 쓸 수 있다.
  if (LEDGER_KIND_SET.has(kind) && !can.ledger) return LEDGER_MSG;
  if (kind === "settings" && !can.settings) return NEED_MSG.settings;
  if ((kind === "staff" || kind === "shift") && !can.staff) return NEED_MSG.staff;
  // 배달 정산(실입금·수수료)·메뉴 원가/마진·위생 서류는 민감한 재무·인사 정보라 직원(staff)은 쓰지 못한다(매니저 이상).
  if ((kind === "dlvsettle" || kind === "menucost" || kind === "compliance") && !can.staff) return NEED_MSG.staff;
  // 아침 카톡 알림톡 브리핑 설정(alimtalk)은 매니저 이상만 보고 바꾼다(직원·게스트 차단).
  if (kind === "alimtalk" && !can.staff) return NEED_MSG.staff;
  if (kind === "attendance" && !can.staff) return ATTENDANCE_WRITE_DENIED_MSG;
  return null;
}

/**
 * thBootstrap 이 화면에 내려 줄 기록.
 * - 내 배정 매장의 기록만 남긴다(타 매장 기록은 한 줄도 내려가지 않는다).
 * - 직원(staff) 역할에는 직원 명부(kind=staff)를 빼고, 근태(kind=attendance)는 본인 기록만 내려준다.
 */
export function visibleRecordsFor(
  viewer: { role: Role; stores: readonly string[]; name?: string; memberId?: string; ledger?: boolean },
  records: readonly AnyRecord[],
): AnyRecord[] {
  const canStaff = canOf(viewer.role).staff;
  const hidden = new Set<string>(hiddenKindsFor(viewer.role, viewer.ledger));
  return records
    .filter((r) => viewer.stores.includes(r.storeId))
    .filter((r) => !hidden.has(r.kind))
    .filter((r) => canStaff || r.kind !== "attendance" || isOwnAttendance(r as Attendance, { memberId: viewer.memberId, name: viewer.name ?? "" }));
}
