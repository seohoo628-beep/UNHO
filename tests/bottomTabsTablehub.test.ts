// 모바일 하단 탭바에 테이블허브(/tablehub) 바로가기 추가 (2026-12-26 대표 지시).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOTTOM_TABS, GUEST_TABS, bottomTabColumns, visibleBottomTabs } from "../src/lib/bottomTabs";
import { FOLDER_GROUPS } from "../src/lib/folders";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

const CEO = { isOwner: true, isCeo: true, isFinance: true, isGuest: false };
const STAFF = { isOwner: false, isCeo: false, isFinance: false, isGuest: false };
const STAFF_FIN = { isOwner: false, isCeo: false, isFinance: true, isGuest: false };
const GUEST = { isOwner: false, isGuest: true };

test("대표 하단 탭: 홈·CEO 투두·상황판·영업현황·테이블허브 + 더보기 = 6칸", () => {
  const tabs = visibleBottomTabs(CEO);
  assert.deepEqual(tabs.map((t) => t.href), ["/hub", "/ceo-todos", "/situation", "/sales", "/tablehub"]);
  assert.equal(bottomTabColumns(tabs, false), 6);
  assert.ok(bottomTabColumns(tabs, false) < 8, "대표 탭은 dense 스타일이 아니어야 한다");
});

test("테이블허브 탭은 대표·직원 모두에게 보이고 게스트에게는 안 보인다", () => {
  for (const who of [CEO, STAFF, STAFF_FIN]) {
    const t = visibleBottomTabs(who).find((x) => x.href === "/tablehub");
    assert.ok(t, JSON.stringify(who));
    assert.equal(t?.label, "테이블허브");
  }
  assert.ok(!visibleBottomTabs(GUEST).some((t) => t.href === "/tablehub"));
  assert.ok(!GUEST_TABS.some((t) => t.href === "/tablehub"));
});

test("하단 탭 href는 겹치지 않고, 게스트가 아니면 '더보기' 한 칸을 더한다", () => {
  const hrefs = BOTTOM_TABS.map((t) => t.href);
  assert.equal(new Set(hrefs).size, hrefs.length);
  assert.equal(bottomTabColumns(visibleBottomTabs(CEO), false), visibleBottomTabs(CEO).length + 1);
  assert.equal(bottomTabColumns(visibleBottomTabs(GUEST), true), visibleBottomTabs(GUEST).length);
});

test("하단 탭바는 /tablehub에서도 같은 규칙으로 활성 표시되고, '더보기' 전체 메뉴·사이드바 목록에도 있다", () => {
  const bottom = src("../src/components/BottomTabs.tsx");
  // 활성 판정은 pathname === href 또는 href + "/" 하위 경로.
  assert.ok(bottom.includes("pathname === t.href || pathname.startsWith(t.href + \"/\")"));
  // 전체 메뉴 시트(더보기)·사이드바는 FOLDER_GROUPS를 그대로 쓴다.
  assert.ok(bottom.includes("FOLDER_GROUPS"));
  const item = FOLDER_GROUPS.flatMap((g) => g.items).find((i) => i.href === "/tablehub");
  assert.ok(item, "사이드바·더보기 목록에 /tablehub 항목");
  assert.ok(item?.label.includes("테이블허브"));
  // 테이블허브는 자체 레이아웃(src/app/tablehub/layout.tsx)이라 메인 앱 하단 탭바(AppSidebar)가 함께 그려지지 않는다.
  const thLayout = src("../src/app/tablehub/layout.tsx");
  assert.ok(!thLayout.includes("AppSidebar") && !thLayout.includes("BottomTabs"));
  const appLayout = src("../src/app/(app)/layout.tsx");
  assert.ok(appLayout.includes("AppSidebar"));
  const tablehubRoute = src("../src/app/tablehub/page.tsx");
  assert.ok(!tablehubRoute.includes("BottomTabs"));
});

test("6칸 하단 탭 CSS: '더보기' 버튼도 탭과 같은 모양이고, 좁은 폰(≤359px)은 라벨을 줄여 한 줄", () => {
  const css = src("../src/app/globals.css");
  assert.ok(css.includes(".tabbar a,\n  .tabbar button {"));
  assert.ok(css.includes(".tabbar button {\n    background: none;"));
  assert.ok(css.includes("@media (max-width: 359px)"));
});
