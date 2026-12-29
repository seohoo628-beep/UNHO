// 테이블허브 멀티테넌트 격리 전수 감사(2026-12-26 베타 마감):
// 1) 매장 스코프·역할 권한·기록 종류별 쓰기 권한·부트스트랩 필터를 순수 함수로 못 박는다.
// 2) /tablehub 서버 액션 전수(export async function)를 훑어 매장 스코프/권한 가드가 없는 새 액션이 생기면 실패한다.
// 3) 지점 초대·POS 키·구글 로그인 등 서버 파일의 격리 규칙을 소스 수준으로 확인한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ATTENDANCE_WRITE_DENIED_MSG, NEED_MSG, STORE_MSG, SYSTEM_KINDS, UI_WRITE_DENIED_MSG,
  kindWriteError, needError, storeAccessError, visibleRecordsFor,
} from "../src/tablehub/lib/tenant";
import { canSeeStore, scopedStores, validStoreIds } from "../src/tablehub/lib/stores";
import { parsePosKeyStoreId } from "../src/tablehub/lib/posSyncAuth";
import type { AnyRecord, Attendance, Role, StoreId, Tx } from "../src/tablehub/lib/types";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const actions = src("../src/tablehub/server/actions.ts");

const tx = (id: string, storeId: string, amount = 1000): Tx => ({ id, kind: "tx", storeId: storeId as StoreId, date: "2026-12-26", type: "매출", channel: "홀", category: "매장 매출", amount });
const att = (id: string, storeId: string, staffName: string, memberId?: string): Attendance => ({
  id, kind: "attendance", storeId: storeId as StoreId, staffId: memberId ? `user-${memberId}` : `s-${id}`, ...(memberId ? { memberId } : {}), staffName, date: "2026-12-26", inAt: "2026-12-26T00:00:00.000Z", verify: "검증됨",
});
const rec = (r: unknown) => r as AnyRecord;

test("매장 스코프 가드: 배정된 매장만 통과, 다른 매장·빈 값은 거절", () => {
  assert.equal(storeAccessError(["daewoon"], "daewoon"), null);
  assert.equal(storeAccessError(["daewoon", "store-ab12cd34"], "store-ab12cd34"), null);
  assert.equal(storeAccessError(["daewoon"], "black"), STORE_MSG);
  assert.equal(storeAccessError(["daewoon"], "store-ab12cd34"), STORE_MSG);
  assert.equal(storeAccessError(["store-ab12cd34"], "store-ab12cd35"), STORE_MSG);
  assert.equal(storeAccessError(["daewoon"], ""), STORE_MSG);
  assert.equal(storeAccessError(["daewoon"], null), STORE_MSG);
  assert.equal(storeAccessError([], "daewoon"), STORE_MSG);
  assert.equal(storeAccessError(null, "daewoon"), STORE_MSG);
  assert.equal(storeAccessError(undefined, "daewoon"), STORE_MSG);
});

test("역할 권한 가드: 직원<매니저<대표<마스터, 기능별 요구 권한", () => {
  assert.equal(needError("staff", undefined), null);
  assert.equal(needError("staff", "staff"), NEED_MSG.staff);
  assert.equal(needError("staff", "settings"), NEED_MSG.settings);
  assert.equal(needError("staff", "members"), NEED_MSG.members);
  assert.equal(needError("manager", "staff"), null);
  assert.equal(needError("manager", "settings"), NEED_MSG.settings);
  assert.equal(needError("owner", "staff"), null);
  assert.equal(needError("owner", "settings"), null);
  assert.equal(needError("owner", "members"), NEED_MSG.members);
  assert.equal(needError("master", "members"), null);
  assert.equal(needError("master", "settings"), null);
  assert.equal(needError("guest", "staff"), NEED_MSG.staff);
});

test("기록 종류별 쓰기 권한: 직원은 설정·직원·근무표·근태·시스템 기록을 쓸 수 없다", () => {
  // 직원이 직접 쓸 수 있는 것: 예약·식자재·체크리스트 등 일반 업무 기록
  for (const kind of ["reservation", "ingredient", "recipe", "stockcount", "checkTemplate", "checkItem", "review", "content", "table"]) {
    assert.equal(kindWriteError("staff", kind), null, `staff 가 ${kind} 를 쓸 수 있어야 합니다`);
  }
  // 장부 기록(tx·fixed·batch·template·vendor·cashcount·posmonth·poshourly)은 대표(owner·master)만 — 매니저·직원 모두 차단(2026-12-29).
  for (const kind of ["tx", "fixed", "batch", "template", "vendor", "cashcount", "posmonth", "poshourly"]) {
    for (const role of ["staff", "manager", "guest"] as Role[]) assert.equal(kindWriteError(role, kind), "대표 권한만 열람할 수 있습니다.", `${role} ${kind}`);
    for (const role of ["owner", "master"] as Role[]) assert.equal(kindWriteError(role, kind), null, `${role} ${kind}`);
  }
  // 직원이 못 쓰는 것
  for (const kind of ["settings", "staff", "shift", "attendance"]) assert.ok(kindWriteError("staff", kind), `staff 는 ${kind} 쓰기 차단`);
  assert.equal(kindWriteError("staff", "attendance"), ATTENDANCE_WRITE_DENIED_MSG);
  assert.equal(kindWriteError("staff", "settings"), NEED_MSG.settings);
  assert.equal(kindWriteError("staff", "staff"), NEED_MSG.staff);
  // 매니저: 직원·근무표·근태는 쓰되 설정은 못 쓴다
  for (const kind of ["staff", "shift", "attendance"]) assert.equal(kindWriteError("manager", kind), null);
  assert.equal(kindWriteError("manager", "settings"), NEED_MSG.settings);
  assert.equal(kindWriteError("owner", "settings"), null);
  assert.equal(kindWriteError("master", "settings"), null);
  // 시스템 기록(계정·사진·푸시·알림·포스키·감사·QR카드·초대 토큰)은 누구도 화면 저장(thSave)으로 못 만든다
  for (const k of ["member", "photo", "push", "notice", "poskey", "audit", "qrcard", "invite"]) {
    assert.ok((SYSTEM_KINDS as readonly string[]).includes(k), `SYSTEM_KINDS 에 ${k}`);
    for (const role of ["staff", "manager", "owner", "master"] as Role[]) {
      assert.equal(kindWriteError(role, k), UI_WRITE_DENIED_MSG, `${role} ${k}`);
    }
  }
  assert.equal(kindWriteError("staff", "invite"), UI_WRITE_DENIED_MSG); // 초대 토큰은 화면 저장으로 못 만든다
  // 매니저 전용 민감 기록(배달 정산·메뉴 원가·위생 서류): 직원은 쓰지도, 화면으로 받지도 못한다
  for (const kind of ["dlvsettle", "menucost", "compliance"]) {
    assert.equal(kindWriteError("staff", kind), NEED_MSG.staff);
    assert.equal(kindWriteError("manager", kind), null);
    assert.equal(kindWriteError("owner", kind), null);
  }
});

test("부트스트랩 필터: 내 매장만 내려가고, 직원은 직원 명부·타 직원 근태를 절대 못 본다", () => {
  const records = [
    rec(tx("tx-d1", "daewoon")),
    rec(tx("tx-b1", "black")),
    rec({ id: "staff-1", kind: "staff", storeId: "daewoon", name: "박직원", role: "홀", wageType: "시급", wage: 11000, active: true }),
    rec(att("att-own", "daewoon", "김직원", "member-a")),
    rec(att("att-other", "daewoon", "박직원", "member-b")),
    rec(att("att-black", "black", "김직원", "member-a")),
    rec({ id: "cmp-1", kind: "compliance", storeId: "daewoon", name: "보건증" }),
  ];
  const staffView = visibleRecordsFor({ role: "staff", stores: ["daewoon"], name: "김직원", memberId: "member-a" }, records).map((r) => r.id).sort();
  assert.deepEqual(staffView, ["att-own"]); // 다른 매장(tx-b1·att-black)·직원 명부(staff-1)·타 직원 근태(att-other)·매니저 전용(cmp-1)·장부(tx-d1: 대표 권한 전용)는 0건

  const managerView = visibleRecordsFor({ role: "manager", stores: ["daewoon"], name: "박매니저", memberId: "member-m" }, records).map((r) => r.id).sort();
  assert.deepEqual(managerView, ["att-other", "att-own", "cmp-1", "staff-1"]); // 매니저에게도 장부(tx-d1)는 내려가지 않는다

  const ownerView = visibleRecordsFor({ role: "owner", stores: ["daewoon"], name: "최대표" }, records).map((r) => r.id).sort();
  assert.deepEqual(ownerView, ["att-other", "att-own", "cmp-1", "staff-1", "tx-d1"]); // 대표(owner)는 장부를 본다

  // 마스터라도 배정된 매장 밖은 없음(마스터 배정에는 전체 매장이 들어 있음)
  const masterView = visibleRecordsFor({ role: "master", stores: ["daewoon", "black"], name: "최운호" }, records);
  assert.ok(masterView.some((r) => r.id === "tx-b1") && masterView.some((r) => r.id === "att-black"));
  assert.equal(masterView.length, 7);

  // 게스트(배정 매장 없음)는 한 건도 못 본다
  assert.deepEqual(visibleRecordsFor({ role: "guest", stores: [], name: "게스트" }, records), []);

  // 새 지점 계정: 지점 매장 하나만 배정 → 다른 지점·본사 기록은 0건(장부 tx 는 매니저에게 내려가지 않는다)
  const branchRecords = [...records, rec(tx("tx-branch", "store-ab12cd34")), rec({ id: "resv-branch", kind: "reservation", storeId: "store-ab12cd34", date: "2026-12-26", time: "18:00", name: "예약자", party: 2, channel: "전화", status: "확정" })];
  const branchView = visibleRecordsFor({ role: "manager", stores: ["store-ab12cd34"], name: "이지점", memberId: "member-z" }, branchRecords).map((r) => r.id);
  assert.deepEqual(branchView, ["resv-branch"]);
  const branchOwner = visibleRecordsFor({ role: "owner", stores: ["store-ab12cd34"], name: "지점 대표" }, branchRecords).map((r) => r.id);
  assert.deepEqual(branchOwner.sort(), ["resv-branch", "tx-branch"]);
});

test("계정 매장 목록 정규화: 기본 4매장 + store-xxxx 만 허용, 중복·모르는 값은 버린다", () => {
  assert.deepEqual(validStoreIds(["daewoon", "store-ab12cd34", "daewoon", "nope", "", null, 7, "store-X"]), ["daewoon", "store-ab12cd34"]);
  assert.deepEqual(validStoreIds(null), []);
  assert.deepEqual(validStoreIds(undefined), []);
  // 지점 계정이 다른 지점 id 를 배정에 넣을 수 없다(배정 목록은 서버가 정한다)
  assert.equal(canSeeStore("manager", ["store-ab12cd34"], "store-ab12cd35"), false);
  assert.equal(canSeeStore("manager", ["store-ab12cd34"], "daewoon"), false);
  assert.equal(canSeeStore("manager", ["store-ab12cd34"], "store-ab12cd34"), true);
  assert.deepEqual(scopedStores("staff", ["daewoon", "store-ab12cd34", "nope"]), ["daewoon", "store-ab12cd34"]);
});

test("POS 연동 키 파싱: 기본 매장과 새 지점(store-xxxx) 키를 모두 읽고, 모르는 매장은 거절", () => {
  const rnd = "A".repeat(24);
  assert.equal(parsePosKeyStoreId(`thp_daewoon_${rnd}`), "daewoon");
  assert.equal(parsePosKeyStoreId(`thp_black_${rnd}`), "black");
  assert.equal(parsePosKeyStoreId(`thp_store-ab12cd34_${rnd}`), "store-ab12cd34");
  assert.equal(parsePosKeyStoreId(`thp_other_${rnd}`), null);
  assert.equal(parsePosKeyStoreId(`thp_store-AB12_${rnd}`), null);
  assert.equal(parsePosKeyStoreId(`thp_daewoon_short`), null);
  assert.equal(parsePosKeyStoreId(""), null);
});

test("전수 스캔: 모든 테이블허브 서버 액션에 매장 스코프 또는 권한 가드가 있다", () => {
  const names = [...actions.matchAll(/export async function (\w+)\(/g)].map((m) => m[1]);
  assert.ok(names.length >= 44, `서버 액션 ${names.length}개를 찾았습니다`);
  const blockOf = (name: string) => {
    const start = actions.indexOf(`export async function ${name}(`);
    assert.ok(start >= 0, name);
    const next = actions.indexOf("\nexport ", start + 1);
    return actions.slice(start, next < 0 ? undefined : next);
  };
  // 매장 스코프가 없는 것이 정상인 액션(본인 계정·공개 인증·AI 읽기 전용)
  const NO_STORE_SCOPE = new Set([
    "thReadReceipt", "thReadSalesReceipt", "thReadBizCert", "thReadPhoto", "thAiText",
    "thPushInfo", "thAuthOptions", "thSignup", "thChangePassword", "thLogin", "thLogout",
    "thInvitePreview", "thInviteAccept",
  ]);
  const GUARD = /needStore\(|w\.stores|requireLive\("(members|settings|staff)"\)|checkRecord\(|visibleRecordsFor\(|storeAccessError\(/;
  const missing = names.filter((n) => !NO_STORE_SCOPE.has(n) && !GUARD.test(blockOf(n)));
  assert.deepEqual(missing, [], `가드가 없는 서버 액션: ${missing.join(", ")}`);

  // 고위험 액션의 가드 문장을 직접 확인
  const remove = blockOf("thRemove");
  assert.ok(remove.includes("needStore(w, r.store_id);") && remove.includes("needKind(w, r.kind);"));
  assert.ok(remove.includes("canDeleteRecord(w.role, r.kind)"));
  assert.ok(blockOf("thAuditLog").includes('.in("store_id", w.stores)'));
  assert.ok(blockOf("thResvResend").includes("r.storeId !== note.store_id")); // 다른 매장 예약을 이 매장 문자로 못 보냄
  assert.ok(blockOf("thUndoBatch").includes('.eq("store_id", own.store_id).eq("batch_id", batchId)'));
  assert.ok(blockOf("thImport").includes('.eq("store_id", batch.storeId).in("dedup_key", chunk)'));
  assert.ok(blockOf("thBootstrap").includes("visibleRecordsFor("));
  assert.ok(blockOf("thResvNotify").includes("w.stores.includes(r.storeId)"));
  assert.ok(blockOf("thPosInfo").includes("for (const storeId of w.stores)"));
  assert.ok(blockOf("thSave").includes("checkRecord(r, w)"));
  assert.ok(blockOf("thUpdateTx").includes("needStore(w, row.store_id);") && blockOf("thUpdateTx").includes('needKind(w, "tx");'));
  assert.ok(blockOf("thSavePhoto").includes("needStore(w, storeId);"));
  assert.ok(blockOf("thGetPhoto").includes("needStore(w, data.store_id)"));
  const guardExisting = actions.slice(actions.indexOf("async function guardExisting"), actions.indexOf("/** 수정·삭제 감사 로그"));
  assert.ok(guardExisting.includes("needStore(w, row.store_id);")); // 남의 매장 기록 id 를 덮어쓰기 불가
  // 마스터 전용 액션
  for (const n of ["thSendReportTest", "thMembers", "thMemberUpdate"]) assert.ok(blockOf(n).includes('requireLive("members")'), n);
  // 대표 이상 전용
  for (const n of ["thCreateStore", "thPlaceSearch", "thPlaceFromLink", "thPosIssue", "thPosRevoke", "thInviteCreate", "thInviteList", "thInviteRevoke"]) assert.ok(blockOf(n).includes('requireLive("settings")'), n);
  assert.ok(blockOf("thReadBizCert").includes('requireLive("settings")'));
  // 사업자등록번호 중복 안내가 다른 매장 이름을 흘리지 않는다
  assert.equal(blockOf("thCreateStore").includes("dup.data.storeName"), false);
  assert.ok(blockOf("thCreateStore").includes("이미 등록된 사업자등록번호입니다"));
});

test("소스: 지점 초대·구글 로그인·지점 매장 계정의 격리 규칙", () => {
  const ops = src("../src/tablehub/server/branchInvite.ts");
  for (const k of ["w.stores.includes(input.hqStoreId", "w.stores.includes(hqStoreId", "w.stores.includes(data.store_id"]) assert.ok(ops.includes(k), k);
  // 수락: 지점 계정은 지점 매장 하나에만, 초대 권한(manager/staff) 그대로, 한 번만
  assert.ok(ops.includes("stores: [branchStoreId]"));
  assert.ok(ops.includes("role: inv.role"));
  assert.ok(ops.includes('.eq("data->>status", "active").select("id")'));
  assert.equal(ops.includes("role: \"owner\""), false);
  // 토큰 원문은 저장하지 않고 해시(id)만 둔다
  assert.ok(ops.includes('createHash("sha256")'));
  assert.ok(ops.includes("inviteIdOf"));
  assert.equal(ops.includes("token: token"), false);
  // 초대 종류는 화면 본문(loadAll)에 싣지 않고, 화면 저장으로도 못 만든다
  assert.ok(src("../src/tablehub/server/db.ts").includes("poskey,audit,qrcard,invite"));
  assert.ok(src("../src/tablehub/lib/tenant.ts").includes('"invite"'));
  // 구글 로그인 승인 확인: 새 지점(store-xxxx) 계정도 로그인할 수 있게 validStoreIds 로 거른다
  const cb = src("../src/app/tablehub/api/auth/google/callback/route.ts");
  assert.ok(cb.includes("validStoreIds(row.data.stores)"));
  assert.equal(cb.includes("STORE_IDS.includes(s)"), false);
  // 초대 링크로 들어온 사람은 /tablehub/join?invite= 토큰만으로 지점에 연결된다
  assert.ok(src("../src/app/tablehub/join/page.tsx").includes("inviteToken"));
  assert.ok(src("../src/app/tablehub/join/JoinClient.tsx").includes("thInviteAccept"));
  assert.ok(src("../src/tablehub/components/BranchInviteCard.tsx").includes("thInviteCreate"));
});
