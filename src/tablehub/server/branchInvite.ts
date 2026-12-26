// 프랜차이즈 본사 지점 초대 링크 저장·검증(서버 전용).
// 별도 DB 마이그레이션 없이 기존 th_records(kind=invite) 에 JSONB 로 둔다.
//   - id = invite-<sha256(token) 앞 24자>  → 토큰 원문은 저장하지 않는다(만들 때 한 번만 응답).
//   - store_id = 초대를 만든 본사 매장(hqStoreId)
//   - 한 번 쓰면 status=used, 유효기간이 지나면 expired, 본사가 취소하면 revoked.
// 수락하면 지점 매장(store-xxxxxxxx)과 그 지점에만 배정된 manager/staff 계정을 만든다.
import "server-only";
import { createHash, randomBytes } from "crypto";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { ROLE_LABEL, type StoreId, type StoreSettings } from "../lib/types";
import { STORE_IDS, defaultSettings, isCustomStoreId } from "../lib/stores";
import { emailTypo } from "../lib/validate";
import {
  BRANCH_INVITE_MAX_ACTIVE, branchNameProblems, canCreateBranchInviteFor, inviteExpiresAtIso, inviteJoinPath,
  inviteStateMessage, inviteStateOf, inviteViewOf, isInviteRole, isInviteTokenFormat, maskInviteTokenHint,
  normalizeBranchName, normalizeInviteTtlDays, type BranchInvitePreview, type BranchInviteRecord, type BranchInviteRole,
  type BranchInviteView,
} from "../lib/branchInvite";
import { toRow } from "./db";
import { addNotice } from "./notice";
import { hashPassword, memberIdOf, normEmail } from "./authCore";
import { getMemberRow, type MemberData, type Who } from "./auth";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
/** 초대 토큰의 저장 id. 원문 대신 해시 앞 24자만 기록한다. */
export const inviteIdOf = (token: string) => `invite-${sha256(token).slice(0, 24)}`;
const settingsIdOf = (storeId: string) => `settings-${storeId}`;

async function settingsOf(storeId: string): Promise<Partial<StoreSettings> | null> {
  const { data } = await createSupabaseServiceClient().from("th_records").select("data").eq("id", settingsIdOf(storeId)).eq("kind", "settings").maybeSingle();
  return (data?.data as Partial<StoreSettings> | undefined) ?? null;
}

async function newBranchStoreId(): Promise<string> {
  const svc = createSupabaseServiceClient();
  for (let i = 0; i < 5; i++) {
    const id = `store-${randomBytes(4).toString("hex")}`;
    const { data } = await svc.from("th_records").select("id").eq("id", settingsIdOf(id)).maybeSingle();
    if (!data) return id;
  }
  throw new Error("지점 매장 번호를 만들지 못했습니다. 다시 시도해 주세요.");
}

export interface CreateBranchInviteInput { hqStoreId: string; branchName?: unknown; role?: unknown; expiresInDays?: unknown }
export interface CreateBranchInviteResult { id: string; token: string; path: string; branchName: string; role: BranchInviteRole; expiresAt: string; maxUses: number }

/** 지점 초대 링크를 만든다. 토큰 원문은 이 응답에서 한 번만 돌려준다. */
export async function createBranchInvite(w: Who, input: CreateBranchInviteInput): Promise<CreateBranchInviteResult> {
  if (!w.stores.includes(input.hqStoreId as StoreId)) throw new Error("매장을 선택해 주세요.");
  const hqStoreId = input.hqStoreId as StoreId;
  const settings = await settingsOf(hqStoreId);
  if (!canCreateBranchInviteFor(settings)) throw new Error("프랜차이즈 본사 계정에서만 지점 초대 링크를 만들 수 있습니다.");
  const branchName = normalizeBranchName(input.branchName);
  const problems = branchNameProblems(branchName);
  if (problems.length) throw new Error(problems.join(" "));
  if (!isInviteRole(input.role)) throw new Error("초대 권한은 매니저 또는 직원 중에서 골라 주세요.");
  const role = input.role;
  const days = normalizeInviteTtlDays(input.expiresInDays);
  const svc = createSupabaseServiceClient();
  const { count, error: countErr } = await svc.from("th_records").select("id", { count: "exact", head: true }).eq("kind", "invite").eq("store_id", hqStoreId).eq("data->>status", "active");
  if (countErr) throw new Error(countErr.message);
  if ((count ?? 0) >= BRANCH_INVITE_MAX_ACTIVE) throw new Error("사용 가능한 초대 링크가 너무 많습니다. 쓰지 않는 링크를 취소한 뒤 다시 만들어 주세요.");
  const token = `thin_${randomBytes(24).toString("base64url")}`;
  const id = inviteIdOf(token);
  const now = Date.now();
  const data: BranchInviteRecord = {
    branchName, role, hqStoreId, expiresAt: inviteExpiresAtIso(now, days), maxUses: 1, usedCount: 0, status: "active",
    tokenHint: maskInviteTokenHint(token), createdBy: w.name, createdByMemberId: w.memberId ?? null, createdByRole: w.role,
    createdAt: new Date(now).toISOString(),
  };
  const row = toRow({ id, kind: "invite", storeId: hqStoreId, ...data } as never, w.name);
  const { error } = await svc.from("th_records").insert(row);
  if (error) throw new Error(error.message);
  return { id, token, path: inviteJoinPath(token), branchName, role, expiresAt: data.expiresAt, maxUses: 1 };
}

/** 본사 매장이 만든 초대 링크 목록(최근 50건, 토큰 해시·원문은 내보내지 않는다). */
export async function listBranchInvites(w: Who, hqStoreId: string): Promise<BranchInviteView[]> {
  if (!w.stores.includes(hqStoreId as StoreId)) throw new Error("매장을 선택해 주세요.");
  const { data, error } = await createSupabaseServiceClient().from("th_records").select("id,data,created_at").eq("kind", "invite").eq("store_id", hqStoreId).order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error(error.message);
  const now = Date.now();
  return ((data ?? []) as { id: string; data: BranchInviteRecord; created_at: string }[]).map((r) => inviteViewOf({ ...r.data, id: r.id, createdAt: r.data.createdAt ?? r.created_at }, now));
}

/** 초대 링크 취소. 본사 매장 담당자(대표·마스터)만. 이미 사용된 링크는 취소할 수 없다. */
export async function revokeBranchInvite(w: Who, id: string): Promise<BranchInviteView> {
  const svc = createSupabaseServiceClient();
  const { data, error } = await svc.from("th_records").select("id,store_id,data").eq("id", String(id)).eq("kind", "invite").maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("초대 링크를 찾지 못했습니다.");
  if (!w.stores.includes(data.store_id as StoreId)) throw new Error("매장을 선택해 주세요.");
  const inv = data.data as BranchInviteRecord;
  if (inv.status === "used" || inviteStateOf(inv, Date.now()) === "used") throw new Error("이미 사용된 초대 링크는 취소할 수 없습니다.");
  const nowIso = new Date().toISOString();
  const next: BranchInviteRecord = { ...inv, status: "revoked", revokedAt: nowIso, revokedBy: w.name };
  const { error: uErr } = await svc.from("th_records").update({ data: next, updated_at: nowIso }).eq("id", data.id).eq("kind", "invite");
  if (uErr) throw new Error(uErr.message);
  return inviteViewOf({ ...next, id: data.id }, Date.now());
}

/** 초대 링크 미리보기(로그인 전). 쓸 수 있는 링크면 지점명·권한·만료일만 돌려준다. */
export async function previewBranchInvite(token: string, nowMs = Date.now()): Promise<BranchInvitePreview> {
  if (!isInviteTokenFormat(token)) return { state: "invalid", message: inviteStateMessage("invalid") };
  const svc = createSupabaseServiceClient();
  let data: { id: string; data: BranchInviteRecord } | null = null;
  try {
    const r = await svc.from("th_records").select("id,data").eq("id", inviteIdOf(token)).eq("kind", "invite").maybeSingle();
    if (r.error) throw new Error(r.error.message);
    data = (r.data as { id: string; data: BranchInviteRecord } | null) ?? null;
  } catch {
    return { state: "invalid", message: "초대 링크를 확인하지 못했습니다. 잠시 후 다시 확인해 주세요." };
  }
  if (!data) return { state: "invalid", message: inviteStateMessage("invalid") };
  const inv = data.data;
  const state = inviteStateOf(inv, nowMs);
  if (state !== "active") return { state, message: inviteStateMessage(state) };
  const hq = await settingsOf(inv.hqStoreId).catch(() => null);
  const brandName = (hq?.brandName || "").trim();
  return { state: "active", branchName: inv.branchName, role: inv.role, expiresAt: inv.expiresAt, ...(brandName ? { brandName } : {}) };
}

export interface AcceptBranchInviteInput { name?: unknown; email?: unknown; password?: unknown; phone?: unknown }
export interface AcceptBranchInviteResult { memberId: string; branchStoreId: StoreId; branchName: string; role: BranchInviteRole; hqStoreId: StoreId }

/**
 * 초대 수락: 1회용 링크를 먼저 "사용 완료"로 조건부로 바꾼 뒤(동시 2건 중 하나만 성공),
 * 지점 매장(store-xxxxxxxx)과 그 지점 하나에만 배정된 승인 계정을 만든다.
 * 중간에 실패하면 초대 상태를 되돌리고 만든 행을 지운다.
 */
export async function acceptBranchInvite(token: string, input: AcceptBranchInviteInput, nowMs = Date.now()): Promise<AcceptBranchInviteResult> {
  if (!isInviteTokenFormat(token)) throw new Error("초대 링크가 올바르지 않습니다.");
  const svc = createSupabaseServiceClient();
  const inviteId = inviteIdOf(token);
  const { data: row, error } = await svc.from("th_records").select("*").eq("id", inviteId).eq("kind", "invite").maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) throw new Error(inviteStateMessage("invalid"));
  const inv = (row.data ?? {}) as BranchInviteRecord;
  const state = inviteStateOf(inv, nowMs);
  if (state !== "active") throw new Error(inviteStateMessage(state));

  const email = normEmail(String(input.email ?? ""));
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) throw new Error("이메일 주소를 확인해 주세요.");
  const typo = emailTypo(email);
  if (typo) throw new Error(`이메일 도메인을 확인해 주세요. ${typo}`);
  if (typeof input.password !== "string" || input.password.length < 8 || input.password.length > 72) throw new Error("비밀번호는 8자 이상으로 정해 주세요.");
  const name = String(input.name ?? "").trim().slice(0, 30);
  if (name.length < 2) throw new Error("이름을 입력해 주세요.");
  const phone = String(input.phone ?? "").replace(/\D/g, "").slice(0, 11) || undefined;

  const memberId = memberIdOf(email);
  const prev = await getMemberRow(memberId).catch(() => null);
  if (prev) throw new Error(prev.data.status === "rejected" ? "사용할 수 없는 이메일입니다. 본사에 문의해 주세요." : "이미 가입된 이메일입니다. 「로그인」에서 들어와 주세요.");

  const hqStoreId = inv.hqStoreId as StoreId;
  if (!STORE_IDS.includes(hqStoreId) && !isCustomStoreId(hqStoreId)) throw new Error(inviteStateMessage("invalid"));
  const branchStoreId = (await newBranchStoreId()) as StoreId;
  const nowIso = new Date(nowMs).toISOString();

  // 1회용: status 가 active 일 때만 used 로 바꾼다. 다른 요청이 먼저 바꿨으면 0건 → 실패.
  const claimedData: BranchInviteRecord = {
    ...inv, status: "used", usedCount: (inv.usedCount ?? 0) + 1, usedAt: nowIso, usedByName: name, usedByEmail: email, usedByMemberId: memberId, branchStoreId,
  };
  const { data: claimed, error: claimErr } = await svc.from("th_records").update({ data: claimedData, updated_at: nowIso }).eq("id", inviteId).eq("kind", "invite").eq("data->>status", "active").select("id");
  if (claimErr) throw new Error(claimErr.message);
  if (!claimed || !claimed.length) throw new Error(inviteStateMessage("used"));

  const restoreInvite = async () => {
    await svc.from("th_records").update({ data: inv, updated_at: new Date().toISOString() }).eq("id", inviteId).eq("kind", "invite");
  };

  // 2) 지점 매장 설정 (브랜드 카테고리만 물려받고, 다른 지점 데이터는 물려받지 않는다)
  const hqSettings = (await settingsOf(hqStoreId).catch(() => null)) ?? {};
  const settings: StoreSettings = {
    ...defaultSettings(branchStoreId),
    id: settingsIdOf(branchStoreId), kind: "settings", storeId: branchStoreId,
    storeName: inv.branchName,
    customStore: true,
    accountType: "store_owner",
    parentStoreId: hqStoreId,
    branchInviteId: inviteId,
    ...(hqSettings.brandName ? { brandName: hqSettings.brandName } : {}),
    ...(hqSettings.expenseCategories?.length ? { expenseCategories: [...hqSettings.expenseCategories] } : {}),
    ...(hqSettings.categoryPreset ? { categoryPreset: hqSettings.categoryPreset } : {}),
    ...(hqSettings.categoryPresetLabel ? { categoryPresetLabel: hqSettings.categoryPresetLabel } : {}),
  };
  try {
    const { error: sErr } = await svc.from("th_records").insert(toRow(settings, name));
    if (sErr) throw new Error(sErr.message);
  } catch (e) {
    await restoreInvite().catch(() => undefined);
    throw e;
  }

  // 3) 지점 계정: 이 지점 매장(storeId) 하나에만 배정·초대한 권한(manager/staff)으로 승인
  const member: MemberData = { email, name, phone, stores: [branchStoreId], reqRole: inv.role, role: inv.role, status: "approved", ...hashPassword(String(input.password)), decidedAt: nowIso };
  try {
    const { error: mErr } = await svc.from("th_records").insert({ id: memberId, kind: "member", store_id: branchStoreId, data: member, dedup_key: email, created_by: name, updated_at: nowIso });
    if (mErr) throw new Error(mErr.message);
  } catch (e) {
    await Promise.resolve(svc.from("th_records").delete().eq("id", settings.id).eq("kind", "settings")).catch(() => undefined);
    await restoreInvite().catch(() => undefined);
    throw e;
  }

  // 4) 초대한 본사 계정(가입 계정)의 매장 목록에 새 지점을 더한다 → 본사에서 지점을 함께 본다.
  if (inv.createdByMemberId) {
    const inviter = await getMemberRow(inv.createdByMemberId).catch(() => null);
    if (inviter) {
      const stores = [...new Set([...(inviter.data.stores ?? []), branchStoreId])];
      await svc.from("th_records").update({ data: { ...inviter.data, stores }, updated_at: nowIso }).eq("id", inviter.id);
    }
  }

  await addNotice(hqStoreId, "지점 초대 수락", `${name} 님이 ${inv.branchName} 지점(${ROLE_LABEL[inv.role]}) 초대를 수락했습니다.`, name, "/tablehub/stores");
  return { memberId, branchStoreId, branchName: inv.branchName, role: inv.role, hqStoreId };
}
