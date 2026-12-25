// 테이블허브 매장별 초대 링크·메타태그·매장 범위(2026-12-25):
// 4매장 나열 제거, ?store= 링크에서 그 매장 하나만, 마스터 외 계정은 배정된 매장만.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STORES, STORE_IDS, resolveStoreParam, invitePath, scopedStores, canSeeStore, storeTabs } from "../src/tablehub/lib/stores";
import { baseTablehubMetadata, joinMetadata, TH_TITLE, TH_DESCRIPTION } from "../src/tablehub/lib/invite";

const NAMES = STORES.map((s) => s.name); // 더블랙 · 대운목장&구도로통닭 · 새벽국밥 · 마티뇽서울

test("초대 링크 store 값: 실제 id와 별칭을 받고, 모르는 값은 무시", () => {
  assert.equal(resolveStoreParam("daewoon"), "daewoon");
  assert.equal(resolveStoreParam("black"), "black");
  assert.equal(resolveStoreParam("saebyeok"), "saebyeok");
  assert.equal(resolveStoreParam("matignon"), "matignon");
  assert.equal(resolveStoreParam("daeun"), "daewoon");
  assert.equal(resolveStoreParam("theblack"), "black");
  assert.equal(resolveStoreParam(" DAEWOON "), "daewoon");
  assert.equal(resolveStoreParam(""), null);
  assert.equal(resolveStoreParam(undefined), null);
  assert.equal(resolveStoreParam("other"), null);
  assert.equal(invitePath("daewoon"), "/tablehub/join?store=daewoon");
});

test("기본 메타태그: 4매장 나열 없이 중립 문구만", () => {
  const m = baseTablehubMetadata();
  const s = JSON.stringify(m);
  assert.equal(m.title, "TABLEHUB · 매장 통합 운영");
  assert.equal(m.title, TH_TITLE);
  assert.equal(m.description, "매장 매출·손익·식자재·예약·근태 통합 운영");
  assert.equal(m.description, TH_DESCRIPTION);
  assert.equal(m.openGraph?.description, TH_DESCRIPTION);
  assert.equal(m.twitter?.description, TH_DESCRIPTION);
  for (const n of NAMES) assert.equal(s.includes(n), false, `기본 메타에 매장명이 들어 있으면 안 됩니다: ${n}`);
});

test("매장별 join 메타태그: 그 매장 이름 하나만, 다른 매장명은 없다", () => {
  for (const store of STORES) {
    const m = joinMetadata(store.id);
    const s = JSON.stringify(m);
    assert.equal(m.title, `${store.name} · TABLEHUB`);
    assert.equal(m.openGraph?.title, `${store.name} · TABLEHUB`);
    assert.equal(m.openGraph?.description, `${store.name} 매출·손익·식자재·예약·근태 통합 운영`);
    assert.equal(m.twitter?.title, `${store.name} · TABLEHUB`);
    assert.ok(s.includes(store.name));
    for (const other of NAMES.filter((n) => n !== store.name)) assert.equal(s.includes(other), false, `${store.id} 메타에 다른 매장명: ${other}`);
  }
  // store가 없거나 모르는 값이면 중립(상위 layout 메타 상속) → 매장명 0건
  for (const v of [null, undefined, "", "other"]) {
    const s = JSON.stringify(joinMetadata(v));
    for (const n of NAMES) assert.equal(s.includes(n), false);
  }
});

test("계정 매장 범위: 마스터만 전체 매장, 직원·매니저·매장 대표는 배정된 매장만", () => {
  assert.deepEqual(scopedStores("master", []), STORE_IDS);
  assert.deepEqual(scopedStores("staff", ["daewoon"]), ["daewoon"]);
  assert.deepEqual(scopedStores("manager", ["matignon"]), ["matignon"]);
  assert.deepEqual(scopedStores("owner", ["black"]), ["black"]);
  // 배정에 없는 값·중복은 버린다
  assert.deepEqual(scopedStores("staff", ["daewoon", "nope", "daewoon"]), ["daewoon"]);
  assert.deepEqual(scopedStores("staff", []), []);
  assert.equal(canSeeStore("staff", ["daewoon"], "black"), false);
  assert.equal(canSeeStore("manager", ["daewoon"], "daewoon"), true);
  assert.equal(canSeeStore("staff", ["daewoon"], "daewoon"), true);
});

test("상단 매장 바: 직원·매니저·매장 대표는 전환 탭 없이 본인 매장만, 마스터만 전체 매장 탭", () => {
  for (const role of ["staff", "manager", "owner"]) {
    const t = storeTabs(role, ["daewoon"]);
    assert.equal(t.canSwitch, false);
    assert.equal(t.allLabel, null);
    assert.deepEqual(t.stores, ["daewoon"]);
  }
  const m = storeTabs("master", STORE_IDS);
  assert.equal(m.canSwitch, true);
  assert.equal(m.allLabel, "전체 매장");
  assert.deepEqual(m.stores, STORE_IDS);
  // 두 매장을 배정받은 매니저는 자기 두 매장 안에서만 전환한다
  const mm = storeTabs("manager", ["daewoon", "black"]);
  assert.equal(mm.canSwitch, true);
  assert.equal(mm.allLabel, "내 매장 전체");
  assert.deepEqual(mm.stores, ["daewoon", "black"]);
  // 로그인 전(게스트)은 매장이 없다
  assert.deepEqual(storeTabs("guest", []), { canSwitch: false, allLabel: null, stores: [] });
});

test("소스: layout·join 화면에 4매장 이름을 직접 적지 않는다", () => {
  for (const f of ["../src/app/tablehub/layout.tsx", "../src/app/tablehub/join/page.tsx", "../src/app/tablehub/join/JoinClient.tsx"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    for (const n of NAMES) assert.equal(src.includes(n), false, `${f} 에 매장명 하드코딩: ${n}`);
  }
  const layout = readFileSync(new URL("../src/app/tablehub/layout.tsx", import.meta.url), "utf8");
  assert.ok(layout.includes("baseTablehubMetadata"));
});

test("소스: 서버 who()는 마스터(플랫폼 대표) 외에 전체 매장을 주지 않는다", () => {
  const auth = readFileSync(new URL("../src/tablehub/server/auth.ts", import.meta.url), "utf8");
  assert.ok(auth.includes('scopedStores("master")'));
  assert.ok(auth.includes("scopedStores(row?.data.role"));
  assert.equal(auth.includes("STORE_ACCESS_CODE"), false);
  assert.equal(auth.includes('user.role === "staff"'), false);
  const shell = readFileSync(new URL("../src/tablehub/components/Shell.tsx", import.meta.url), "utf8");
  assert.ok(shell.includes("storeTabs(th.role, th.stores)"));
});
