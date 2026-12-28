// 테이블허브 모바일 하단 탭바 우측 끝 「매장/직원」 → 「출퇴근」 교체 (2026-12-28 대표 지시).
// 출퇴근 탭은 PR #249로 만든 실제 출퇴근 체크 화면(/tablehub/attendance, GPS·QR)으로 연결하고,
// 매장 등록·관리(/tablehub/stores)와 직원·급여(/tablehub/staff)는 상단 전체 메뉴(≡)에서 그대로 연다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NAV, mobileTabOn, navAllowed } from "../src/tablehub/lib/nav";
import { canOf, type Role } from "../src/tablehub/lib/types";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const STORES = ["black", "daewoon", "saebyeok", "matignon"];
const ROLES: Role[] = ["staff", "manager", "owner", "master"];

test("하단 탭 활성 판정: 출퇴근 화면(/tablehub/attendance)과 그 하위(/qr)에서만 활성이고 다른 탭과 겹치지 않는다", () => {
  assert.equal(mobileTabOn("/tablehub/attendance", "/tablehub/attendance"), true);
  assert.equal(mobileTabOn("/tablehub/attendance/qr", "/tablehub/attendance"), true);
  assert.equal(mobileTabOn("/tablehub/staff", "/tablehub/attendance"), false);
  assert.equal(mobileTabOn("/tablehub/stores", "/tablehub/attendance"), false);
  assert.equal(mobileTabOn("/tablehub/attendance2", "/tablehub/attendance"), false); // 접두어가 같은 다른 경로는 제외
  assert.equal(mobileTabOn("/tablehub", "/tablehub"), true);
  assert.equal(mobileTabOn("/tablehub/ledger", "/tablehub"), false); // 홈은 정확히 /tablehub에서만
  assert.equal(mobileTabOn("/tablehub/ledger", "/tablehub/ledger"), true);
  assert.equal(mobileTabOn("/tablehub/analysis", "/tablehub/analysis"), true);
  // 하단 4탭 경로마다 활성으로 잡히는 탭이 정확히 하나다.
  const hrefs = ["/tablehub", "/tablehub/ledger", "/tablehub/analysis", "/tablehub/attendance"];
  for (const p of hrefs) assert.equal(hrefs.filter((h) => mobileTabOn(p, h)).length, 1, p);
});

test("출퇴근 탭: 실제 출퇴근 체크 화면으로 연결되고, 예전 매장/직원 탭 분기·가짜 링크가 없다", () => {
  const nav = src("../src/tablehub/components/MobileNav.tsx");
  assert.ok(nav.includes('href: "/tablehub/attendance", label: "출퇴근"'));
  assert.ok(nav.includes('on: isOn(path, "/tablehub/attendance")'));
  assert.ok(nav.includes("ICON.punch")); // 시계·체크(clock-check) 아이콘
  assert.ok(!nav.includes('label: "매장/직원"'));
  assert.ok(!nav.includes('"/tablehub/staff"')); // 예전 권한별 분기(staff/settings) 제거
  assert.ok(!nav.includes('"/tablehub/settings"'));
  // 연결한 라우트가 실제 출퇴근 체크 화면이다(출근·퇴근 버튼 + thPunch 서버 액션 + QR/GPS 안내).
  const page = src("../src/app/tablehub/attendance/page.tsx");
  for (const k of ["내 출퇴근 체크", "출근 기록", "퇴근 기록", "thPunch({ storeId, action", "GPS", "매장 QR"]) assert.ok(page.includes(k), k);
  // 직원(staff) 계정도 이 화면에서 본인 출퇴근을 기록할 수 있다(역할로 막는 분기 없음).
  assert.ok(!page.includes("if (!th.can.staff) return"));
  assert.ok(src("../src/app/tablehub/attendance/qr/page.tsx").length > 0);
});

test("권한: 출퇴근 탭은 직원·매니저·대표·마스터 모두 허용, 매장 등록·관리·직원·급여는 전체 메뉴(NAV)에 그대로 남는다", () => {
  const att = NAV.find((n) => n.href === "/tablehub/attendance");
  assert.ok(att, "NAV에 /tablehub/attendance 항목");
  for (const role of ROLES) assert.equal(navAllowed(att!, role, STORES, canOf(role)), true, role);

  // 전체 메뉴 시트(≡)는 NAV를 navAllowed로 걸러 그린다 → 항목이 빠지지 않았는지 확인.
  const mnav = src("../src/tablehub/components/MobileNav.tsx");
  assert.ok(mnav.includes("NAV.filter((n) => navAllowed(n, th.role, th.stores, th.can))"));
  const stores = NAV.find((n) => n.href === "/tablehub/stores");
  const staff = NAV.find((n) => n.href === "/tablehub/staff");
  assert.equal(stores?.label, "매장 등록·관리");
  assert.equal(staff?.label, "직원·급여");
  for (const role of ["owner", "master"] as Role[]) assert.equal(navAllowed(stores!, role, STORES, canOf(role)), true, role);
  for (const role of ["manager", "owner", "master"] as Role[]) assert.equal(navAllowed(staff!, role, STORES, canOf(role)), true, role);
  // 직원 계정은 남의 급여·매장 등록을 못 보는 기존 권한 그대로(서버에서도 차단).
  assert.equal(navAllowed(staff!, "staff", STORES, canOf("staff")), false);
  assert.equal(navAllowed(stores!, "staff", STORES, canOf("staff")), false);
});
