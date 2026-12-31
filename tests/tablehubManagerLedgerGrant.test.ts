// 테이블허브 매니저 장부 권한(2026-12-31 대표 지시: "대운목장 김정희 매니저는 장부랑 지출입력 다 할 수 있게 해줘").
// 1) 대표가 「가입 승인·권한」에서 매니저에게 「장부·지출입력 권한」을 따로 켠다(member data.ledger).
// 2) 장부 권한을 받은 매니저는 승인받은 매장의 장부 기록(LEDGER_KINDS)을 받아 장부 화면·손익·매출 분석을 보고
//    거래(지출 포함)를 저장·수정할 수 있다.
// 3) 그래도 열리지 않는 것: 설정·가입 승인·매장 관리(settings·members), 다른 매장 기록, 장부 기록 삭제·가져오기 되돌리기(대표 전용).
// 4) 장부 권한을 받지 않은 매니저·직원·게스트와, 매니저가 아닌 계정에 붙은 플래그는 아무것도 바꾸지 못한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canOf, hasLedgerGrant, hiddenKindsFor, LEDGER_KINDS, type Role, type Tx } from "../src/tablehub/lib/types";
import { LEDGER_MSG, canUseLedger, kindWriteError, needError, visibleRecordsFor } from "../src/tablehub/lib/tenant";
import { canViewLedger, roleCanViewLedger } from "../src/tablehub/lib/ledgerAccess";
import { canDeleteRecord } from "../src/tablehub/lib/audit";
import { NAV, navAllowed } from "../src/tablehub/lib/nav";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("장부 권한 플래그는 매니저에게만 적용된다", () => {
  assert.equal(hasLedgerGrant("manager", true), true);
  assert.equal(hasLedgerGrant("manager", false), false);
  assert.equal(hasLedgerGrant("manager", undefined), false);
  for (const r of ["owner", "master", "staff", "guest"] as Role[]) assert.equal(hasLedgerGrant(r, true), false, r);
});

test("장부 권한을 받은 매니저: ledger 만 열리고 settings·members 는 그대로 닫혀 있다", () => {
  const granted = canOf("manager", true);
  assert.deepEqual(granted, { staff: true, settings: false, members: false, ledger: true });
  // 플래그가 없거나 매니저가 아니면 기존 그대로
  assert.deepEqual(canOf("manager"), { staff: true, settings: false, members: false, ledger: false });
  assert.deepEqual(canOf("staff", true), { staff: false, settings: false, members: false, ledger: false });
  assert.deepEqual(canOf("guest", true), { staff: false, settings: false, members: false, ledger: false });
  assert.deepEqual(canOf("owner"), { staff: true, settings: true, members: false, ledger: true });
  assert.deepEqual(canOf("master"), { staff: true, settings: true, members: true, ledger: true });
  // 안내 문구·쓰기 권한 함수
  assert.equal(needError("manager", "ledger", true), null);
  assert.equal(needError("manager", "ledger"), LEDGER_MSG);
  assert.equal(needError("manager", "settings", true), "대표 권한이 필요합니다.");
  assert.equal(canUseLedger("manager", true), true);
  assert.equal(canUseLedger("manager"), false);
  assert.equal(canUseLedger("staff", true), false);
  for (const k of LEDGER_KINDS) {
    assert.equal(kindWriteError("manager", k, true), null, `granted manager ${k}`);
    assert.equal(kindWriteError("manager", k), LEDGER_MSG, `manager ${k}`);
    assert.equal(kindWriteError("staff", k, true), LEDGER_MSG, `staff ${k}`);
  }
  // 장부 밖 기록 권한은 그대로
  assert.equal(kindWriteError("manager", "settings", true), "대표 권한이 필요합니다.");
  assert.equal(kindWriteError("manager", "reservation", true), null);
});

test("장부 권한을 받은 매니저에게는 자기 매장 장부 기록만 내려간다", () => {
  assert.deepEqual(hiddenKindsFor("manager", true), []);
  for (const k of LEDGER_KINDS) assert.ok(hiddenKindsFor("manager").includes(k), k);
  const mk = (id: string, storeId: string, kind: string) => ({ id, kind, storeId, date: "2026-12-31", type: "지출", category: "식자재", amount: 1000 }) as unknown as Tx;
  const records = [mk("tx-daewoon", "daewoon", "tx"), mk("tx-black", "black", "tx"), { id: "staff-1", kind: "staff", storeId: "daewoon", name: "직원" } as never];
  const view = visibleRecordsFor({ role: "manager", stores: ["daewoon"], name: "김정희", memberId: "member-kjh", ledger: true }, records).map((r) => r.id);
  assert.deepEqual(view.sort(), ["staff-1", "tx-daewoon"]);
  // 권한이 없으면 장부 기록은 한 줄도 내려가지 않는다
  const locked = visibleRecordsFor({ role: "manager", stores: ["daewoon"], name: "김정희", memberId: "member-kjh" }, records).map((r) => r.id);
  assert.deepEqual(locked, ["staff-1"]);
  // 플래그는 매니저가 아닌 계정에서는 무시된다
  const staff = visibleRecordsFor({ role: "staff", stores: ["daewoon"], name: "김직원", ledger: true }, records).map((r) => r.id);
  assert.deepEqual(staff, []);
});

test("화면 접근·메뉴: 장부 권한을 받은 매니저만 장부 화면·메뉴가 열린다", () => {
  assert.equal(roleCanViewLedger("manager", true), true);
  assert.equal(roleCanViewLedger("manager"), false);
  assert.equal(roleCanViewLedger("staff", true), false);
  assert.equal(canViewLedger("manager", "live", true), true);
  assert.equal(canViewLedger("manager", "live", false), false);
  assert.equal(canViewLedger("owner", "live"), true);
  assert.equal(canViewLedger("guest", "demo"), true);
  const ledger = NAV.find((n) => n.href === "/tablehub/ledger")!;
  assert.equal(navAllowed(ledger, "manager", ["daewoon"], canOf("manager", true)), true);
  assert.equal(navAllowed(ledger, "manager", ["daewoon"], canOf("manager")), false);
  // 장부 권한을 받아도 가입 승인·매장 등록 메뉴는 열리지 않는다
  for (const href of ["/tablehub/members", "/tablehub/stores", "/tablehub/hq"]) {
    const n = NAV.find((x) => x.href === href)!;
    assert.equal(navAllowed(n, "manager", ["daewoon"], canOf("manager", true)), false, href);
  }
});

test("장부 기록 삭제·되돌리기는 장부 권한을 받은 매니저에게도 열리지 않는다", () => {
  for (const k of LEDGER_KINDS) {
    assert.equal(canDeleteRecord("manager", k), false, `manager ${k}`);
    assert.equal(canDeleteRecord("owner", k), true, `owner ${k}`);
    assert.equal(canDeleteRecord("master", k), true, `master ${k}`);
  }
  assert.equal(canDeleteRecord("manager", "reservation"), true);
  const actions = src("../src/tablehub/server/actions.ts");
  const block = (name: string) => { const s = actions.indexOf(`export async function ${name}(`); const n = actions.indexOf("\nexport ", s + 1); return actions.slice(s, n < 0 ? undefined : n); };
  // 되돌리기는 역할만 본다(권한 플래그를 받지 않는다)
  assert.ok(block("thUndoBatch").includes("if (!canOf(w.role).ledger) throw forbidden(LEDGER_MSG);"));
  // 삭제(thRemove)는 canDeleteRecord(w.role, r.kind) — 역할만 본다
  assert.ok(block("thRemove").includes("if (!canDeleteRecord(w.role, r.kind)) throw new Error(TX_DELETE_DENIED);"));
});

test("서버: who()·thBootstrap·thMemberUpdate 가 매니저 장부 권한을 싣고 저장한다", () => {
  const auth = src("../src/tablehub/server/auth.ts");
  assert.ok(auth.includes("ledger?: boolean"));
  assert.ok(auth.includes('ledger: row.data.role === "manager" && row.data.ledger === true'));
  assert.ok(auth.includes('ledger: d.role === "manager" && d.ledger ? true : undefined'));
  const a = src("../src/tablehub/server/actions.ts");
  // 부트스트랩 응답에 ledger(유효 장부 권한)가 실린다
  assert.ok(a.includes("ledger: boolean; records: AnyRecord[]"));
  assert.ok(a.includes("ledger: canOf(w.role, w.ledger).ledger"));
  // 장부 쓰기는 w.ledger 를 반영한다
  assert.ok(a.includes("const err = needError(w.role, need, w.ledger);"));
  assert.ok(a.includes("const err = kindWriteError(w.role, kind, w.ledger);"));
  // 가입 승인·권한 변경에서 ledger 를 저장하되 매니저가 아니면 지운다
  const upd = (() => { const s = a.indexOf("export async function thMemberUpdate("); const n = a.indexOf("\n// ──", s); return a.slice(s, n); })();
  assert.ok(upd.includes("if (p.ledger != null) d.ledger = !!p.ledger;"));
  assert.ok(upd.includes('if (d.role !== "manager" || !d.ledger) delete d.ledger;'));
  assert.ok(upd.includes('requireLive("members")'));
});

test("화면: 장부 가드·삭제 버튼·가입 승인 화면이 새 권한을 따른다", () => {
  const guard = src("../src/tablehub/components/LedgerOnly.tsx");
  assert.ok(guard.includes("canViewLedger(th.role, th.mode, th.can.ledger)"));
  const store = src("../src/tablehub/lib/store.tsx");
  assert.ok(store.includes("ledger: !!b.ledger"));
  assert.ok(store.includes("ledger: meta.ledger"));
  const ledger = src("../src/app/tablehub/ledger/page.tsx");
  assert.ok(ledger.includes('const canDeleteTx = canDeleteRecord(th.role, "tx");'));
  const members = src("../src/app/tablehub/members/page.tsx");
  assert.ok(members.includes("장부·지출입력 권한"));
  assert.ok(members.includes("role === \"manager\" && ("));
  assert.ok(members.includes("if (r !== \"manager\") setLedger(false);"));
  assert.ok(members.includes("ledger: ledgerOn"));
});
