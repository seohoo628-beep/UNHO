// 테이블허브 모바일 하단 2번 탭 「장부」 → 「마케팅」 변경 (2026-12-29 대표 지시 "하단 장부 마케팅으로 변경").
// 1) 하단 탭: 홈 · 마케팅 · [사진 촬영] · 매출분석(대표 전용) · 출퇴근.
// 2) 마케팅 탭은 /tablehub/marketing/checklist 로 가고 /tablehub/marketing 아래 경로에서 활성이다.
// 3) 마케팅 탭은 모든 로그인 구성원(직원·매니저·대표·마스터)에게 보이고,
//    장부(/tablehub/ledger)는 사이드바·전체 메뉴에 대표(owner·master) 전용으로 그대로 남는다.
// 4) 직원·매니저는 4칸(홈·마케팅·사진 촬영·출퇴근), 대표는 5칸 레이아웃으로 깨지지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NAV, mobileTabOn, navAllowed } from "../src/tablehub/lib/nav";
import { canOf, type Role } from "../src/tablehub/lib/types";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const STORES = ["black", "daewoon", "saebyeok", "matignon"];
const ROLES: Role[] = ["staff", "manager", "owner", "master"];

test("하단 마케팅 탭 활성 판정: /tablehub/marketing 과 그 하위 경로에서 활성, 다른 탭과 겹치지 않는다", () => {
  assert.equal(mobileTabOn("/tablehub/marketing", "/tablehub/marketing"), true);
  assert.equal(mobileTabOn("/tablehub/marketing/checklist", "/tablehub/marketing"), true);
  assert.equal(mobileTabOn("/tablehub/marketing/checklist/x", "/tablehub/marketing"), true);
  assert.equal(mobileTabOn("/tablehub/marketing2", "/tablehub/marketing"), false); // 접두어가 같은 다른 경로는 제외
  assert.equal(mobileTabOn("/tablehub", "/tablehub/marketing"), false);
  assert.equal(mobileTabOn("/tablehub/ledger", "/tablehub/marketing"), false);
  assert.equal(mobileTabOn("/tablehub/analysis", "/tablehub/marketing"), false);
  assert.equal(mobileTabOn("/tablehub/attendance", "/tablehub/marketing"), false);
  // 하단 탭 경로마다 활성으로 잡히는 탭이 정확히 하나다.
  const tabs = ["/tablehub", "/tablehub/marketing", "/tablehub/analysis", "/tablehub/attendance"];
  for (const p of ["/tablehub", "/tablehub/marketing", "/tablehub/marketing/checklist", "/tablehub/analysis", "/tablehub/attendance"]) {
    assert.equal(tabs.filter((h) => mobileTabOn(p, h)).length, 1, p);
  }
});

test("소스: 하단 2번 탭은 마케팅(/tablehub/marketing/checklist) — 모든 구성원에게 보이고 장부 탭은 없다", () => {
  const nav = src("../src/tablehub/components/MobileNav.tsx");
  assert.ok(nav.includes('{ href: "/tablehub/marketing/checklist", label: "마케팅", icon: ICON.mega, on: isOn(path, "/tablehub/marketing") },'));
  assert.ok(nav.includes("mega: svg(")); // 확성기 아이콘
  assert.ok(!nav.includes('label: "장부"'));
  assert.ok(!nav.includes("/tablehub/ledger"));
  // 마케팅 탭 줄에는 canLedger 조건이 없다 → 직원·매니저도 본다.
  const mktLine = nav.split("\n").find((l) => l.includes('label: "마케팅"'))!;
  assert.ok(!mktLine.includes("canLedger"));
  // 매출분석 탭만 대표 전용(canLedger)으로 남는다.
  assert.ok(nav.includes('...(canLedger ? [{ href: "/tablehub/analysis", label: "매출분석"'));
  // 연결한 라우트가 실제 마케팅 체크리스트 화면이다.
  assert.ok(src("../src/app/tablehub/marketing/checklist/page.tsx").includes("MarketingChecklist"));
});

test("직원·매니저 하단 탭: 4칸(홈·마케팅·사진 촬영·출퇴근)으로 펼치고, 대표는 5칸 그리드다", () => {
  const nav = src("../src/tablehub/components/MobileNav.tsx");
  // 탭 배열: 홈 1 + 마케팅 1 + 사진 촬영(null) 1 + 매출분석(canLedger ? 1 : 0) + 출퇴근 1
  // → 대표(owner·master) 5칸, 직원·매니저 4칸. 5칸 미만이면 th-tabbar-few 로 4칸 그리드.
  assert.ok(nav.includes('th-tabbar${tabs.length < 5 ? " th-tabbar-few" : ""}'));
  const css = src("../src/app/tablehub/tablehub.css");
  assert.ok(css.includes(".th-tabbar { display:grid; grid-template-columns:repeat(5,minmax(0,1fr))"));
  assert.ok(css.includes(".th-tabbar.th-tabbar-few { grid-template-columns:repeat(4,minmax(0,1fr)); }"));
  // 탭 배열을 그대로 세어 본다: 조건부 항목은 매출분석(canLedger) 하나뿐이다.
  const bar = nav.slice(nav.indexOf("const tabs:"), nav.indexOf("<nav "));
  const mktCount = (bar.match(/label: "마케팅"/g) ?? []).length;
  const analysisCount = (bar.match(/label: "매출분석"/g) ?? []).length;
  const attendanceCount = (bar.match(/label: "출퇴근"/g) ?? []).length;
  const homeCount = (bar.match(/label: "홈"/g) ?? []).length;
  assert.equal(mktCount, 1);
  assert.equal(analysisCount, 1);
  assert.equal(attendanceCount, 1);
  assert.equal(homeCount, 1);
  assert.equal(bar.includes("null,"), true); // 사진 촬영 자리
  assert.equal((bar.match(/canLedger/g) ?? []).length, 1); // 대표 전용 조건은 매출분석 한 줄뿐
});

test("장부(/tablehub/ledger)는 사이드바·전체 메뉴에 대표 전용으로 남고, 마케팅 체크리스트 메뉴는 모든 구성원에게 열린다", () => {
  const ledger = NAV.find((n) => n.href === "/tablehub/ledger")!;
  assert.ok(ledger);
  assert.equal(ledger.need, "ledger");
  assert.equal(ledger.label, "돈 들어온 것·나간 것");
  for (const r of ["owner", "master"] as Role[]) assert.equal(navAllowed(ledger, r, STORES, canOf(r)), true, r);
  for (const r of ["staff", "manager"] as Role[]) assert.equal(navAllowed(ledger, r, STORES, canOf(r)), false, r);

  const mkt = NAV.find((n) => n.href === "/tablehub/marketing/checklist")!;
  assert.ok(mkt);
  assert.equal(mkt.label, "마케팅 체크리스트");
  for (const r of ROLES) assert.equal(navAllowed(mkt, r, STORES, canOf(r)), true, r);

  // 전체 메뉴 시트(≡)·사이드바는 NAV 를 navAllowed 로 걸러 그린다.
  const nav = src("../src/tablehub/components/MobileNav.tsx");
  assert.ok(nav.includes("NAV.filter((n) => navAllowed(n, th.role, th.stores, th.can))"));
  const shell = src("../src/tablehub/components/Shell.tsx");
  assert.ok(shell.includes("const NAV = ALL_NAV.filter((n) => navAllowed(n, th.role, th.stores, th.can));"));
});
