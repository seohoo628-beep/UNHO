// Apple/Google 앱 심사 분리 가드 + 구독·결제 화면/라우트 배선 검증.
// 앱(네이티브 래퍼) 안에서는 결제 유도·가격 문구가 DOM 에도 나타나지 않아야 한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { PlanCard } from "../src/tablehub/components/PlanCard";
import { PLANS, MONTHLY_NET_PROCEEDS_KRW } from "../src/tablehub/lib/billing/plans";
import { NATIVE_MANAGE_NOTICE, statusCopy } from "../src/tablehub/lib/billing/status";
import { applyChargeSuccess } from "../src/tablehub/lib/billing/subscription";
import { newTrialRow } from "../src/tablehub/lib/billing/subscription";
import { NATIVE_HEADER, billingUiPolicy, checkoutCtaFor, featuresFor, isNativeApp, priceMentionFor, priceTextFor } from "../src/tablehub/lib/billing/nativeGuard";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("네이티브 판정: 헤더(x-tablehub-native) · Capacitor/래퍼 UA · 환경 플래그", () => {
  assert.equal(isNativeApp({}), false);
  assert.equal(isNativeApp({ userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36" }), false);
  assert.equal(isNativeApp({ header: "1" }), true);
  assert.equal(isNativeApp({ header: "ios" }), true);
  assert.equal(isNativeApp({ header: "android" }), true);
  assert.equal(isNativeApp({ userAgent: "Mozilla/5.0 (iPhone) AppleWebKit Capacitor/6.1" }), true);
  assert.equal(isNativeApp({ userAgent: "TableHubApp/1.0 (Android)" }), true);
  assert.equal(isNativeApp({ envFlag: "1" }), true);
  assert.equal(NATIVE_HEADER, "x-tablehub-native");
});

test("billingUiPolicy: 앱에서는 가격·요금제 카드·결제 버튼·해지 버튼 숨김, 상태 안내만", () => {
  const native = billingUiPolicy(true);
  assert.equal(native.showPricing, false);
  assert.equal(native.showPlanCards, false);
  assert.equal(native.showCheckout, false);
  assert.equal(native.showCancelButton, false);
  assert.equal(native.showManageNotice, true);
  const web = billingUiPolicy(false);
  assert.equal(web.showPricing, true);
  assert.equal(web.showPlanCards, true);
  assert.equal(web.showCheckout, true);
  assert.equal(web.showCancelButton, true);
  assert.equal(web.showManageNotice, false);

  assert.equal(priceTextFor(PLANS.monthly_19900, true), null);
  assert.equal(priceTextFor(PLANS.monthly_19900, false), "19,900원 / 월");
  assert.equal(checkoutCtaFor(true), null);
  assert.equal(checkoutCtaFor(false), "카드 등록하고 구독 시작");
  assert.equal(priceMentionFor(19900, true), null);
  assert.equal(priceMentionFor(19900, false), "월 19,900원");
  assert.ok(featuresFor(PLANS.monthly_19900, true).every((f) => !/\d[\d,]*원/.test(f)));
  assert.ok(featuresFor(PLANS.monthly_19900, false).some((f) => f.includes("위약금 0원")));
});

test("PlanCard 렌더: 웹은 19,900원·결제 버튼, 앱(네이티브)은 아무것도 그리지 않는다", () => {
  const web = renderToStaticMarkup(React.createElement(PlanCard, { plan: PLANS.monthly_19900, native: false, recommended: true }));
  assert.ok(web.includes("매장 플랜"));
  assert.ok(web.includes("19,900"));
  assert.ok(web.includes("추천"));
  assert.ok(web.includes("카드 등록하고 구독 시작"));
  assert.ok(web.includes("<button"));

  const native = renderToStaticMarkup(React.createElement(PlanCard, { plan: PLANS.monthly_19900, native: true, recommended: true }));
  assert.equal(native, "");
  assert.ok(!native.includes("19,900"));

  // 버튼 문구 "" → 버튼 없음(체험 요금제 카드)
  const trialCard = renderToStaticMarkup(React.createElement(PlanCard, { plan: PLANS.trial, native: false, ctaLabel: "" }));
  assert.ok(trialCard.includes("무료 체험"));
  assert.ok(!trialCard.includes("<button"));
  // 비활성(결제 설정 미설정·권한 없음)
  const disabled = renderToStaticMarkup(React.createElement(PlanCard, { plan: PLANS.monthly_19900, native: false, ctaDisabled: true }));
  assert.ok(disabled.includes("disabled"));
});

test("상태 문구(앱): 유료 전환 안내에 요금이 들어가지 않는다", () => {
  const now = "2026-12-26T08:00:00.000Z";
  const sub = newTrialRow({ id: "s1", orgId: "acct:u1", userId: "u1", storeId: null, customerKey: "thc_" + "a".repeat(40), nowIso: now });
  const expired = statusCopy(sub, "2027-02-01T00:00:00.000Z", { native: true });
  assert.equal(expired.detail, NATIVE_MANAGE_NOTICE);
  const active = applyChargeSuccess({ ...sub, billing_key_enc: "enc" }, now);
  assert.ok(!/19,900|원/.test(statusCopy(active, now, { native: true }).detail));
  assert.ok(/19,900원/.test(statusCopy(active, now).detail));
});

test("소스 배선: 빌링 화면은 정책 플래그를 거치고, 결제 시작 API 는 네이티브 요청을 403 으로 막는다", () => {
  const client = src("../src/tablehub/components/BillingClient.tsx");
  assert.ok(client.includes("billingUiPolicy(native)"));
  assert.ok(client.includes("policy.showPlanCards"));
  assert.ok(client.includes("policy.showCheckout"));
  assert.ok(client.includes("policy.showManageNotice"));
  assert.ok(client.includes("policy.showPricing"));
  // 정기결제(자동결제) 심사 필수 고지
  assert.ok(client.includes("정기결제(자동결제) 안내"));
  assert.ok(client.includes("무료 체험 종료 30일 전까지"));
  assert.ok(client.includes("별도 동의"));
  assert.ok(client.includes("영업시간 외에도 언제든(24시간) 원클릭 해지"));
  assert.ok(client.includes("위약금 0원"));
  // 포트원 V2 + 토스페이먼츠(신모듈) 채널 기준
  assert.ok(client.includes("PortOne.requestIssueBillingKey"));
  assert.ok(client.includes("requestBillingAuth"));
  assert.ok(client.includes("포트원 V2(토스페이먼츠 신모듈 채널)"));
  // 푸터 사업자정보(확정 전 [확인 필요], 타 법인 번호 금지)
  assert.ok(client.includes("BUSINESS_INFO"));
  assert.ok(!client.includes("02-6405-6667"));

  for (const route of ["../src/app/api/tablehub/billing/checkout/prepare/route.ts", "../src/app/api/tablehub/billing/callback/route.ts", "../src/app/api/tablehub/billing/keys/route.ts"]) {
    const r = src(route);
    assert.ok(r.includes("isNativeApp"), route);
    assert.ok(r.includes("NATIVE_APP_BLOCKED"), route);
  }

  // 페이지는 요청마다 가드 설정·네이티브 헤더를 읽는다.
  const page = src("../src/app/tablehub/billing/page.tsx");
  assert.ok(page.includes("currentPublicConfig()"));
  assert.ok(page.includes("isNativeApp("));
  assert.ok(page.includes("export const dynamic = \"force-dynamic\""));

  // 로그인 전(매장 없음)에도 구독·결제 페이지는 공개 상품 페이지로 열린다(셸의 중립 안내 카드로 가리지 않는다).
  const shell = src("../src/tablehub/components/Shell.tsx");
  assert.ok(shell.includes('const onBilling = path.startsWith("/tablehub/billing")'));
  assert.ok(shell.includes("!onJoin && !onStores && !onBilling"));
});

test("소스 배선: 계정 탈퇴(확인 문구 DELETE·소프트 접수) · 설정 진입 · 법무 페이지 공개 · Cron 등록 · 신규 안내 문구", () => {
  const delCard = src("../src/tablehub/components/AccountDeleteCard.tsx");
  assert.ok(delCard.includes('confirm: "DELETE"'));
  assert.ok(delCard.includes("\"계정 탈퇴\""));
  const delRoute = src("../src/app/api/tablehub/account/delete/route.ts");
  assert.ok(delRoute.includes("requestAccountDeletion"));
  const settings = src("../src/app/tablehub/settings/page.tsx");
  assert.ok(settings.includes("AccountDeleteCard"));
  assert.ok(settings.includes('href="/tablehub/billing"'));
  const nav = src("../src/tablehub/lib/nav.ts");
  assert.ok(nav.includes('href: "/tablehub/billing"'));

  const mw = src("../src/middleware.ts");
  for (const k of ['path === "/terms"', 'path === "/privacy"', 'path === "/refund"', 'path.startsWith("/api/tablehub/billing")', 'path.startsWith("/api/tablehub/account")']) {
    assert.ok(mw.includes(k), k);
  }
  const vercel = JSON.parse(src("../vercel.json")) as { crons: { path: string; schedule: string }[] };
  assert.ok(vercel.crons.some((c) => c.path === "/api/cron/tablehub-billing" && c.schedule === "0 0 * * *"));
  for (const f of ["../src/app/(legal)/terms/page.tsx", "../src/app/(legal)/privacy/page.tsx", "../src/app/(legal)/refund/page.tsx"]) {
    assert.ok(src(f).includes("LegalDocument"), f);
  }

  // 실수령 단가(VAT 보정) 주석·문서
  const doc = src("../docs/tablehub-billing.md");
  assert.ok(doc.includes("19,193"));
  assert.ok(doc.includes("3.23%"));
  assert.ok(doc.includes("PORTONE_STORE_ID"));
  assert.ok(doc.includes("PORTONE_CHANNEL_KEY"));
  assert.ok(doc.includes("PORTONE_API_SECRET"));
  assert.ok(doc.includes("TOSS_CLIENT_KEY"));
  assert.ok(!doc.includes("19,243"));
  assert.equal(MONTHLY_NET_PROCEEDS_KRW, 19193);
});
