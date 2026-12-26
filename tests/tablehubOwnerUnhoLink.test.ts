// 테이블허브 → 운호컴퍼니(/hub) 이동 칩 (2026-12-26 대표 지시: "테이블허브에서 운호컴퍼니로 넘어가는 탭도 필요해. 나만 보이게").
// 대표(마스터) 계정에만 보이고, 직원(staff) 등 다른 역할에는 DOM에 /hub 링크 자체가 없어야 한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { NAV, isTablehubMaster, unhoHubLink } from "../src/tablehub/lib/nav";
import { UnhoHubChip } from "../src/tablehub/components/UnhoHubChip";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("운호컴퍼니(/hub) 바로가기: 대표(마스터)에게만 있고 매장 대표·매니저·직원·게스트는 null", () => {
  assert.deepEqual(unhoHubLink("master"), { href: "/hub", label: "운호컴퍼니" });
  for (const role of ["owner", "manager", "staff", "guest", "", null, undefined, "unknown"]) {
    assert.equal(unhoHubLink(role), null, String(role));
  }
  assert.equal(isTablehubMaster("master"), true);
  assert.equal(isTablehubMaster("owner"), false);
  assert.equal(isTablehubMaster("staff"), false);
});

test("직원(staff) 등 다른 역할 렌더링: DOM에 /hub 링크가 아예 없다", () => {
  for (const role of ["staff", "manager", "owner", "guest"]) {
    const html = renderToStaticMarkup(React.createElement(UnhoHubChip, { role }));
    assert.equal(html, "", role);
    assert.ok(!html.includes("/hub"), role);
  }
});

test("대표(마스터) 렌더링: 「운호컴퍼니」 칩이 /hub로 가는 링크로 그려진다", () => {
  const html = renderToStaticMarkup(React.createElement(UnhoHubChip, { role: "master" }));
  assert.ok(html.includes('href="/hub"'));
  assert.ok(html.includes("운호컴퍼니"));
  assert.ok(html.includes("th-hubchip"));
});

test("소스: Shell 머리글에 마스터 전용 칩이 붙고, 칩은 /hub 하나만 가리키며 하단 탭바·메뉴 목록은 그대로 4탭이다", () => {
  const shell = src("../src/tablehub/components/Shell.tsx");
  assert.ok(shell.includes('import { UnhoHubChip } from "./UnhoHubChip"'));
  assert.ok(shell.includes("<UnhoHubChip role={th.role} />"));
  // 칩 말고 다른 곳에서 /hub로 가는 링크를 만들지 않는다(대표 전용 노출 경로는 칩 하나).
  assert.ok(!NAV.some((n) => n.href.startsWith("/hub")));
  const mobile = src("../src/tablehub/components/MobileNav.tsx");
  assert.ok(mobile.includes('"/tablehub", label: "홈"'));
  assert.ok(!mobile.includes('href="/hub"'));
  // 이동은 next/link 클라이언트 내비게이션.
  const chip = src("../src/tablehub/components/UnhoHubChip.tsx");
  assert.ok(chip.includes('from "next/link"'));
  assert.ok(chip.includes("if (!hub) return null;"));
  // 스타일
  const css = src("../src/app/tablehub/tablehub.css");
  for (const k of [".th-hubchip", ".th-hubchip svg"]) assert.ok(css.includes(k), k);
  // 하단 탭바(4탭+사진 촬영)는 손대지 않는다.
  assert.ok(css.includes("grid-template-columns:repeat(5,minmax(0,1fr))"));
});
