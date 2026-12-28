// /channel-sales 라이트 톤 통일 + 임시 진단 코드 정리 + 쿠팡 프록시 배선 확인.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isLightChromeRoute, LIGHT_CHROME_ROUTES } from "../src/lib/lightChrome";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("임시 진단 코드 정리: appSettingsProbe·getSettingDetail 제거, selectSettingRow 배열 첫 행 수정은 유지", () => {
  const settings = src("../src/lib/settings.ts");
  assert.ok(!settings.includes("appSettingsProbe"));
  assert.ok(!settings.includes("getSettingDetail"));
  assert.ok(!/\.maybeSingle\(/.test(settings), "app_settings 조회는 maybeSingle 로 되돌리지 않는다");
  assert.ok(settings.includes(".limit(1)"));
  assert.ok(settings.includes("Array.isArray(data) ? data[0] : data"));

  const cafe24 = src("../src/lib/channels/cafe24.ts");
  assert.ok(!cafe24.includes("appSettingsProbe") && !cafe24.includes("getSettingDetail"));
  assert.ok(cafe24.includes("cafe24KeyNote"));

  // 진단용 함수가 다른 화면·서버 코드에도 남아 있지 않다
  for (const p of [
    "../src/app/(app)/channel-sales/page.tsx",
    "../src/app/(app)/channel-sales/ChannelSalesView.tsx",
    "../src/app/(app)/channel-sales/ChannelSalesClient.tsx",
    "../src/app/(app)/channel-sales/actions.ts",
    "../src/app/api/cafe24/callback/route.ts",
    "../src/lib/channels/naverCommerce.ts",
    "../src/lib/channels/coupang.ts",
  ]) {
    const body = src(p);
    assert.ok(!body.includes("appSettingsProbe") && !body.includes("getSettingDetail"), p);
  }
});

test("쿠팡 OPEN API: 전용 프록시 env → 스마트스토어 → 문자용 폴백 순서로 proxyFetch 를 탄다", () => {
  const coupang = src("../src/lib/channels/coupang.ts");
  assert.ok(coupang.includes("COUPANG_PROXY_ENV"));
  assert.ok(coupang.includes("proxyUrlFromEnv(COUPANG_PROXY_ENV)"));
  assert.ok(coupang.includes("coupangProxyUrl"));
  assert.ok(coupang.includes("proxyFetch(url, init, coupangProxyUrl()"));
  assert.ok(!/await fetch\(/.test(coupang), "쿠팡 호출은 직접 fetch 대신 coupangFetch(=proxyFetch) 를 쓴다");
  const proxyFetch = src("../src/lib/proxyFetch.ts");
  assert.ok(proxyFetch.includes('COUPANG_PROXY_ENV = ["COUPANG_PROXY_URL", ...NAVER_COMMERCE_PROXY_ENV]'));
});

test("라이트 상단바·하단탭 화면: /hub·/channel-sales·/ceo-todos·/situation·/sales·/approvals 에서 topbar-home·tabbar-home 을 쓴다", () => {
  assert.deepEqual([...LIGHT_CHROME_ROUTES], ["/hub", "/channel-sales", "/ceo-todos", "/situation", "/sales", "/approvals"]);
  for (const p of ["/hub", "/channel-sales", "/ceo-todos", "/situation", "/sales", "/approvals", "/sales/sub"]) {
    assert.equal(isLightChromeRoute(p), true, p);
  }
  assert.equal(isLightChromeRoute("/hubs"), false);
  assert.equal(isLightChromeRoute(""), false);
  assert.equal(isLightChromeRoute("/settings"), false);
  assert.ok(src("../src/components/AppSidebar.tsx").includes("isLightChromeRoute(pathname)"));
  assert.ok(src("../src/components/BottomTabs.tsx").includes("isLightChromeRoute(pathname)"));
});

test("/channel-sales 라이트 톤: 홈·테이블허브와 같은 토큰을 .cs 안에서 쓰고, 기능·입력칸·OAuth 링크·전체 가져오기를 유지한다", () => {
  const page = src("../src/app/(app)/channel-sales/page.tsx");
  const view = src("../src/app/(app)/channel-sales/ChannelSalesView.tsx");
  const client = src("../src/app/(app)/channel-sales/ChannelSalesClient.tsx");
  const css = src("../src/app/(app)/channel-sales/channel-sales.css");

  // 라이트 토큰 — hub.css(.uh)·tablehub.css(.th)와 같은 값
  for (const v of ["#f6f3ee", "#fffdfa", "#e6e0d6", "#1d1b18", "#8a6a3b", "--hair: #f0ebe2"]) {
    assert.ok(css.includes(v), `라이트 토큰 누락: ${v}`);
  }
  assert.ok(css.includes(".cs {"));
  assert.ok(css.includes(".main:has(> .cs)"), "사이드바보다 짧아도 본문 열 전체가 라이트 배경");
  assert.ok(css.includes("@media (max-width: 820px)"), "모바일 반응형 규칙");
  // 상단바·하단탭 라이트 규칙(topbar-home·tabbar-home)과 브랜드 스위처(.uh-bs)는 hub.css 를 그대로 쓴다
  assert.ok(view.includes('import "../hub/hub.css"'));
  assert.ok(view.includes('import "./channel-sales.css"'));
  assert.ok(view.includes('<div className="cs">'));
  assert.ok(page.includes("ChannelSalesView"), "page.tsx 는 데이터 로딩만 하고 화면은 ChannelSalesView 로 넘긴다");

  // 기존 공통 다크 카드·표 클래스에 묶여 있지 않다
  assert.ok(!/className="card[ "]/.test(view));
  assert.ok(!/className="tbl"/.test(view));
  assert.ok(!/className="card[ "]/.test(client));
  assert.ok(view.includes("cs-kpis") && view.includes("cs-tbl"));

  // 기능 보존: 전체 지금 가져오기 → syncNow("", 3), 채널별 저장·지우기·가져오기, 카페24 OAuth 링크, 키 입력칸
  assert.ok(client.includes("전체 지금 가져오기"));
  assert.ok(client.includes('syncNow("", 3)'));
  assert.ok(client.includes('href="/api/cafe24/start"'));
  assert.ok(client.includes("id={`ck-${f.key}`}"));
  assert.ok(client.includes("saveChannelKeys(s.channel, vals)"));
  assert.ok(client.includes("clearChannelKeys(s.channel)"));
  assert.ok(client.includes("syncNow(s.channel, 30)"));
  assert.equal(client.includes("카페24 연결"), true);
  for (const s of ["스마트스토어", "카페24", "쿠팡"]) {
    assert.ok(view.includes(s) || client.includes(s), `채널 안내 문구 유지: ${s}`);
  }
});
