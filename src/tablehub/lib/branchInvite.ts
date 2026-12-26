// 프랜차이즈 본사 → 지점 초대 링크(순수 함수).
// - 토큰은 1회용·만료일이 있고, 서버(th_records kind=invite)에는 SHA-256 해시(id)만 둔다. 원문은 만들 때 한 번만 보여 준다.
// - 초대 권한은 manager·staff 두 가지뿐이다(초대로 owner 승격 불가).
// - 초대 수락으로 만들어지는 지점 계정은 그 지점 매장 하나에만 배정된다.
import { ROLE_LABEL, type MemberRole } from "./types";

export const BRANCH_INVITE_PREFIX = "thin_";
export const BRANCH_INVITE_TTL_DAYS = 7;
export const BRANCH_INVITE_TTL_OPTIONS = [1, 3, 7, 30] as const;
export const BRANCH_INVITE_MAX_ACTIVE = 30;

export type BranchInviteRole = Extract<MemberRole, "manager" | "staff">;
export const BRANCH_INVITE_ROLES: readonly BranchInviteRole[] = ["manager", "staff"];
export const BRANCH_INVITE_ROLE_LABEL: Record<BranchInviteRole, string> = { manager: ROLE_LABEL.manager, staff: ROLE_LABEL.staff };

export type BranchInviteState = "active" | "expired" | "used" | "revoked" | "invalid";
export const BRANCH_INVITE_STATE_LABEL: Record<BranchInviteState, string> = {
  active: "사용 가능",
  expired: "기간 만료",
  used: "사용 완료",
  revoked: "취소됨",
  invalid: "잘못된 링크",
};

export const INVITE_INVALID_MSG = "초대 링크를 찾을 수 없습니다. 링크를 다시 확인해 주세요.";
export const INVITE_EXPIRED_MSG = "초대 링크의 유효기간이 지났습니다. 본사에 새 초대 링크를 요청해 주세요.";
export const INVITE_USED_MSG = "이미 사용된 초대 링크입니다. 본사에 새 초대 링크를 요청해 주세요.";
export const INVITE_REVOKED_MSG = "취소된 초대 링크입니다.";
export const INVITE_ROLE_DENIED_MSG = "초대 권한은 매니저 또는 직원 중에서 골라 주세요.";
export const INVITE_HQ_ONLY_MSG = "프랜차이즈 본사 계정에서만 지점 초대 링크를 만들 수 있습니다.";

/** 초대 권한은 manager · staff 만. 다른 값(owner 등)은 거절. */
export function isInviteRole(v: unknown): v is BranchInviteRole {
  return v === "manager" || v === "staff";
}

/** 토큰 형식(thin_ + 20~64자 base64url). 형식이 안 맞으면 DB 를 조회하지 않는다. */
export function isInviteTokenFormat(token: unknown): token is string {
  return typeof token === "string" && /^thin_[A-Za-z0-9_-]{20,64}$/.test(token);
}

/** 초대 링크 경로(토큰 포함). */
export function inviteJoinPath(token: string): string {
  return `/tablehub/join?invite=${encodeURIComponent(token)}`;
}

/** 지점명 정리: 공백을 하나로 줄이고 앞뒤를 자르고 40자까지. */
export function normalizeBranchName(v: unknown): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
}

export function branchNameProblems(branchName: unknown): string[] {
  const n = normalizeBranchName(branchName);
  if (!n) return ["지점명을 입력해 주세요."];
  if (n.length < 2) return ["지점명을 두 글자 이상 입력해 주세요."];
  return [];
}

/** 만료 일수: 허용 목록(1·3·7·30일)에 없으면 기본 7일. */
export function normalizeInviteTtlDays(v: unknown): number {
  const n = Number(v);
  return (BRANCH_INVITE_TTL_OPTIONS as readonly number[]).includes(n) ? n : BRANCH_INVITE_TTL_DAYS;
}

export function inviteExpiresAtIso(nowMs: number, days: unknown = BRANCH_INVITE_TTL_DAYS): string {
  return new Date(nowMs + normalizeInviteTtlDays(days) * 86400000).toISOString();
}

/** 만들 때만 링크 끝 4자리를 힌트로 남긴다. 화면 목록에는 힌트만 보인다. */
export function maskInviteTokenHint(token: string): string {
  return `••••${String(token ?? "").slice(-4)}`;
}

export function canCreateBranchInviteFor(settings: { accountType?: string } | null | undefined): boolean {
  return !!settings && settings.accountType === "franchise_hq";
}

export function inviteStateMessage(state: BranchInviteState): string {
  if (state === "active") return "초대 링크가 확인되었습니다.";
  if (state === "used") return INVITE_USED_MSG;
  if (state === "revoked") return INVITE_REVOKED_MSG;
  if (state === "expired") return INVITE_EXPIRED_MSG;
  return INVITE_INVALID_MSG;
}

export interface BranchInviteRecord {
  branchName: string;
  role: BranchInviteRole;
  hqStoreId: string;
  expiresAt: string;
  maxUses?: number;
  usedCount?: number;
  status?: "active" | "used" | "revoked";
  tokenHint?: string;
  createdBy?: string;
  createdByMemberId?: string | null;
  createdByRole?: string;
  createdAt?: string;
  usedAt?: string;
  usedByName?: string;
  usedByEmail?: string;
  usedByMemberId?: string;
  branchStoreId?: string;
  revokedAt?: string;
  revokedBy?: string;
}

export interface BranchInviteView {
  id: string;
  branchName: string;
  role: BranchInviteRole;
  state: BranchInviteState;
  expiresAt: string;
  createdAt?: string;
  usedAt?: string;
  usedByName?: string;
  usedByEmail?: string;
  branchStoreId?: string;
  tokenHint?: string;
}

export interface BranchInvitePreview {
  state: BranchInviteState;
  message?: string;
  branchName?: string;
  role?: BranchInviteRole;
  expiresAt?: string;
  brandName?: string;
}

/**
 * 지금 이 초대를 쓸 수 있는 상태인지. 저장된 status 와 만료 시각·사용 횟수를 함께 본다.
 * 사용 횟수가 maxUses(1)에 닿았으면 status 가 아직 active 여도 사용 완료로 본다.
 */
export function inviteStateOf(inv: Partial<BranchInviteRecord>, nowMs: number): BranchInviteState {
  if (inv.status === "revoked") return "revoked";
  if (inv.status === "used" || (inv.usedCount ?? 0) >= (inv.maxUses ?? 1)) return "used";
  const exp = Date.parse(String(inv.expiresAt ?? ""));
  if (!Number.isFinite(exp) || exp <= nowMs) return "expired";
  return "active";
}

export function inviteViewOf(inv: BranchInviteRecord & { id: string }, nowMs: number): BranchInviteView {
  return {
    id: inv.id,
    branchName: inv.branchName,
    role: inv.role,
    state: inviteStateOf(inv, nowMs),
    expiresAt: inv.expiresAt,
    ...(inv.createdAt ? { createdAt: inv.createdAt } : {}),
    ...(inv.usedAt ? { usedAt: inv.usedAt } : {}),
    ...(inv.usedByName ? { usedByName: inv.usedByName } : {}),
    ...(inv.usedByEmail ? { usedByEmail: inv.usedByEmail } : {}),
    ...(inv.branchStoreId ? { branchStoreId: inv.branchStoreId } : {}),
    ...(inv.tokenHint ? { tokenHint: inv.tokenHint } : {}),
  };
}

/** 초대 링크 만료일 표시(한국 시간 yyyy.mm.dd hh:mm). */
export function formatInviteExpiry(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const d = new Date(t + 9 * 3600000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}.${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
