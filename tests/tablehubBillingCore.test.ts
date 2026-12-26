// 테이블허브 구독·정기결제(토스페이먼츠 빌링키) 파운데이션 — 순수 로직 단위 테스트.
// 토스 API 는 전부 가짜 fetch 로 모킹한다(실제 호출·실결제 없음).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

import { BILLING_FEE_RATE, DAY_MS, MONTHLY_NET_PROCEEDS_KRW, MONTHLY_PRICE_KRW, PLANS, TRIAL_DAYS, addMonthsIso, estimateNetProceeds, formatKrw, formatKstDate, priceLabelOf, remainingDays, trialEndsAt } from "../src/tablehub/lib/billing/plans";
import { accessUntil, dueForCharge, hasAccess, phaseOf, statusCopy, NATIVE_MANAGE_NOTICE } from "../src/tablehub/lib/billing/status";
import {
  CHARGE_AMOUNT, CHARGE_ORDER_NAME, MAX_CHARGE_ATTEMPTS, applyCancel, applyChargeFailure, applyChargeSuccess,
  applyBillingKeyRegistered, clearBillingKey, newCustomerKey, newTrialRow, orderIdForCharge, orderIdForSubscription,
} from "../src/tablehub/lib/billing/subscription";
import { classifyClientKey, classifySecretKey, encKeyConfigured, evaluateBillingGuard, publicBillingConfig } from "../src/tablehub/lib/billing/guard";
import { decryptBillingKey, encKeyFromEnv, encryptBillingKey, fingerprintBillingKey, generateEncKeyBase64 } from "../src/tablehub/lib/billing/crypto";
import { basicAuthHeader, cardCompanyFromCode, last4Of, parseBillingIssue, parsePayment, parseTossError } from "../src/tablehub/lib/billing/toss";
import { chargeBillingKey, deleteBillingKey, getPaymentByOrderId, issueBillingKey } from "../src/tablehub/lib/billing/tossClient";
import { portoneAdapter, tossAdapter, buildBillingAdapter } from "../src/tablehub/lib/billing/adapter";
import { chargePortoneBillingKey, deletePortoneBillingKey, getPortoneBillingKey, getPortonePayment, PORTONE_API_BASE } from "../src/tablehub/lib/billing/portoneClient";
import { parsePortoneBillingKey, parsePortoneError, parsePortonePayment, portoneBrandToKorean } from "../src/tablehub/lib/billing/portone";
import { REFUND_SECTIONS, TERMS_SECTIONS, PRIVACY_SECTIONS, BUSINESS_INFO, CONFIRM_PLACEHOLDER } from "../src/tablehub/lib/legal";
import { runBillingCron, type BillingCronRepo } from "../src/tablehub/lib/billing/cronCore";
import { computeTossWebhookSignature, parseTossWebhook, verifyTossWebhook } from "../src/tablehub/lib/billing/webhook";
import { toBillingView } from "../src/tablehub/lib/billing/view";
import type { NewPaymentEvent, PaymentEventRow, SubscriptionRow } from "../src/tablehub/lib/billing/types";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const NOW = "2026-12-26T08:00:00.000Z";
const ENC_KEY = Buffer.alloc(32, 7);
const ENC_B64 = ENC_KEY.toString("base64");

function trial(overrides: Partial<SubscriptionRow> = {}): SubscriptionRow {
  return { ...newTrialRow({ id: "sub-1", orgId: "acct:u1", userId: "u1", storeId: null, customerKey: "thc_" + "a".repeat(40), nowIso: NOW }), ...overrides };
}
function withKey(sub: SubscriptionRow, nowIso = NOW): SubscriptionRow {
  const enc = encryptBillingKey("bk_live_should_never_be_here", ENC_KEY);
  return applyBillingKeyRegistered(sub, { fingerprint: fingerprintBillingKey("bk_live_should_never_be_here"), cardCompany: "현대카드", cardLast4: "1234", cardType: "신용" }, enc, nowIso);
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

interface Call { url: string; method: string; headers: Record<string, string>; body: any }
function mockFetch(handler: (call: Call) => Response | Promise<Response>): { fetchImpl: (input: string, init?: RequestInit) => Promise<Response>; calls: Call[] } {
  const calls: Call[] = [];
  const fetchImpl = async (input: string, init?: RequestInit) => {
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const call: Call = { url: input, method: init?.method ?? "GET", headers, body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    return handler(call);
  };
  return { fetchImpl, calls };
}

/** 토스 직접 어댑터(테스트 키) — Cron 테스트용 */
const toss = (fetchImpl: (input: string, init?: RequestInit) => Promise<Response>, secretKey = "test_sk_1") => tossAdapter({ secretKey, fetchImpl });
/** 포트원 V2 어댑터(토스페이먼츠 신모듈 채널) — Cron 테스트용 */
const portone = (fetchImpl: (input: string, init?: RequestInit) => Promise<Response>) => portoneAdapter({ apiSecret: "portone_SECRET", storeId: "store-1", channelKey: "channel-key-1", fetchImpl });

// ── 요금제·날짜 ─────────────────────────────────────────────────────────────
test("요금제: 30일 무료 체험 · 매장 플랜 월 19,900원(매장 1곳, 부가세 포함)", () => {
  assert.equal(TRIAL_DAYS, 30);
  assert.equal(MONTHLY_PRICE_KRW, 19900);
  assert.equal(PLANS.monthly_19900.priceKrw, 19900);
  assert.equal(PLANS.trial.priceKrw, 0);
  assert.ok(PLANS.monthly_19900.name.includes("매장 플랜"));
  assert.equal(formatKrw(19900), "19,900원");
  assert.equal(priceLabelOf(PLANS.monthly_19900), "19,900원 / 월");
  assert.equal(priceLabelOf(PLANS.trial), "무료");
});

test("날짜: 체험 종료 = 시작 + 30일, 남은 일수 올림, 월 주기는 달력 기준(말일 보정)", () => {
  assert.equal(trialEndsAt(NOW), new Date(Date.parse(NOW) + 30 * DAY_MS).toISOString());
  assert.equal(remainingDays(trialEndsAt(NOW), NOW), 30);
  assert.equal(remainingDays(trialEndsAt(NOW), new Date(Date.parse(NOW) + 29.5 * DAY_MS).toISOString()), 1);
  assert.equal(remainingDays(NOW, NOW), 0);
  assert.equal(remainingDays(new Date(Date.parse(NOW) - 1000).toISOString(), NOW), 0);
  assert.equal(addMonthsIso("2027-01-31T00:00:00.000Z", 1), "2027-02-28T00:00:00.000Z"); // 1/31 + 1개월 = 2월엔 31일이 없어 그 달 마지막 날(2/28)로 맞춘다
});

test("달력 월 주기: 1월 31일 + 1개월은 2월 28일로 맞춘다", () => {
  const d = new Date(addMonthsIso("2027-01-31T05:00:00.000Z", 1));
  assert.equal(d.getUTCFullYear(), 2027);
  assert.equal(d.getUTCMonth(), 1);
  assert.equal(d.getUTCDate(), 28);
  assert.equal(addMonthsIso("2027-12-26T08:00:00.000Z", 1).slice(0, 10), "2028-01-26");
  assert.equal(formatKstDate("2026-12-26T08:00:00.000Z"), "2026.12.26");
});

// ── 단계·이용 가능 여부 ─────────────────────────────────────────────────────
test("단계: 체험 중/체험 종료 · 이용 중/결제 예정 · 결제 대기/결제 실패 · 해지(기간 남음/종료)", () => {
  assert.equal(phaseOf(trial(), NOW), "trial");
  assert.equal(phaseOf(trial(), "2027-01-25T09:00:00.000Z"), "trial_expired");

  const active = applyChargeSuccess(trial({ billing_key_enc: "x" }), NOW);
  assert.equal(phaseOf(active, NOW), "active");
  assert.equal(phaseOf(active, "2027-03-01T00:00:00.000Z"), "active_due");

  assert.equal(phaseOf(trial({ status: "past_due", failed_attempts: 0 }), NOW), "payment_pending");
  assert.equal(phaseOf(trial({ status: "past_due", failed_attempts: 1 }), NOW), "past_due");

  const canceled = applyCancel(active, NOW);
  assert.equal(phaseOf(canceled, NOW), "canceled_active");
  assert.equal(phaseOf(canceled, "2027-03-01T00:00:00.000Z"), "canceled");
});

test("이용 가능 여부와 결제 대상 판정", () => {
  const t = trial();
  assert.equal(hasAccess(t, NOW), true);
  assert.equal(hasAccess(t, "2027-01-30T00:00:00.000Z"), false);
  assert.equal(accessUntil(t), t.trial_ends_at);

  const canceledActive = applyCancel(withKey(trial(), NOW), "2027-01-10T00:00:00.000Z");
  assert.equal(hasAccess(canceledActive, "2027-01-15T00:00:00.000Z"), true);
  assert.equal(hasAccess(canceledActive, "2027-02-01T00:00:00.000Z"), false);
  assert.equal(dueForCharge(canceledActive, "2027-01-15T00:00:00.000Z"), false); // 해지됨 → 결제 안 함

  const sub = withKey(trial(), NOW);
  assert.equal(dueForCharge(sub, NOW), false); // 체험 중(체험 종료일 전)
  assert.equal(dueForCharge(sub, "2027-01-26T00:00:00.000Z"), true); // 체험 종료일이 지나면 첫 결제 대상
  assert.equal(dueForCharge({ ...sub, billing_key_enc: null }, "2027-01-26T00:00:00.000Z"), false); // 빌링키 없음
  assert.equal(dueForCharge({ ...sub, status: "canceled" }, "2027-01-26T00:00:00.000Z"), false);
});

// ── 상태 전이 ───────────────────────────────────────────────────────────────
test("가입: 30일 무료 체험 행(trial · trialing · trial_ends_at = +30일 · customerKey 무작위 22자 이상)", () => {
  const t = trial();
  assert.equal(t.plan, "trial");
  assert.equal(t.status, "trialing");
  assert.equal(t.trial_ends_at, trialEndsAt(NOW));
  assert.equal(t.next_charge_at, null);
  assert.equal(t.billing_key_enc, null);
  const k1 = newCustomerKey();
  const k2 = newCustomerKey();
  assert.ok(k1.length >= 22 && k1.length <= 255);
  assert.match(k1, /^[A-Za-z0-9\-_=.@]+$/);
  assert.notEqual(k1, k2);
});

test("빌링키 등록: 체험 중이면 체험 종료일에 첫 결제, 체험 종료 뒤면 바로 결제 대기", () => {
  const during = withKey(trial(), NOW);
  assert.equal(during.plan, "monthly_19900");
  assert.equal(during.status, "trialing");
  assert.equal(during.next_charge_at, during.trial_ends_at);
  assert.equal(during.card_company, "현대카드");
  assert.equal(during.card_last4, "1234");
  assert.ok(during.billing_key_enc?.startsWith("v1."));
  assert.equal(during.billing_key_fp?.length, 16);
  assert.ok(!during.billing_key_enc?.includes("bk_live_should_never_be_here")); // 원문이 저장값에 남지 않는다

  const after = withKey(trial(), "2027-01-27T00:00:00.000Z");
  assert.equal(after.status, "past_due");
  assert.equal(after.next_charge_at, "2027-01-27T00:00:00.000Z");
  assert.equal(after.failed_attempts, 0);
});

test("정기결제 성공: 이용 중 · 이번 주기 = 결제일부터 1개월 · 다음 결제일 = 주기 끝 · 실패 횟수 0", () => {
  const paid = applyChargeSuccess(withKey(trial(), NOW), "2027-01-26T00:00:00.000Z");
  assert.equal(paid.status, "active");
  assert.equal(paid.current_period_start, "2027-01-26T00:00:00.000Z");
  assert.equal(paid.current_period_end, "2027-02-26T00:00:00.000Z");
  assert.equal(paid.next_charge_at, "2027-02-26T00:00:00.000Z");
  assert.equal(paid.failed_attempts, 0);
  assert.equal(paid.last_payment_status, "succeeded");
});

test("정기결제 실패: 1일 → 3일 뒤 재시도, 3번째 실패는 해지", () => {
  const base = applyChargeSuccess(withKey(trial(), NOW), NOW);
  const f1 = applyChargeFailure(base, "2027-02-26T00:00:00.000Z");
  assert.equal(f1.status, "past_due");
  assert.equal(f1.failed_attempts, 1);
  assert.equal(f1.next_charge_at, "2027-02-27T00:00:00.000Z");
  const f2 = applyChargeFailure(f1, f1.next_charge_at!);
  assert.equal(f2.failed_attempts, 2);
  assert.equal(f2.next_charge_at, "2027-03-02T00:00:00.000Z");
  const f3 = applyChargeFailure(f2, f2.next_charge_at!);
  assert.equal(f3.failed_attempts, MAX_CHARGE_ATTEMPTS);
  assert.equal(f3.status, "canceled");
  assert.equal(f3.next_charge_at, null);
  assert.equal(f3.cancel_at_period_end, false);
});

test("해지: 다음 결제 중단 · 주기 끝까지 이용 · 위약금 0원(수수료 항목 없음)", () => {
  const base = applyChargeSuccess(withKey(trial(), NOW), NOW);
  const c = applyCancel(base, "2027-01-10T00:00:00.000Z", "안 씀");
  assert.equal(c.status, "canceled");
  assert.equal(c.next_charge_at, null);
  assert.equal(c.cancel_at_period_end, true);
  assert.equal(c.current_period_end, base.current_period_end);
  assert.equal(c.cancel_reason, "안 씀");
  // 이용 기간이 이미 지난 구독은 바로 종료
  const c2 = applyCancel(base, "2027-03-10T00:00:00.000Z");
  assert.equal(c2.cancel_at_period_end, false);
  // 빌링키 정리
  const cleared = clearBillingKey(c, "2027-01-10T00:00:00.000Z");
  assert.equal(cleared.billing_key_enc, null);
  assert.equal(cleared.billing_key_fp, null);
  assert.equal(cleared.card_last4, "1234"); // 표시용 카드 메타는 남긴다
});

test("orderId: 같은 구독·주기·시도면 항상 같은 값(중복 결제 방지), 토스 규격(6~64자, [A-Za-z0-9-_=])", () => {
  const a = orderIdForCharge("acct:u1", "2027-02-26T00:00:00.000Z", 0);
  const b = orderIdForCharge("acct:u1", "2027-02-26T00:00:00.000Z", 0);
  const c = orderIdForCharge("acct:u1", "2027-02-26T00:00:00.000Z", 1);
  const d = orderIdForCharge("acct:u2", "2027-02-26T00:00:00.000Z", 0);
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.notEqual(a, d);
  assert.match(a, /^[A-Za-z0-9\-_=]{6,64}$/);
  assert.ok(a.length >= 6 && a.length <= 64);
  const sub = withKey(trial(), NOW);
  assert.equal(orderIdForSubscription(sub, "2027-01-26T00:00:00.000Z"), orderIdForCharge(sub.org_id, sub.trial_ends_at, 0));
  assert.equal(CHARGE_ORDER_NAME, "테이블허브 매장 플랜 월 이용료");
  assert.equal(CHARGE_AMOUNT, 19900);
});

// ── 테스트 모드 안전 가드 ───────────────────────────────────────────────────
test("가드: 포트원 V2(기본) · 토스 test_ 키(대체 경로)만 통과, 라이브·미확인 채널은 차단, 미설정은 unconfigured", () => {
  assert.equal(classifySecretKey("test_sk_abc"), "test");
  assert.equal(classifySecretKey("live_sk_abc"), "live");
  assert.equal(classifySecretKey(""), "missing");
  assert.equal(classifySecretKey("abc"), "unknown");
  assert.equal(classifyClientKey("test_ck_abc"), "test");
  assert.equal(classifyClientKey("live_ck_abc"), "live");

  // 포트원 V2 + 토스페이먼츠(신모듈) 테스트 채널(기본)
  const portone = evaluateBillingGuard({ PORTONE_STORE_ID: "store-1", PORTONE_CHANNEL_KEY: "channel-key-1", PORTONE_API_SECRET: "secret-1", PORTONE_TEST_MODE: "1" });
  assert.equal(portone.mode, "portone-test");
  assert.equal(portone.provider, "portone");
  assert.equal(portone.testMode, true);
  assert.equal(portone.canCallProvider, true);
  assert.equal(portone.canIssueBillingKey, true);
  assert.deepEqual(portone.portone, { storeId: "store-1", channelKey: "channel-key-1" });
  assert.equal(portone.clientKey, null);
  // API Secret 이 없으면 카드 등록창까지만 열고 서버 결제 호출은 막는다
  const portoneNoSecret = evaluateBillingGuard({ PORTONE_STORE_ID: "store-1", PORTONE_CHANNEL_KEY: "channel-key-1", PORTONE_TEST_MODE: "1" });
  assert.equal(portoneNoSecret.mode, "portone-test");
  assert.equal(portoneNoSecret.canIssueBillingKey, true);
  assert.equal(portoneNoSecret.canCallProvider, false);
  assert.equal(portoneNoSecret.reason, "portone_secret_missing");
  // PORTONE_TEST_MODE 확인이 없으면(테스트 채널인지 모르면) 차단
  const portoneUnconfirmed = evaluateBillingGuard({ PORTONE_STORE_ID: "store-1", PORTONE_CHANNEL_KEY: "channel-key-1", PORTONE_API_SECRET: "secret-1" });
  assert.equal(portoneUnconfirmed.mode, "blocked-live");
  assert.equal(portoneUnconfirmed.canCallProvider, false);
  assert.equal(portoneUnconfirmed.canIssueBillingKey, false);
  assert.equal(portoneUnconfirmed.portone, null);
  // 포트원 설정이 있으면 토스 키가 같이 있어도 포트원이 우선
  const both = evaluateBillingGuard({ PORTONE_STORE_ID: "store-1", PORTONE_CHANNEL_KEY: "ck-1", PORTONE_API_SECRET: "sec", PORTONE_TEST_MODE: "1", TOSS_CLIENT_KEY: "test_ck_123", TOSS_SECRET_KEY: "test_sk_123" });
  assert.equal(both.provider, "portone");

  // 토스페이먼츠 직접(테스트 키)
  const ok = evaluateBillingGuard({ TOSS_CLIENT_KEY: "test_ck_123", TOSS_SECRET_KEY: "test_sk_123" });
  assert.equal(ok.mode, "test");
  assert.equal(ok.provider, "toss");
  assert.equal(ok.testMode, true);
  assert.equal(ok.canCallProvider, true);
  assert.equal(ok.canIssueBillingKey, true);
  assert.equal(ok.clientKey, "test_ck_123");
  assert.equal(ok.portone, null);

  const missing = evaluateBillingGuard({});
  assert.equal(missing.mode, "unconfigured");
  assert.equal(missing.provider, null);
  assert.equal(missing.canCallProvider, false);
  assert.equal(missing.clientKey, null);
  assert.ok(missing.message.includes("PORTONE_STORE_ID") && missing.message.includes("TOSS_CLIENT_KEY")); // 포트원·토스 테스트 안내 병기

  const half = evaluateBillingGuard({ TOSS_CLIENT_KEY: "test_ck_123" });
  assert.equal(half.mode, "unconfigured");
  assert.equal(half.canCallProvider, false);

  const live = evaluateBillingGuard({ TOSS_CLIENT_KEY: "test_ck_123", TOSS_SECRET_KEY: "live_sk_123" });
  assert.equal(live.mode, "blocked-live");
  assert.equal(live.canCallProvider, false);
  assert.equal(live.canIssueBillingKey, false);
  assert.equal(live.clientKey, null); // 차단되면 클라이언트 키도 내리지 않는다
  assert.equal(evaluateBillingGuard({ TOSS_CLIENT_KEY: "live_ck_123", TOSS_SECRET_KEY: "test_sk_123" }).mode, "blocked-live");

  const unknown = evaluateBillingGuard({ TOSS_CLIENT_KEY: "test_ck_123", TOSS_SECRET_KEY: "weird_key" });
  assert.equal(unknown.mode, "blocked-unknown");
  assert.equal(unknown.canCallProvider, false);
});

test("공개 설정: API Secret 은 절대 내려가지 않고, 차단 상태면 클라이언트 키·포트원 값도 null", () => {
  const pub = publicBillingConfig({ TOSS_CLIENT_KEY: "test_ck_123", TOSS_SECRET_KEY: "test_sk_SECRET", TABLEHUB_BILLING_ENC_KEY: ENC_B64 });
  assert.equal(pub.mode, "test");
  assert.equal(pub.provider, "toss");
  assert.equal(pub.clientKey, "test_ck_123");
  assert.equal(pub.canCallServer, true);
  assert.equal(pub.encKeyConfigured, true);
  assert.ok(!JSON.stringify(pub).includes("test_sk_SECRET"));

  const pubPortone = publicBillingConfig({ PORTONE_STORE_ID: "store-1", PORTONE_CHANNEL_KEY: "channel-key-1", PORTONE_API_SECRET: "portone_SECRET", PORTONE_TEST_MODE: "1", TABLEHUB_BILLING_ENC_KEY: ENC_B64 });
  assert.equal(pubPortone.provider, "portone");
  assert.equal(pubPortone.mode, "portone-test");
  assert.deepEqual(pubPortone.portone, { storeId: "store-1", channelKey: "channel-key-1" });
  assert.ok(!JSON.stringify(pubPortone).includes("portone_SECRET"));

  assert.equal(publicBillingConfig({ TOSS_CLIENT_KEY: "live_ck_1", TOSS_SECRET_KEY: "live_sk_1" }).clientKey, null);
  assert.equal(publicBillingConfig({ PORTONE_STORE_ID: "store-1", PORTONE_CHANNEL_KEY: "channel-key-1" }).portone, null);
  assert.equal(encKeyConfigured({ TABLEHUB_BILLING_ENC_KEY: ENC_B64 }), true);
  assert.equal(encKeyConfigured({ TABLEHUB_BILLING_ENC_KEY: "short" }), false);
  assert.equal(encKeyConfigured({ TABLEHUB_BILLING_ENC_KEY: "" }), false);
});

// ── 빌링키 암호화 ───────────────────────────────────────────────────────────
test("빌링키 암호화: AES-256-GCM 왕복 · 다른 키/변조는 null · 지문은 원문 없이 동일성만", () => {
  const enc = encryptBillingKey("bk_secret_123", ENC_KEY);
  assert.ok(enc.startsWith("v1."));
  assert.ok(!enc.includes("bk_secret_123"));
  assert.equal(decryptBillingKey(enc, ENC_KEY), "bk_secret_123");
  assert.equal(decryptBillingKey(enc, Buffer.alloc(32, 8)), null);
  assert.equal(decryptBillingKey(enc.slice(0, -2) + "AA", ENC_KEY), null);
  assert.equal(decryptBillingKey("garbage", ENC_KEY), null);
  assert.equal(decryptBillingKey(enc, null), null);
  assert.notEqual(encryptBillingKey("bk_secret_123", ENC_KEY), enc); // 매번 다른 IV
  const fp = fingerprintBillingKey("bk_secret_123");
  assert.equal(fp.length, 16);
  assert.equal(fp, fingerprintBillingKey("bk_secret_123"));
  assert.notEqual(fp, fingerprintBillingKey("bk_other"));
  assert.ok(!fp.includes("bk_secret"));
  const gen = generateEncKeyBase64();
  assert.equal(Buffer.from(gen, "base64").length, 32);
  assert.ok(encKeyFromEnv({ TABLEHUB_BILLING_ENC_KEY: gen }));
  assert.equal(encKeyFromEnv({ TABLEHUB_BILLING_ENC_KEY: "bad" }), null);
});

// ── 토스 응답 해석 ──────────────────────────────────────────────────────────
test("토스 Billing 객체: 새 형식(card.number·issuerCode)과 옛 형식(cardCompany·cardNumber) 모두 해석", () => {
  const neu = parseBillingIssue({ billingKey: "bk_1", customerKey: "thc_x", authenticatedAt: "2026-12-26T08:00:00+09:00", method: "카드", card: { issuerCode: "61", number: "433012******1234", cardType: "신용", ownerType: "개인" } });
  assert.ok(neu);
  assert.equal(neu.billingKey, "bk_1");
  assert.equal(neu.cardCompany, "현대카드");
  assert.equal(neu.cardLast4, "1234");
  assert.equal(neu.cardType, "신용");
  assert.equal(neu.issuerCode, "61");

  const old = parseBillingIssue({ billingKey: "bk_2", customerKey: "thc_y", cardCompany: "삼성카드", cardNumber: "511122******9876", card: { cardType: "체크" } });
  assert.ok(old);
  assert.equal(old.cardCompany, "삼성카드");
  assert.equal(old.cardLast4, "9876");
  assert.equal(old.cardType, "체크");

  assert.equal(parseBillingIssue({ customerKey: "x" }), null); // billingKey 없음
  assert.equal(last4Of("433012******1234"), "1234");
  assert.equal(last4Of("12"), null);
  assert.equal(cardCompanyFromCode("11"), "KB국민카드");
  assert.equal(cardCompanyFromCode("ZZ"), null);
  assert.equal(basicAuthHeader("test_sk_abc"), "Basic " + Buffer.from("test_sk_abc:").toString("base64"));
});

test("토스 Payment 객체·에러 해석", () => {
  const p = parsePayment({ paymentKey: "pk_1", orderId: "thb-1", status: "DONE", totalAmount: 19900, approvedAt: "2026-12-26T08:00:00+09:00", mId: "m_1", card: { issuerCode: "51", number: "511122******9876" } });
  assert.equal(p.status, "DONE");
  assert.equal(p.totalAmount, 19900);
  assert.equal(p.cardCompany, "삼성카드");
  assert.equal(p.cardLast4, "9876");
  const e = parseTossError({ code: "REJECT_CARD_COMPANY", message: "카드 거절" }, "fallback");
  assert.deepEqual(e, { code: "REJECT_CARD_COMPANY", message: "카드 거절" });
  assert.deepEqual(parseTossError(null, "fallback"), { code: "UNKNOWN", message: "fallback" });
});

// ── 토스 클라이언트(모킹) ───────────────────────────────────────────────────
test("빌링키 발급 호출: POST /v1/billing/authorizations/issue + Basic(시크릿 키 + ':')", async () => {
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, { billingKey: "bk_issued", customerKey: "thc_x", card: { issuerCode: "61", number: "433012******1234", cardType: "신용" } }));
  const res = await issueBillingKey({ secretKey: "test_sk_abc", authKey: "auth_1", customerKey: "thc_x", fetchImpl });
  assert.equal(res.ok, true);
  if (res.ok) assert.equal(res.data.billingKey, "bk_issued");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.tosspayments.com/v1/billing/authorizations/issue");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].headers.authorization, basicAuthHeader("test_sk_abc"));
  assert.deepEqual(calls[0].body, { authKey: "auth_1", customerKey: "thc_x" });
});

test("자동결제 승인 호출: POST /v1/billing/{billingKey} · Idempotency-Key=orderId · 금액 19,900 · 실패 코드 전달", async () => {
  const okMock = mockFetch(() => jsonResponse(200, { paymentKey: "pk_1", orderId: "thb-abc-20270126-a0", status: "DONE", totalAmount: 19900, card: { issuerCode: "61", number: "433012******1234" } }));
  const ok = await chargeBillingKey({ secretKey: "test_sk_abc", billingKey: "bk_1", customerKey: "thc_x", orderId: "thb-abc-20270126-a0", orderName: CHARGE_ORDER_NAME, amount: CHARGE_AMOUNT, fetchImpl: okMock.fetchImpl });
  assert.equal(ok.ok, true);
  assert.equal(okMock.calls[0].url, "https://api.tosspayments.com/v1/billing/bk_1");
  assert.equal(okMock.calls[0].method, "POST");
  assert.equal(okMock.calls[0].headers["idempotency-key"], "thb-abc-20270126-a0");
  assert.equal(okMock.calls[0].body.amount, 19900);
  assert.equal(okMock.calls[0].body.orderName, "테이블허브 매장 플랜 월 이용료");

  const failMock = mockFetch(() => jsonResponse(400, { code: "REJECT_CARD_COMPANY", message: "카드사 거절" }));
  const fail = await chargeBillingKey({ secretKey: "test_sk_abc", billingKey: "bk_1", customerKey: "thc_x", orderId: "thb-abc-20270226-a0", orderName: CHARGE_ORDER_NAME, amount: CHARGE_AMOUNT, fetchImpl: failMock.fetchImpl });
  assert.equal(fail.ok, false);
  if (!fail.ok) { assert.equal(fail.code, "REJECT_CARD_COMPANY"); assert.equal(fail.message, "카드사 거절"); assert.equal(fail.httpStatus, 400); }

  const netMock = mockFetch(() => { throw new Error("offline"); });
  const net = await chargeBillingKey({ secretKey: "test_sk_abc", billingKey: "bk_1", customerKey: "thc_x", orderId: "thb-abc-20270226-a1", orderName: CHARGE_ORDER_NAME, amount: CHARGE_AMOUNT, fetchImpl: netMock.fetchImpl });
  assert.equal(net.ok, false);
  if (!net.ok) assert.equal(net.code, "NETWORK_ERROR");
});

test("빌링키 삭제(DELETE) · 주문번호로 결제 조회(GET)", async () => {
  const delMock = mockFetch(() => new Response(null, { status: 200 }));
  const del = await deleteBillingKey({ secretKey: "test_sk_abc", billingKey: "bk_1", fetchImpl: delMock.fetchImpl });
  assert.equal(del.ok, true);
  assert.equal(delMock.calls[0].method, "DELETE");
  assert.equal(delMock.calls[0].url, "https://api.tosspayments.com/v1/billing/bk_1");

  const lookMock = mockFetch(() => jsonResponse(200, { paymentKey: "pk_9", orderId: "thb-1", status: "DONE", totalAmount: 19900 }));
  const look = await getPaymentByOrderId({ secretKey: "test_sk_abc", orderId: "thb-1", fetchImpl: lookMock.fetchImpl });
  assert.equal(look.ok, true);
  assert.equal(lookMock.calls[0].method, "GET");
  assert.equal(lookMock.calls[0].url, "https://api.tosspayments.com/v1/payments/orders/thb-1");
});

// ── 정기결제 Cron 코어 ──────────────────────────────────────────────────────
function cronRepo(rows: SubscriptionRow[]): BillingCronRepo & { updated: SubscriptionRow[]; events: NewPaymentEvent[] } {
  const updated: SubscriptionRow[] = [];
  const events: NewPaymentEvent[] = [];
  return {
    updated, events,
    listDue: async (_now: string, limit: number) => rows.slice(0, limit),
    updateSubscription: async (next) => { updated.push(next); },
    addEvent: async (e) => { events.push(e); },
  };
}

test("Cron 가드: 테스트 모드가 아니면(미설정·라이브 차단) 토스 API 를 한 번도 부르지 않고 건너뛴다", async () => {
  for (const env of [{}, { TOSS_CLIENT_KEY: "live_ck_1", TOSS_SECRET_KEY: "live_sk_1" }]) {
    const guard = evaluateBillingGuard(env);
    const repo = cronRepo([withKey(trial(), NOW)]);
    const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, { status: "DONE", totalAmount: 19900 }));
    const out = await runBillingCron({ nowIso: "2027-01-26T00:00:00.000Z", guard, adapter: env.TOSS_SECRET_KEY ? toss(fetchImpl, env.TOSS_SECRET_KEY) : null, encKey: ENC_KEY, repo });
    assert.equal(calls.length, 0);
    assert.equal(out.due, 0);
    assert.equal(out.charged, 0);
    assert.ok(out.reason);
    assert.equal(repo.events.length, 0);
  }
});

test("Cron 결제 성공: 19,900원 승인 → active · 다음 결제일 +1개월 · charge_succeeded 이벤트", async () => {
  const guard = evaluateBillingGuard({ TOSS_CLIENT_KEY: "test_ck_1", TOSS_SECRET_KEY: "test_sk_1" });
  const sub = withKey(trial(), NOW);
  const repo = cronRepo([sub]);
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, { paymentKey: "pk_1", orderId: "x", status: "DONE", totalAmount: 19900 }));
  const dueAt = "2027-01-26T00:00:00.000Z";
  const out = await runBillingCron({ nowIso: dueAt, guard, adapter: toss(fetchImpl), encKey: ENC_KEY, repo });
  assert.equal(out.charged, 1);
  assert.equal(out.failed, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.amount, 19900);
  assert.equal(calls[0].body.orderId, orderIdForCharge(sub.org_id, sub.trial_ends_at, 0));
  const saved = repo.updated[0];
  assert.equal(saved.status, "active");
  assert.equal(saved.current_period_start, dueAt);
  assert.equal(saved.current_period_end, addMonthsIso(dueAt, 1));
  assert.equal(saved.next_charge_at, addMonthsIso(dueAt, 1));
  assert.equal(repo.events[0].kind, "charge_succeeded");
  assert.equal(repo.events[0].amount, 19900);
  assert.equal(repo.events[0].payment_key, "pk_1");
});

test("Cron 결제 실패: past_due · 1일 뒤 재시도 · charge_failed 이벤트 / 3번째 실패는 해지", async () => {
  const guard = evaluateBillingGuard({ TOSS_CLIENT_KEY: "test_ck_1", TOSS_SECRET_KEY: "test_sk_1" });
  const sub = applyChargeSuccess(withKey(trial(), NOW), NOW);
  const dueAt = sub.next_charge_at!;
  const repo = cronRepo([sub]);
  const { fetchImpl } = mockFetch(() => jsonResponse(400, { code: "REJECT_CARD_COMPANY", message: "한도 초과" }));
  const out = await runBillingCron({ nowIso: dueAt, guard, adapter: toss(fetchImpl), encKey: ENC_KEY, repo });
  assert.equal(out.failed, 1);
  assert.equal(repo.updated[0].status, "past_due");
  assert.equal(repo.updated[0].failed_attempts, 1);
  assert.equal(repo.updated[0].next_charge_at, new Date(Date.parse(dueAt) + 86400000).toISOString());
  assert.equal(repo.events[0].kind, "charge_failed");
  assert.ok(repo.events[0].message?.includes("REJECT_CARD_COMPANY"));
  assert.equal(repo.events[0].payment_key, null);

  const repo3 = cronRepo([{ ...sub, failed_attempts: 2, status: "past_due" }]);
  const out3 = await runBillingCron({ nowIso: dueAt, guard, adapter: toss(fetchImpl), encKey: ENC_KEY, repo: repo3 });
  assert.equal(out3.canceled, 1);
  assert.equal(repo3.updated[0].status, "canceled");
  assert.equal(repo3.updated[0].next_charge_at, null);
});

test("Cron: ALREADY_PROCESSED_PAYMENT → 주문번호로 조회해 DONE 이면 성공으로 정리(이중 결제 없음)", async () => {
  const guard = evaluateBillingGuard({ TOSS_CLIENT_KEY: "test_ck_1", TOSS_SECRET_KEY: "test_sk_1" });
  const sub = applyChargeSuccess(withKey(trial(), NOW), NOW);
  const repo = cronRepo([sub]);
  const { fetchImpl, calls } = mockFetch((c) => {
    if (c.method === "POST") return jsonResponse(400, { code: "ALREADY_PROCESSED_PAYMENT", message: "이미 처리된 결제" });
    return jsonResponse(200, { paymentKey: "pk_prev", orderId: c.url.split("/").pop(), status: "DONE", totalAmount: 19900 });
  });
  const out = await runBillingCron({ nowIso: sub.next_charge_at!, guard, adapter: toss(fetchImpl), encKey: ENC_KEY, repo });
  assert.equal(out.charged, 1);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].method, "GET");
  assert.equal(repo.updated[0].status, "active");
  assert.equal(repo.events[0].kind, "charge_succeeded");
  assert.equal(repo.events[0].payment_key, "pk_prev");
});

test("Cron: 복호화 실패는 결제하지 않고 skipped · dryRun 은 아무것도 결제하지 않는다", async () => {
  const guard = evaluateBillingGuard({ TOSS_CLIENT_KEY: "test_ck_1", TOSS_SECRET_KEY: "test_sk_1" });
  const sub = applyChargeSuccess(withKey(trial(), NOW), NOW);
  const repo = cronRepo([sub]);
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, { status: "DONE", totalAmount: 19900 }));
  const out = await runBillingCron({ nowIso: sub.next_charge_at!, guard, adapter: toss(fetchImpl), encKey: Buffer.alloc(32, 9), repo });
  assert.equal(calls.length, 0);
  assert.equal(out.skipped, 1);
  assert.equal(repo.events[0].kind, "charge_skipped");

  const repo2 = cronRepo([sub]);
  const dry = await runBillingCron({ nowIso: sub.next_charge_at!, guard, adapter: toss(fetchImpl), encKey: ENC_KEY, repo: repo2, dryRun: true });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.due, 1);
  assert.equal(dry.results[0].outcome, "dry");
  assert.equal(repo2.updated.length, 0);
  assert.equal(calls.length, 0);
});

test("Cron: 여러 건은 나눠 동시에 처리하고 결과를 모두 집계한다", async () => {
  const guard = evaluateBillingGuard({ TOSS_CLIENT_KEY: "test_ck_1", TOSS_SECRET_KEY: "test_sk_1" });
  const subs = [0, 1, 2].map((i) => applyChargeSuccess(withKey(trial({ ...trial(), id: `sub-${i}`, org_id: `acct:u${i}` }), NOW), NOW));
  const repo = cronRepo(subs);
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, { paymentKey: "pk", status: "DONE", totalAmount: 19900 }));
  const out = await runBillingCron({ nowIso: subs[0].next_charge_at!, guard, adapter: toss(fetchImpl), encKey: ENC_KEY, repo, concurrency: 2 });
  assert.equal(out.due, 3);
  assert.equal(out.charged, 3);
  assert.equal(calls.length, 3);
  assert.equal(new Set(calls.map((c) => c.body.orderId)).size, 3);
});

// ── 웹훅 서명 ───────────────────────────────────────────────────────────────
test("웹훅 서명: HMAC-SHA256('본문:전송시각') · 여러 v1 중 하나 일치 · 5분 초과 거부 · 변조 거부", () => {
  const secret = "s".repeat(64);
  const body = JSON.stringify({ eventType: "PAYMENT_STATUS_CHANGED", eventId: "ev_1", data: { orderId: "thb-1", status: "DONE", totalAmount: 19900 } });
  const t = "2026-12-26T08:00:00.000Z";
  const nowMs = Date.parse(t) + 30_000;
  const sig = computeTossWebhookSignature(body, t, secret);
  assert.equal(sig, createHmac("sha256", secret).update(`${body}:${t}`).digest("base64"));
  assert.equal(verifyTossWebhook({ rawBody: body, transmissionTime: t, signatureHeader: `v1:${sig}`, secret, nowMs }).ok, true);
  // 서명 2개(키 교체 기간) 중 하나만 맞아도 통과
  assert.equal(verifyTossWebhook({ rawBody: body, transmissionTime: t, signatureHeader: `v1:${Buffer.from("bad").toString("base64")}, v1:${sig}`, secret, nowMs }).ok, true);
  assert.equal(verifyTossWebhook({ rawBody: body, transmissionTime: t, signatureHeader: `v1:${sig}`, secret, nowMs }).reason, undefined);
  // 다른 비밀키
  assert.deepEqual(verifyTossWebhook({ rawBody: body, transmissionTime: t, signatureHeader: `v1:${sig}`, secret: "x".repeat(64), nowMs }), { ok: false, reason: "mismatch" });
  // 본문 변조
  assert.equal(verifyTossWebhook({ rawBody: body.replace("19900", "1"), transmissionTime: t, signatureHeader: `v1:${sig}`, secret, nowMs }).ok, false);
  // 5분 초과
  assert.equal(verifyTossWebhook({ rawBody: body, transmissionTime: t, signatureHeader: `v1:${sig}`, secret, nowMs: Date.parse(t) + 301_000 }).reason, "stale");
  // 헤더·비밀키 없음
  assert.equal(verifyTossWebhook({ rawBody: body, transmissionTime: null, signatureHeader: `v1:${sig}`, secret, nowMs }).reason, "missing");
  assert.equal(verifyTossWebhook({ rawBody: body, transmissionTime: t, signatureHeader: null, secret, nowMs }).reason, "missing");
  assert.equal(verifyTossWebhook({ rawBody: body, transmissionTime: t, signatureHeader: `v1:${sig}`, secret: "", nowMs }).reason, "secret-missing");
  // 형식이 v1: 이 아님
  assert.equal(verifyTossWebhook({ rawBody: body, transmissionTime: t, signatureHeader: "v0:abc", secret, nowMs }).reason, "bad-format");
});

test("웹훅 본문 해석: eventId·eventType·orderId·status·totalAmount", () => {
  const p = parseTossWebhook(JSON.stringify({ eventType: "PAYMENT_STATUS_CHANGED", eventId: "ev_1", data: { orderId: "thb-1", paymentKey: "pk_1", status: "DONE", totalAmount: 19900, mId: "m_1" } }));
  assert.deepEqual(p, { eventId: "ev_1", eventType: "PAYMENT_STATUS_CHANGED", orderId: "thb-1", paymentKey: "pk_1", status: "DONE", totalAmount: 19900, mId: "m_1" });
  assert.equal(parseTossWebhook("not json"), null);
  assert.equal(parseTossWebhook(JSON.stringify({ eventType: "BILLING_DELETED", data: {} }))?.orderId, null);
});

// ── 뷰 모델 ────────────────────────────────────────────────────────────────
test("뷰 모델: 결제내역은 성공/실패만 최신순 10건 · 컷아웃(테스트+암호화 키)일 때만 customerKey 노출", () => {
  const sub = withKey(trial(), NOW);
  const events: PaymentEventRow[] = [
    { id: "e1", subscription_id: sub.id, org_id: sub.org_id, kind: "trial_started", provider: "system", event_id: null, order_id: null, payment_key: null, amount: 0, status: "trialing", message: null, payload: {}, created_at: NOW },
    { id: "e2", subscription_id: sub.id, org_id: sub.org_id, kind: "charge_succeeded", provider: "toss", event_id: null, order_id: "thb-1", payment_key: "pk_1", amount: 19900, status: "DONE", message: null, payload: {}, created_at: "2027-01-26T00:00:00.000Z" },
    { id: "e3", subscription_id: sub.id, org_id: sub.org_id, kind: "charge_failed", provider: "toss", event_id: null, order_id: "thb-2", payment_key: null, amount: 19900, status: "failed", message: "REJECT_CARD_COMPANY: 거절", payload: {}, created_at: "2027-02-26T00:00:00.000Z" },
    { id: "e4", subscription_id: sub.id, org_id: sub.org_id, kind: "webhook", provider: "toss", event_id: "ev_1", order_id: "thb-1", payment_key: "pk_1", amount: 19900, status: "DONE", message: "PAYMENT_STATUS_CHANGED", payload: {}, created_at: "2027-01-26T00:00:05.000Z" },
  ];
  const config = publicBillingConfig({ TOSS_CLIENT_KEY: "test_ck_1", TOSS_SECRET_KEY: "test_sk_1", TABLEHUB_BILLING_ENC_KEY: ENC_B64 });
  const view = toBillingView({ sub, events, nowIso: NOW, config, canManage: true, deletion: null });
  assert.equal(view.payments.length, 2);
  assert.equal(view.payments[0].kind, "charge_failed");
  assert.equal(view.payments[1].kind, "charge_succeeded");
  assert.equal(view.phase, "trial");
  assert.equal(view.trialDaysLeft, 30);
  assert.equal(view.hasBillingKey, true);
  assert.deepEqual(view.card, { company: "현대카드", last4: "1234", type: "신용" });
  assert.equal(view.checkout.available, true);
  assert.equal(view.checkout.clientKey, "test_ck_1");
  assert.equal(view.checkout.customerKey, sub.customer_key);

  const noEnc = toBillingView({ sub, events, nowIso: NOW, config: publicBillingConfig({ TOSS_CLIENT_KEY: "test_ck_1", TOSS_SECRET_KEY: "test_sk_1" }), canManage: false, deletion: { id: "d1", user_id: "u1", email: null, name: null, member_id: null, org_id: sub.org_id, reason: null, status: "requested", mode: "soft", requested_at: NOW, processed_at: null, note: null } });
  assert.equal(noEnc.checkout.available, false);
  assert.equal(noEnc.checkout.customerKey, null);
  assert.equal(noEnc.checkout.clientKey, null);
  assert.equal(noEnc.canManage, false);
  assert.equal(noEnc.deletionRequest?.id, "d1");
});

test("상태 문구: 앱(네이티브)에서는 요금 문구를 넣지 않는다", () => {
  const sub = withKey(trial(), NOW);
  const nativeTrial = statusCopy(sub, NOW, { native: true });
  assert.ok(nativeTrial.title.includes("D-30"));
  assert.ok(!/19,900|원/.test(nativeTrial.detail));
  const webTrial = statusCopy(sub, NOW);
  assert.ok(webTrial.detail.length > nativeTrial.detail.length);

  const active = applyChargeSuccess(sub, NOW);
  assert.ok(/19,900원/.test(statusCopy(active, NOW).detail));
  assert.ok(!/19,900/.test(statusCopy(active, NOW, { native: true }).detail));

  assert.equal(statusCopy(sub, "2027-02-01T00:00:00.000Z", { native: true }).detail, NATIVE_MANAGE_NOTICE);
  assert.ok(/19,900원/.test(statusCopy(sub, "2027-02-01T00:00:00.000Z").detail));
  const canceled = applyCancel(active, NOW);
  assert.ok(statusCopy(canceled, NOW).title.includes("까지 이용 가능"));
});

// ── SQL 마이그레이션 ────────────────────────────────────────────────────────
test("0114 마이그레이션: 구독·결제이벤트·탈퇴요청 테이블, 필수 컬럼·제약·RLS 정책, anon 권한 제거", () => {
  const sql = src("../supabase/migrations/0114_tablehub_billing.sql");
  for (const t of ["tablehub_subscriptions", "tablehub_payment_events", "tablehub_account_deletions"]) {
    assert.ok(sql.includes(`create table if not exists public.${t}`), t);
    assert.ok(sql.includes(`alter table public.${t} enable row level security`), `rls ${t}`);
  }
  for (const col of ["org_id", "user_id", "plan", "status", "trial_ends_at", "current_period_end", "next_charge_at", "billing_key_enc", "billing_key_fp", "card_company", "card_last4", "canceled_at", "cancel_at_period_end", "customer_key"]) {
    assert.ok(new RegExp(`\\b${col}\\b`).test(sql), col);
  }
  assert.ok(sql.includes("check (plan in ('trial', 'monthly_19900'))"));
  assert.ok(sql.includes("check (status in ('trialing', 'active', 'past_due', 'canceled'))"));
  assert.ok(sql.includes("check (kind in ("));
  assert.ok(sql.includes("'charge_succeeded', 'charge_failed'"));
  assert.ok(sql.includes("revoke all on public.tablehub_subscriptions from anon"));
  assert.ok(sql.includes("create policy th_sub_select_own on public.tablehub_subscriptions"));
  assert.ok(sql.includes("create policy th_payev_select_own on public.tablehub_payment_events"));
  assert.ok(sql.includes("create policy th_del_insert_own on public.tablehub_account_deletions"));
  // authenticated 에게 쓰기 정책을 주지 않는다(쓰기는 서버 service_role 만).
  assert.ok(!/for (insert|update|delete) to authenticated/.test(sql.split("tablehub_subscriptions")[1]?.split("tablehub_payment_events")[0] ?? ""));
  assert.ok(sql.includes("create unique index if not exists th_payev_event_uidx"));
  assert.ok(sql.includes("create unique index if not exists th_payev_order_success_uidx"));
  // 원문 빌링키·전체 카드번호를 담는 컬럼은 없다.
  assert.ok(!/\bbilling_key\s+text\b/.test(sql));
  assert.ok(!/\bcard_number\b/.test(sql));
});

// ── 포트원 V2 + 토스페이먼츠(신모듈) 채널 (2026-12-26 대표님 추천안 확정) ──────────
test("포트원 V2 응답 해석: 빌링키 정보(ISSUED·카드 브랜드→한글·끝4자리)와 결제(PAID→DONE)", () => {
  assert.equal(portoneBrandToKorean("HYUNDAI_CARD"), "현대카드");
  assert.equal(portoneBrandToKorean("SAMSUNG"), "삼성카드");
  assert.equal(portoneBrandToKorean("KB_CARD"), "KB국민카드");
  assert.equal(portoneBrandToKorean(null), null);

  const info = parsePortoneBillingKey({ status: "ISSUED", billingKey: "billing-key-1", customer: { id: "thc_x" }, methods: { card: { brand: "HYUNDAI_CARD", number: "433012******1234", cardType: "CARD" } } });
  assert.ok(info);
  assert.equal(info?.status, "ISSUED");
  assert.equal(info?.customerId, "thc_x");
  assert.equal(info?.cardCompany, "현대카드");
  assert.equal(info?.cardLast4, "1234");
  const deleted = parsePortoneBillingKey({ status: "DELETED", billingKey: "billing-key-1" });
  assert.equal(deleted?.status, "DELETED");
  assert.equal(parsePortoneBillingKey({ status: "ISSUED" }), null); // billingKey 없음

  const pay = parsePortonePayment({ payment: { id: "thb-1", status: "PAID", pgTxId: "pg_1", amount: { total: 19900 }, paidAt: "2027-01-26T00:00:00.000Z" } });
  assert.equal(pay?.status, "DONE"); // 내부 형식 DONE 으로 통일
  assert.equal(pay?.rawStatus, "PAID");
  assert.equal(pay?.totalAmount, 19900);
  assert.equal(pay?.orderId, "thb-1");
  assert.equal(pay?.paymentKey, "pg_1");
  assert.deepEqual(parsePortoneError({ type: "PaymentAlreadyPaidError", message: "이미 결제됨" }, "fallback"), { code: "PaymentAlreadyPaidError", message: "이미 결제됨" });
});

test("포트원 클라이언트: Authorization: PortOne <API Secret> · /payments/{id}/billing-key · /billing-keys/{key} 조회·삭제", async () => {
  const chargeMock = mockFetch(() => jsonResponse(200, { payment: { id: "thb-1", status: "PAID", pgTxId: "pg_1", amount: { total: 19900 } } }));
  const charged = await chargePortoneBillingKey({ apiSecret: "portone_SECRET", storeId: "store-1", channelKey: "channel-key-1", billingKey: "billing-key-1", paymentId: "thb-1", orderName: CHARGE_ORDER_NAME, amount: CHARGE_AMOUNT, customerId: "thc_x", fetchImpl: chargeMock.fetchImpl });
  assert.equal(charged.ok, true);
  assert.equal(chargeMock.calls[0].url, `${PORTONE_API_BASE}/payments/thb-1/billing-key`);
  assert.equal(chargeMock.calls[0].method, "POST");
  assert.equal(chargeMock.calls[0].headers.authorization, "PortOne portone_SECRET");
  assert.equal(chargeMock.calls[0].headers["idempotency-key"], "thb-1");
  assert.equal(chargeMock.calls[0].body.storeId, "store-1");
  assert.equal(chargeMock.calls[0].body.channelKey, "channel-key-1");
  assert.equal(chargeMock.calls[0].body.amount.total, 19900);
  assert.equal(chargeMock.calls[0].body.currency, "KRW");
  assert.equal(chargeMock.calls[0].body.customer.id, "thc_x");

  const lookMock = mockFetch(() => jsonResponse(200, { status: "ISSUED", billingKey: "billing-key-1", customer: { id: "thc_x" } }));
  const looked = await getPortoneBillingKey({ apiSecret: "portone_SECRET", billingKey: "billing-key-1", fetchImpl: lookMock.fetchImpl });
  assert.equal(looked.ok, true);
  assert.equal(lookMock.calls[0].url, `${PORTONE_API_BASE}/billing-keys/billing-key-1`);

  const delMock = mockFetch(() => new Response(null, { status: 200 }));
  const del = await deletePortoneBillingKey({ apiSecret: "portone_SECRET", billingKey: "billing-key-1", fetchImpl: delMock.fetchImpl });
  assert.equal(del.ok, true);
  assert.equal(delMock.calls[0].method, "DELETE");

  const payMock = mockFetch(() => jsonResponse(200, { id: "thb-1", status: "PAID", amount: { total: 19900 } }));
  const got = await getPortonePayment({ apiSecret: "portone_SECRET", paymentId: "thb-1", fetchImpl: payMock.fetchImpl });
  assert.equal(got.ok, true);
  assert.equal(payMock.calls[0].url, `${PORTONE_API_BASE}/payments/thb-1`);

  const failMock = mockFetch(() => jsonResponse(400, { type: "BillingKeyNotFoundError", message: "빌링키 없음" }));
  const failed = await deletePortoneBillingKey({ apiSecret: "portone_SECRET", billingKey: "bk", fetchImpl: failMock.fetchImpl });
  assert.equal(failed.ok, false);
  if (!failed.ok) assert.equal(failed.code, "BillingKeyNotFoundError");
});

test("어댑터 선택: 포트원 채널이 있으면 포트원, 없으면 토스 테스트 키, 가드가 막으면 null", () => {
  const f = mockFetch(() => jsonResponse(200, {})).fetchImpl;
  const portoneGuard = evaluateBillingGuard({ PORTONE_STORE_ID: "store-1", PORTONE_CHANNEL_KEY: "channel-key-1", PORTONE_API_SECRET: "sec", PORTONE_TEST_MODE: "1" });
  const a1 = buildBillingAdapter({ PORTONE_STORE_ID: "store-1", PORTONE_CHANNEL_KEY: "channel-key-1", PORTONE_API_SECRET: "sec", PORTONE_TEST_MODE: "1" }, portoneGuard, f);
  assert.equal(a1?.provider, "portone");

  const tossEnv = { TOSS_CLIENT_KEY: "test_ck_123", TOSS_SECRET_KEY: "test_sk_123" };
  const a2 = buildBillingAdapter(tossEnv, evaluateBillingGuard(tossEnv), f);
  assert.equal(a2?.provider, "toss");

  const blockedEnv = { TOSS_CLIENT_KEY: "live_ck_1", TOSS_SECRET_KEY: "live_sk_1" };
  assert.equal(buildBillingAdapter(blockedEnv, evaluateBillingGuard(blockedEnv), f), null);
  // 포트원 API Secret 이 없으면 서버 호출 불가 → null
  const noSecretEnv = { PORTONE_STORE_ID: "store-1", PORTONE_CHANNEL_KEY: "channel-key-1", PORTONE_TEST_MODE: "1" };
  assert.equal(buildBillingAdapter(noSecretEnv, evaluateBillingGuard(noSecretEnv), f), null);
});

test("Cron(포트원 V2): 19,900원 결제 승인(PAID) → active · 다음 결제일 +1개월 · charge_succeeded(provider=portone)", async () => {
  const guard = evaluateBillingGuard({ PORTONE_STORE_ID: "store-1", PORTONE_CHANNEL_KEY: "channel-key-1", PORTONE_API_SECRET: "portone_SECRET", PORTONE_TEST_MODE: "1" });
  const sub = withKey(trial(), NOW);
  const repo = cronRepo([sub]);
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, { payment: { id: "x", status: "PAID", pgTxId: "pg_9", amount: { total: 19900 } } }));
  const dueAt = "2027-01-26T00:00:00.000Z";
  const out = await runBillingCron({ nowIso: dueAt, guard, adapter: portone(fetchImpl), encKey: ENC_KEY, repo });
  assert.equal(out.provider, "portone");
  assert.equal(out.charged, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${PORTONE_API_BASE}/payments/${encodeURIComponent(orderIdForCharge(sub.org_id, sub.trial_ends_at, 0))}/billing-key`);
  assert.equal(repo.updated[0].status, "active");
  assert.equal(repo.updated[0].current_period_end, addMonthsIso(dueAt, 1));
  assert.equal(repo.events[0].kind, "charge_succeeded");
  assert.equal(repo.events[0].provider, "portone");
  assert.equal(repo.events[0].payment_key, "pg_9");
});

// ── 실수령 단가(VAT 보정) ────────────────────────────────────────────────────
test("실수령 단가: 빌링 3.23% VAT 별도 기준 월 19,900원 → 실질 실수령 19,193원(19,243원 미사용)", () => {
  assert.equal(BILLING_FEE_RATE, 0.0323);
  assert.equal(estimateNetProceeds(19900), 19193);
  assert.equal(MONTHLY_NET_PROCEEDS_KRW, 19193);
  assert.notEqual(MONTHLY_NET_PROCEEDS_KRW, 19243);
  // 29,900원 → 28,838원, 39,900원 → 38,482원 (노트 표와 일치)
  assert.equal(estimateNetProceeds(29900), 28838);
  assert.equal(estimateNetProceeds(39900), 38482);
});

// ── 구독 심사 필수 고지 ──────────────────────────────────────────────────────
test("/refund: 무료 체험→유료 전환 30일 전 별도 동의 고지 · 영업시간 외 24시간 원클릭 해지 고지", () => {
  const refundText = REFUND_SECTIONS.map((s) => [s.heading, ...(s.paragraphs ?? []), ...(s.bullets ?? [])].join("\n")).join("\n");
  assert.ok(refundText.includes("유료 전환 30일 전"));
  assert.ok(refundText.includes("별도 동의"));
  assert.ok(refundText.includes("영업시간 외에도 24시간"));
  assert.ok(refundText.includes("원클릭"));
  assert.ok(refundText.includes("위약금은 0원"));
  assert.ok(refundText.includes("월 19,900원"));
  assert.ok(refundText.includes("상품권·캐시·포인트"));
  assert.ok(refundText.includes(CONFIRM_PLACEHOLDER));

  const termsText = TERMS_SECTIONS.map((s) => [s.heading, ...(s.paragraphs ?? []), ...(s.bullets ?? [])].join("\n")).join("\n");
  assert.ok(termsText.includes("유료 전환 30일 전"));
  assert.ok(termsText.includes("영업시간 외에도 24시간"));
  assert.ok(termsText.includes("월 19,900원"));
  const privacyText = PRIVACY_SECTIONS.map((s) => [s.heading, ...(s.paragraphs ?? []), ...(s.bullets ?? [])].join("\n")).join("\n");
  assert.ok(privacyText.includes("포트원 V2"));
  assert.ok(privacyText.includes("토스페이먼츠"));
});

test("법무·푸터 사업자정보: 확정 전 항목은 [확인 필요] · 이메일 uc@unocompany.net · 전화는 공식 050 안심번호 0507-0179-3633(010·타 법인 번호 금지)", () => {
  const legal = src("../src/tablehub/lib/legal.ts");
  assert.ok(!legal.includes("02-6405-6667")); // 뷰티밤 번호 사용 금지
  assert.ok(!legal.includes("010-8861-9468")); // 대표님 개인 번호를 공개 페이지에 적지 않는다
  assert.ok(!/010-\d{4}-\d{4}/.test(legal));
  assert.ok(!/\d{3}-\d{2}-\d{5}/.test(legal)); // 사업자등록번호를 지어내지 않는다
  assert.ok(legal.includes("uc@unocompany.net"));
  assert.ok(legal.includes("0507-0179-3633"));
  assert.ok(!legal.includes("050 안심번호 발급 후 입력")); // 발급 완료 — 자리표시자 제거
  assert.ok(legal.includes("서울특별시 강남구 압구정로4길 13-13, 302호"));
  for (const f of BUSINESS_INFO) {
    if (f.label === "고객센터 이메일") assert.equal(f.value, "uc@unocompany.net");
    else if (f.label === "고객센터 연락처") assert.equal(f.value, "0507-0179-3633");
    else if (f.label === "사업장 주소") assert.equal(f.value, "서울특별시 강남구 압구정로4길 13-13, 302호");
    else assert.equal(f.value, CONFIRM_PLACEHOLDER, f.label);
  }
  const labels = BUSINESS_INFO.map((f) => f.label).join(",");
  for (const k of ["상호", "대표자", "사업자등록번호", "통신판매업 신고번호", "사업장 주소", "고객센터 연락처", "고객센터 이메일"]) assert.ok(labels.includes(k), k);
  // 개인정보 보호책임자·환불 문의 이메일도 같은 값으로 통일
  const privacyText = PRIVACY_SECTIONS.map((s) => [...(s.paragraphs ?? []), ...(s.bullets ?? [])].join("\n")).join("\n");
  const refundText = REFUND_SECTIONS.map((s) => [...(s.paragraphs ?? []), ...(s.bullets ?? [])].join("\n")).join("\n");
  assert.ok(privacyText.includes("uc@unocompany.net"));
  assert.ok(refundText.includes("uc@unocompany.net"));
  assert.ok(privacyText.includes("0507-0179-3633"));
  assert.ok(refundText.includes("0507-0179-3633"));
  assert.ok(!privacyText.includes("010-8861-9468") && !refundText.includes("010-8861-9468"));
});
