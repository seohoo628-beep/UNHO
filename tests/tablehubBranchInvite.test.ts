// 프랜차이즈 본사 지점 초대 링크(2026-12-26 베타 마감):
// 토큰 형식·지점명 검증·권한(manager/staff)·만료·1회용 상태 전이를 순수 함수로 못 박고,
// 서버·화면 소스가 같은 규칙을 쓰는지 확인한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BRANCH_INVITE_ROLE_LABEL, BRANCH_INVITE_ROLES, BRANCH_INVITE_STATE_LABEL, BRANCH_INVITE_TTL_DAYS,
  branchNameProblems, canCreateBranchInviteFor, formatInviteExpiry, inviteExpiresAtIso, inviteJoinPath,
  inviteStateMessage, inviteStateOf, inviteViewOf, isInviteRole, isInviteTokenFormat, maskInviteTokenHint,
  normalizeBranchName, normalizeInviteTtlDays, type BranchInviteRecord,
} from "../src/tablehub/lib/branchInvite";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const NOW = Date.parse("2026-12-26T09:00:00.000Z");
const FUTURE = new Date(NOW + 3 * 86400000).toISOString();
const PAST = new Date(NOW - 1000).toISOString();
const baseInvite = (p: Partial<BranchInviteRecord> = {}): BranchInviteRecord => ({
  branchName: "한옥식당 홍대점", role: "manager", hqStoreId: "store-ab12cd34", expiresAt: FUTURE, maxUses: 1, usedCount: 0, status: "active", ...p,
});

test("초대 토큰 형식: thin_ + 20~64자만 통과(형식이 틀리면 DB 조회 전에 거절)", () => {
  assert.equal(isInviteTokenFormat("thin_" + "A".repeat(32)), true);
  assert.equal(isInviteTokenFormat("thin_" + "aZ09-_".repeat(5)), true);
  assert.equal(isInviteTokenFormat("thin_short"), false);
  assert.equal(isInviteTokenFormat("th_aaaaaaaaaaaaaaaaaaaaaaaaaa"), false);
  assert.equal(isInviteTokenFormat("thin_" + "A".repeat(65)), false);
  assert.equal(isInviteTokenFormat("thin_" + "A".repeat(32) + " "), false);
  assert.equal(isInviteTokenFormat(""), false);
  assert.equal(isInviteTokenFormat(null), false);
  assert.equal(isInviteTokenFormat(123), false);
  const token = "thin_" + "B".repeat(32);
  assert.equal(inviteJoinPath(token), `/tablehub/join?invite=${token}`);
});

test("지점명: 공백 정리·40자 제한·빈 값/한 글자 거절", () => {
  assert.equal(normalizeBranchName("  한옥식당   홍대점 "), "한옥식당 홍대점");
  assert.deepEqual(branchNameProblems(""), ["지점명을 입력해 주세요."]);
  assert.deepEqual(branchNameProblems("   "), ["지점명을 입력해 주세요."]);
  assert.deepEqual(branchNameProblems("가"), ["지점명을 두 글자 이상 입력해 주세요."]);
  assert.deepEqual(branchNameProblems("한옥식당 홍대점"), []);
  assert.equal(normalizeBranchName("가".repeat(60)).length, 40);
});

test("초대 권한은 manager·staff 두 가지뿐(owner 승격 불가)", () => {
  assert.deepEqual([...BRANCH_INVITE_ROLES], ["manager", "staff"]);
  assert.equal(isInviteRole("manager"), true);
  assert.equal(isInviteRole("staff"), true);
  assert.equal(isInviteRole("owner"), false);
  assert.equal(isInviteRole("master"), false);
  assert.equal(isInviteRole("admin"), false);
  assert.equal(isInviteRole(""), false);
  assert.equal(isInviteRole(null), false);
  assert.equal(BRANCH_INVITE_ROLE_LABEL.manager, "매니저");
  assert.equal(BRANCH_INVITE_ROLE_LABEL.staff, "직원");
});

test("만료일: 허용 1·3·7·30일, 그 밖은 기본 7일", () => {
  assert.equal(normalizeInviteTtlDays(1), 1);
  assert.equal(normalizeInviteTtlDays("3"), 3);
  assert.equal(normalizeInviteTtlDays(30), 30);
  assert.equal(normalizeInviteTtlDays(2), BRANCH_INVITE_TTL_DAYS);
  assert.equal(normalizeInviteTtlDays("999"), 7);
  assert.equal(normalizeInviteTtlDays(undefined), 7);
  assert.equal(inviteExpiresAtIso(NOW, 7), new Date(NOW + 7 * 86400000).toISOString());
  assert.equal(formatInviteExpiry("2027-01-02T00:00:00.000Z"), "2027.01.02 09:00"); // 한국 시간
});

test("1회용·만료 상태: active → used / expired / revoked 로만 바뀐다", () => {
  assert.equal(inviteStateOf(baseInvite(), NOW), "active");
  // 한 번 쓰면(usedCount 1) status 가 아직 active 여도 사용 완료
  assert.equal(inviteStateOf(baseInvite({ usedCount: 1 }), NOW), "used");
  assert.equal(inviteStateOf(baseInvite({ status: "used" }), NOW), "used");
  assert.equal(inviteStateOf(baseInvite({ status: "revoked" }), NOW), "revoked");
  assert.equal(inviteStateOf(baseInvite({ status: "revoked", usedCount: 1 }), NOW), "revoked");
  // 만료 시각이 지나면 active 여도 expired, 시각이 정확히 같으면 만료
  assert.equal(inviteStateOf(baseInvite({ expiresAt: PAST }), NOW), "expired");
  assert.equal(inviteStateOf(baseInvite({ expiresAt: new Date(NOW).toISOString() }), NOW), "expired");
  assert.equal(inviteStateOf(baseInvite({ expiresAt: "not-a-date" }), NOW), "expired");
  // 사용 완료가 만료보다 우선한다(이미 쓴 링크는 "이미 사용된")
  assert.equal(inviteStateOf(baseInvite({ usedCount: 1, expiresAt: PAST }), NOW), "used");
  // 상태별 안내 문구
  assert.ok(inviteStateMessage("used").includes("이미 사용된"));
  assert.ok(inviteStateMessage("expired").includes("유효기간"));
  assert.ok(inviteStateMessage("revoked").includes("취소된"));
  assert.ok(inviteStateMessage("invalid").includes("찾을 수 없습니다"));
  for (const s of ["active", "expired", "used", "revoked", "invalid"] as const) assert.ok(inviteStateMessage(s).length > 0);
  assert.equal(BRANCH_INVITE_STATE_LABEL.active, "사용 가능");
  assert.equal(BRANCH_INVITE_STATE_LABEL.used, "사용 완료");
});

test("목록 표시: 토큰 원문·해시 없이 힌트 끝 4자리와 상태만 보여 준다", () => {
  assert.equal(maskInviteTokenHint("thin_abcdefgWXYZ"), "••••WXYZ");
  const v = inviteViewOf({ ...baseInvite({ tokenHint: "••••WXYZ", usedAt: "2026-12-27T00:00:00.000Z", usedByName: "김지점" }), id: "invite-abc" }, NOW);
  assert.equal(v.state, "active");
  assert.equal(v.tokenHint, "••••WXYZ");
  assert.equal(v.usedByName, "김지점");
  assert.equal("tokenHash" in v, false);
  assert.equal(JSON.stringify(v).includes("thin_"), false);
});

test("본사(프랜차이즈)만 초대 가능: accountType=franchise_hq", () => {
  assert.equal(canCreateBranchInviteFor({ accountType: "franchise_hq" }), true);
  assert.equal(canCreateBranchInviteFor({ accountType: "store_owner" }), false);
  assert.equal(canCreateBranchInviteFor({}), false);
  assert.equal(canCreateBranchInviteFor(null), false);
  assert.equal(canCreateBranchInviteFor(undefined), false);
});

test("소스: 서버 액션·초대 수락이 1회용·매장 하나 배정·권한 고정을 지킨다", () => {
  const actions = src("../src/tablehub/server/actions.ts");
  const ops = src("../src/tablehub/server/branchInvite.ts");
  for (const n of ["thInviteCreate", "thInviteList", "thInviteRevoke", "thInvitePreview", "thInviteAccept"]) assert.ok(actions.includes(`export async function ${n}(`), n);
  for (const n of ["thInviteCreate", "thInviteList", "thInviteRevoke"]) {
    const i = actions.indexOf(`export async function ${n}(`);
    assert.ok(actions.slice(i, i + 400).includes('requireLive("settings")'), n);
  }
  // 만들기: 본사 매장 + franchise_hq + manager/staff + 허용 TTL + 해시 id + 원문 1회 반환
  for (const k of ["canCreateBranchInviteFor(settings)", "isInviteRole(input.role)", "normalizeInviteTtlDays(input.expiresInDays)", "inviteIdOf(token)", "inviteJoinPath(token)", 'kind: "invite"']) assert.ok(ops.includes(k), k);
  assert.ok(ops.includes('randomBytes(24).toString("base64url")'));
  // 수락: 조건부 update(status active → used)로 1회용 보장, 지점 매장 하나만 배정, role 그대로, 승인 상태
  assert.ok(ops.includes('.eq("data->>status", "active").select("id")'));
  assert.ok(ops.includes("stores: [branchStoreId]"));
  assert.ok(ops.includes("role: inv.role"));
  assert.ok(ops.includes("status: \"approved\""));
  assert.ok(ops.includes("parentStoreId: hqStoreId"));
  // 수락은 로그인시키지만, 다른 매장 배정은 절대 넣지 않는다
  assert.ok(actions.includes("setSessionCookie(r.memberId)"));
  assert.equal(ops.includes("stores: inv"), false);
  // 회수·취소: 이미 사용된 링크는 취소 불가, 남의 매장 초대는 못 건드림
  assert.ok(ops.includes("w.stores.includes(data.store_id as StoreId)"));
  assert.ok(ops.includes('inv.status === "used"'));
  // 목록에는 토큰 해시·원문을 내보내지 않는다(inviteViewOf 만 거쳐 반환)
  assert.ok(ops.includes("inviteViewOf("));
  assert.equal(ops.includes("tokenHash"), false);
});

test("소스: 본사 화면(초대 링크 만들기·복사·취소)과 초대 수락 화면", () => {
  const stores = src("../src/app/tablehub/stores/page.tsx");
  assert.ok(stores.includes("BranchInviteCard"));
  assert.equal(stores.includes("지점 초대 링크 발급 준비 중"), false);
  const card = src("../src/tablehub/components/BranchInviteCard.tsx");
  for (const k of ["thInviteCreate", "thInviteList", "thInviteRevoke", "지점 초대 링크 만들기", "링크 복사", "navigator.clipboard.writeText", "1회용", "만료", "매니저", "직원", "취소"]) assert.ok(card.includes(k), k);
  // 권한 선택지는 manager·staff 뿐
  assert.equal(card.includes('v: "owner"'), false);
  const join = src("../src/app/tablehub/join/JoinClient.tsx");
  for (const k of ["thInvitePreview", "thInviteAccept", "초대 수락하고 시작하기", "지점 매장에만 연결", "다른 지점의 매출·장부·직원 정보는 볼 수 없습니다", "1회용 초대"]) assert.ok(join.includes(k), k);
  const page = src("../src/app/tablehub/join/page.tsx");
  assert.ok(page.includes("inviteToken"));
  assert.ok(page.includes("지점 초대 · TABLEHUB")); // 메타태그에 지점명·토큰 노출 없음
  // 목록·수락 화면 CSS
  const css = src("../src/app/tablehub/tablehub.css");
  for (const k of [".th-binv", ".th-binv-created", ".th-binv-url", ".th-invmeta", ".th-invjoin"]) assert.ok(css.includes(k), k);
});
