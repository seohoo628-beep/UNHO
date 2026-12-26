// 테이블허브 구독·정기결제 서비스(서버 전용). API 라우트·Cron 이 부르는 실제 동작을 한곳에 모은다.
// 2026-12-26 대표님 확정: 결제 기반은 포트원 V2 + 토스페이먼츠(신모듈) 채널.
//   · 가드가 포트원 V2 설정(PORTONE_STORE_ID·PORTONE_CHANNEL_KEY·PORTONE_API_SECRET, PORTONE_TEST_MODE=1)을 보면 포트원 어댑터,
//     없으면 토스페이먼츠 직접 빌링키(test_ 키) 어댑터로 동작한다.
//   · 모든 결제 호출은 evaluateBillingGuard() 로 "테스트"임을 확인한 뒤에만 한다(라이브 키·미확인 채널은 항상 차단).
import { randomUUID } from "crypto";
import { encKeyConfigured, evaluateBillingGuard, publicBillingConfig, type BillingEnv, type BillingGuardResult, type PublicBillingConfig } from "../lib/billing/guard";
import { decryptBillingKey, encKeyFromEnv, encryptBillingKey, fingerprintBillingKey } from "../lib/billing/crypto";
import { CHARGE_ORDER_NAME, applyBillingKeyRegistered, applyCancel, applyChargeSuccess, clearBillingKey, newCustomerKey, newTrialRow } from "../lib/billing/subscription";
import { MONTHLY_PRICE_KRW } from "../lib/billing/plans";
import { runBillingCron, type BillingCronRepo, type BillingCronSummary } from "../lib/billing/cronCore";
import { buildBillingAdapter, type BillingAdapter } from "../lib/billing/adapter";
import { issueBillingKey, type FetchLike } from "../lib/billing/tossClient";
import { getPortoneBillingKey } from "../lib/billing/portoneClient";
import { parseTossWebhook, verifyTossWebhook, WEBHOOK_SIGNATURE_HEADER, WEBHOOK_TIME_HEADER } from "../lib/billing/webhook";
import { toBillingView, type BillingView } from "../lib/billing/view";
import type { NewPaymentEvent, SubscriptionRow } from "../lib/billing/types";
import type { BillingIdentity } from "./billingAuth";
import * as store from "./billingStore";
import { BillingDbNotReadyError } from "./billingStore";

export type Res<T = unknown> = { ok: true; data: T } | { ok: false; status: number; code: string; error: string };
const ok = <T>(data: T): Res<T> => ({ ok: true, data });
const fail = (status: number, code: string, error: string): Res<never> => ({ ok: false, status, code, error });

export function billingEnv(): BillingEnv {
  return {
    PORTONE_STORE_ID: process.env.PORTONE_STORE_ID ?? null,
    PORTONE_CHANNEL_KEY: process.env.PORTONE_CHANNEL_KEY ?? null,
    PORTONE_API_SECRET: process.env.PORTONE_API_SECRET ?? null,
    PORTONE_TEST_MODE: process.env.PORTONE_TEST_MODE ?? null,
    TOSS_CLIENT_KEY: process.env.TOSS_CLIENT_KEY ?? null,
    TOSS_SECRET_KEY: process.env.TOSS_SECRET_KEY ?? null,
    TABLEHUB_BILLING_ENC_KEY: process.env.TABLEHUB_BILLING_ENC_KEY ?? null,
  };
}
export function currentGuard(): BillingGuardResult {
  return evaluateBillingGuard(billingEnv());
}
export function currentPublicConfig(): PublicBillingConfig {
  return publicBillingConfig(billingEnv());
}
function adapterFor(env: BillingEnv, guard: BillingGuardResult, fetchImpl: FetchLike): BillingAdapter | null {
  return buildBillingAdapter(env, guard, fetchImpl);
}

/** 구독 행이 없으면 30일 무료 체험으로 만든다(가입 첫 요청 시 1회). */
export async function ensureSubscription(identity: BillingIdentity, nowIso = new Date().toISOString()): Promise<SubscriptionRow> {
  const existing = await store.getSubscriptionByOrg(identity.orgId);
  if (existing) return existing;
  const row = newTrialRow({
    id: randomUUID(), orgId: identity.orgId, userId: identity.userId, storeId: identity.storeId, customerKey: newCustomerKey(), nowIso,
  });
  const { row: saved, created } = await store.insertTrialSubscription(row);
  if (created) {
    await store.addPaymentEvent({
      subscription_id: saved.id, org_id: saved.org_id, kind: "trial_started", provider: "system", event_id: null, order_id: null,
      payment_key: null, amount: 0, status: "trialing", message: "가입 후 30일 무료 체험 시작", payload: { trialEndsAt: saved.trial_ends_at }, created_at: nowIso,
    }).catch(() => undefined);
  }
  return saved;
}

export async function buildBillingView(identity: BillingIdentity, nowIso = new Date().toISOString()): Promise<BillingView> {
  const sub = await ensureSubscription(identity, nowIso);
  const [events, deletion] = await Promise.all([
    store.listPaymentEvents(identity.orgId, 20),
    store.latestDeletionRequest({ userId: identity.userId, memberId: identity.memberId, email: identity.email }).catch(() => null),
  ]);
  return toBillingView({ sub, events, nowIso, config: currentPublicConfig(), canManage: identity.canManage, deletion });
}

export interface CheckoutPrepare {
  provider: "portone" | "toss";
  /** 포트원 V2 브라우저 SDK 용 공개 값(PortOne.requestIssueBillingKey) */
  portone: { storeId: string; channelKey: string } | null;
  /** 토스페이먼츠 직접 연동일 때 브라우저 SDK 용 클라이언트 키 */
  clientKey: string | null;
  customerKey: string;
  amount: number;
  orderName: string;
  testMode: true;
}

/** 카드 등록창을 열기 전에 필요한 값. 가드가 꺼져 있으면 이유를 돌려준다. */
export async function prepareCheckout(identity: BillingIdentity): Promise<Res<CheckoutPrepare>> {
  if (!identity.canManage) return fail(403, "FORBIDDEN", "구독은 대표 권한 계정에서만 시작할 수 있습니다.");
  const env = billingEnv();
  const guard = evaluateBillingGuard(env);
  if (!guard.canIssueBillingKey) return fail(guard.mode === "unconfigured" ? 503 : 409, guard.reason ?? "GUARD_BLOCKED", guard.message);
  if (!encKeyConfigured(env)) return fail(503, "ENC_KEY_MISSING", "서버 암호화 키(TABLEHUB_BILLING_ENC_KEY, 32바이트 base64)가 없어 빌링키를 안전하게 저장할 수 없습니다.");
  const sub = await ensureSubscription(identity);
  if (guard.provider === "portone" && guard.portone) {
    return ok({ provider: "portone", portone: guard.portone, clientKey: null, customerKey: sub.customer_key, amount: MONTHLY_PRICE_KRW, orderName: CHARGE_ORDER_NAME, testMode: true });
  }
  return ok({ provider: "toss", portone: null, clientKey: guard.clientKey, customerKey: sub.customer_key, amount: MONTHLY_PRICE_KRW, orderName: CHARGE_ORDER_NAME, testMode: true });
}

export interface CompleteBillingKeyResult {
  view: BillingView;
  card: { company: string | null; last4: string | null; type: string | null };
}

/**
 * 카드 등록 결과를 빌링키로 저장한다.
 *   · 포트원 V2: 브라우저 SDK(PortOne.requestIssueBillingKey)가 돌려준 billingKey 를 받아 → GET /billing-keys 로 ISSUED 확인 후 암호화 저장
 *   · 토스페이먼츠 직접: 카드 등록창 콜백의 authKey·customerKey 로 빌링키 발급 API 호출 후 암호화 저장
 */
export async function completeBillingKey(
  identity: BillingIdentity,
  input: { authKey?: string | null; customerKey?: string | null; billingKey?: string | null },
  nowIso = new Date().toISOString(),
  fetchImpl: FetchLike = fetch,
): Promise<Res<CompleteBillingKeyResult>> {
  if (!identity.canManage) return fail(403, "FORBIDDEN", "구독은 대표 권한 계정에서만 관리할 수 있습니다.");
  const env = billingEnv();
  const guard = evaluateBillingGuard(env);
  if (!guard.testMode) return fail(409, guard.reason ?? "GUARD_BLOCKED", guard.message);
  const encKey = encKeyFromEnv(env);
  if (!encKey) return fail(503, "ENC_KEY_MISSING", "서버 암호화 키(TABLEHUB_BILLING_ENC_KEY)가 없어 빌링키를 저장할 수 없습니다.");
  const sub = await ensureSubscription(identity, nowIso);

  if (guard.provider === "portone") {
    if (!guard.canCallProvider) return fail(503, guard.reason ?? "PORTONE_SECRET_MISSING", guard.message);
    const billingKey = (input.billingKey ?? "").trim();
    if (!billingKey) return fail(400, "BAD_REQUEST", "빌링키(billingKey)가 없습니다.");
    const apiSecret = (env.PORTONE_API_SECRET ?? "").trim();
    const look = await getPortoneBillingKey({ apiSecret, billingKey, fetchImpl });
    if (!look.ok) return fail(502, look.code, `빌링키 확인에 실패했습니다: ${look.message}`);
    if (look.data.status !== "ISSUED") return fail(400, "BILLING_KEY_INVALID", "유효하지 않은 빌링키입니다. 카드를 다시 등록해 주세요.");
    if (look.data.customerId && look.data.customerId !== sub.customer_key) return fail(400, "CUSTOMER_KEY_MISMATCH", "구매자 키가 이 계정의 구독과 맞지 않습니다. 처음부터 다시 시도해 주세요.");
    const fp = fingerprintBillingKey(billingKey);
    const enc = encryptBillingKey(billingKey, encKey);
    const next = applyBillingKeyRegistered(sub, { fingerprint: fp, cardCompany: look.data.cardCompany, cardLast4: look.data.cardLast4, cardType: look.data.cardType }, enc, nowIso);
    const saved = await store.saveSubscription(next);
    await store.addPaymentEvent({
      subscription_id: saved.id, org_id: saved.org_id, kind: "billing_key_issued", provider: "portone", event_id: null, order_id: null,
      payment_key: null, amount: 0, status: "issued", message: null, created_at: nowIso,
      payload: { provider: "portone", cardCompany: look.data.cardCompany, cardLast4: look.data.cardLast4, cardType: look.data.cardType, fingerprint: fp },
    });
    return ok({ view: await buildBillingView(identity, nowIso), card: { company: look.data.cardCompany, last4: look.data.cardLast4, type: look.data.cardType } });
  }

  // 토스페이먼츠 직접(테스트 키) 경로
  if (!guard.canCallProvider) return fail(409, guard.reason ?? "GUARD_BLOCKED", guard.message);
  const authKey = (input.authKey ?? "").trim();
  const customerKey = (input.customerKey ?? "").trim();
  if (!authKey || !customerKey) return fail(400, "BAD_REQUEST", "인증 정보(authKey·customerKey)가 없습니다.");
  if (customerKey !== sub.customer_key) return fail(400, "CUSTOMER_KEY_MISMATCH", "구매자 키가 이 계정의 구독과 맞지 않습니다. 처음부터 다시 시도해 주세요.");
  const res = await issueBillingKey({ secretKey: (env.TOSS_SECRET_KEY ?? "").trim(), authKey, customerKey, fetchImpl });
  if (!res.ok) return fail(502, res.code, `빌링키 발급에 실패했습니다: ${res.message}`);
  const parsed = res.data;
  const fp = fingerprintBillingKey(parsed.billingKey);
  const enc = encryptBillingKey(parsed.billingKey, encKey);
  const next = applyBillingKeyRegistered(sub, { fingerprint: fp, cardCompany: parsed.cardCompany, cardLast4: parsed.cardLast4, cardType: parsed.cardType }, enc, nowIso);
  const saved = await store.saveSubscription(next);
  await store.addPaymentEvent({
    subscription_id: saved.id, org_id: saved.org_id, kind: "billing_key_issued", provider: "toss", event_id: null, order_id: null,
    payment_key: null, amount: 0, status: "issued", message: null, created_at: nowIso,
    payload: { provider: "toss", cardCompany: parsed.cardCompany, cardLast4: parsed.cardLast4, cardType: parsed.cardType, issuerCode: parsed.issuerCode, fingerprint: fp },
  });
  return ok({ view: await buildBillingView(identity, nowIso), card: { company: parsed.cardCompany, last4: parsed.cardLast4, type: parsed.cardType } });
}

export interface CancelResult {
  view: BillingView;
  keyDeleted: boolean;
  note: string;
}

/** 구독 해지(원클릭). 다음 결제를 멈추고 이번 주기 끝까지 이용, 위약금 0원. 빌링키도 삭제한다(실패해도 우리 저장은 비운다). */
export async function cancelSubscription(
  identity: BillingIdentity,
  reason: string | null,
  nowIso = new Date().toISOString(),
  fetchImpl: FetchLike = fetch,
): Promise<Res<CancelResult>> {
  if (!identity.canManage) return fail(403, "FORBIDDEN", "구독 해지는 대표 권한 계정에서만 할 수 있습니다.");
  const sub = await ensureSubscription(identity, nowIso);
  if (sub.status === "canceled" && !sub.cancel_at_period_end) {
    return ok({ view: await buildBillingView(identity, nowIso), keyDeleted: false, note: "이미 해지된 구독입니다." });
  }
  const env = billingEnv();
  const guard = evaluateBillingGuard(env);
  const adapter = adapterFor(env, guard, fetchImpl);
  let keyDeleted = false;
  let keyDeleteMessage: string | null = null;
  if (sub.billing_key_enc) {
    const billingKey = decryptBillingKey(sub.billing_key_enc, encKeyFromEnv(env));
    if (adapter && billingKey) {
      const del = await adapter.deleteBillingKey(billingKey);
      keyDeleted = del.ok;
      if (!del.ok) keyDeleteMessage = `${del.code}: ${del.message}`;
    } else {
      keyDeleteMessage = "테스트 모드 가드 또는 암호화 키 문제로 빌링키 삭제를 건너뛰었습니다.";
    }
  }
  const next = clearBillingKey(applyCancel(sub, nowIso, reason), nowIso);
  const saved = await store.saveSubscription(next);
  await store.addPaymentEvent({
    subscription_id: saved.id, org_id: saved.org_id, kind: "canceled", provider: adapter?.provider ?? "system", event_id: null, order_id: null, payment_key: null,
    amount: 0, status: "canceled", message: keyDeleteMessage, payload: { reason: reason ?? null, keyDeleted }, created_at: nowIso,
  });
  if (keyDeleted) {
    await store.addPaymentEvent({
      subscription_id: saved.id, org_id: saved.org_id, kind: "key_deleted", provider: adapter?.provider ?? "system", event_id: null, order_id: null, payment_key: null,
      amount: null, status: "deleted", message: null, payload: {}, created_at: nowIso,
    });
  }
  return ok({
    view: await buildBillingView(identity, nowIso),
    keyDeleted,
    note: keyDeleteMessage ? "구독은 해지되었습니다. 결제수단 쪽 빌링키 정리는 잠시 뒤 다시 시도됩니다." : "구독을 해지했습니다. 다음 결제일부터 결제되지 않으며 위약금은 없습니다.",
  });
}

/** 등록된 카드(빌링키)만 지운다. 이용 중에는 구독 해지를 쓰게 하고, 해지된 상태에서만 허용한다. */
export async function removeBillingKey(identity: BillingIdentity, nowIso = new Date().toISOString(), fetchImpl: FetchLike = fetch): Promise<Res<{ removed: boolean }>> {
  if (!identity.canManage) return fail(403, "FORBIDDEN", "대표 권한 계정에서만 할 수 있습니다.");
  const sub = await store.getSubscriptionByOrg(identity.orgId);
  if (!sub) return ok({ removed: false });
  if (sub.status !== "canceled") return fail(409, "USE_CANCEL", "이용 중에는 카드 삭제 대신 「구독 해지」를 이용해 주세요.");
  let keyDeleted = false;
  const env = billingEnv();
  const guard = evaluateBillingGuard(env);
  const adapter = adapterFor(env, guard, fetchImpl);
  if (sub.billing_key_enc && adapter) {
    const billingKey = decryptBillingKey(sub.billing_key_enc, encKeyFromEnv(env));
    if (billingKey) keyDeleted = (await adapter.deleteBillingKey(billingKey)).ok;
  }
  await store.saveSubscription(clearBillingKey(sub, nowIso));
  await store.addPaymentEvent({
    subscription_id: sub.id, org_id: sub.org_id, kind: "key_deleted", provider: adapter?.provider ?? "system", event_id: null, order_id: null, payment_key: null,
    amount: null, status: keyDeleted ? "deleted" : "cleared", message: null, payload: { remote: keyDeleted }, created_at: nowIso,
  });
  return ok({ removed: true });
}

export interface AccountDeletionResult {
  requestId: string;
  status: string;
  requestedAt: string;
  canceledSubscription: boolean;
  message: string;
}

/**
 * 계정 탈퇴 요청(소프트). 운영 데이터를 즉시 지우지 않고 접수만 남긴다.
 * 살아 있는 구독이 있으면 추가 청구도 멈춘다(해지 예약 + 빌링키 삭제 시도).
 */
export async function requestAccountDeletion(
  identity: BillingIdentity,
  input: { reason?: string | null; confirm?: string | null },
  nowIso = new Date().toISOString(),
  fetchImpl: FetchLike = fetch,
): Promise<Res<AccountDeletionResult>> {
  if ((input.confirm ?? "").trim().toUpperCase() !== "DELETE") return fail(400, "CONFIRM_REQUIRED", "탈퇴 확인 문구가 맞지 않습니다.");
  const reason = (input.reason ?? "").trim().slice(0, 500) || null;
  const deletion = await store.createDeletionRequest({
    user_id: identity.userId, email: identity.email, name: identity.name, member_id: identity.memberId, org_id: identity.orgId,
    reason, status: "requested", mode: "soft",
  });
  let canceledSubscription = false;
  let sub: SubscriptionRow | null = null;
  try {
    sub = await store.getSubscriptionByOrg(identity.orgId);
    if (sub && sub.status !== "canceled") {
      const env = billingEnv();
      const guard = evaluateBillingGuard(env);
      const adapter = adapterFor(env, guard, fetchImpl);
      if (sub.billing_key_enc && adapter) {
        const billingKey = decryptBillingKey(sub.billing_key_enc, encKeyFromEnv(env));
        if (billingKey) await adapter.deleteBillingKey(billingKey).catch(() => null);
      }
      await store.saveSubscription(clearBillingKey(applyCancel(sub, nowIso, "계정 탈퇴 요청"), nowIso));
      canceledSubscription = true;
    }
  } catch (e) {
    if (!(e instanceof BillingDbNotReadyError)) throw e;
  }
  await store.addPaymentEvent({
    subscription_id: sub?.id ?? null, org_id: identity.orgId, kind: "account_delete_requested", provider: "system", event_id: null, order_id: null,
    payment_key: null, amount: null, status: deletion.status, message: reason, payload: { requestId: deletion.id, canceledSubscription }, created_at: nowIso,
  }).catch(() => undefined);
  return ok({
    requestId: deletion.id, status: deletion.status, requestedAt: deletion.requested_at, canceledSubscription,
    message: "탈퇴 요청을 접수했습니다. 담당자 확인 후 처리되며, 처리 전까지 매장 데이터는 그대로 보관됩니다. 구독은 추가 결제되지 않도록 해지되었습니다.",
  });
}

/** 월 정기결제 Cron 실행(Cron 라우트에서 CRON_SECRET 확인 뒤 호출). */
export async function runDueCharges(opts: { dryRun?: boolean; nowIso?: string; fetchImpl?: FetchLike; limit?: number } = {}): Promise<BillingCronSummary> {
  const env = billingEnv();
  const guard = evaluateBillingGuard(env);
  const fetchImpl = opts.fetchImpl ?? fetch;
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const repo: BillingCronRepo = {
    listDue: (now, limit) => store.listDueSubscriptions(now, limit),
    updateSubscription: async (next) => { await store.saveSubscription(next); },
    addEvent: async (e) => { await store.addPaymentEvent(e); },
  };
  return runBillingCron({
    nowIso, guard, adapter: adapterFor(env, guard, fetchImpl), encKey: encKeyFromEnv(env), repo, dryRun: opts.dryRun, limit: opts.limit,
  });
}

export interface WebhookOutcome {
  status: number;
  body: Record<string, unknown>;
}

/**
 * 토스페이먼츠 웹훅 수신(토스 직접 연동 경로). 포트원 V2 웹훅은 후속 작업으로 남긴다.
 * 서명·전송 시각(5분) 검증 → eventId 중복 방지 → 결제 조회 API 로 금액·상태를 교차 확인한 뒤에만 상태를 바꾼다.
 */
export async function handleTossWebhook(
  rawBody: string,
  header: (name: string) => string | null,
  nowMs = Date.now(),
  fetchImpl: FetchLike = fetch,
): Promise<WebhookOutcome> {
  const atIso = new Date(nowMs).toISOString();
  const verified = verifyTossWebhook({
    rawBody, transmissionTime: header(WEBHOOK_TIME_HEADER), signatureHeader: header(WEBHOOK_SIGNATURE_HEADER),
    secret: process.env.TOSS_WEBHOOK_SECRET ?? "", nowMs,
  });
  if (!verified.ok) {
    await store.addPaymentEvent({
      subscription_id: null, org_id: "system", kind: "webhook_rejected", provider: "toss", event_id: null, order_id: null, payment_key: null,
      amount: null, status: "rejected", message: `서명 검증 실패: ${verified.reason}`, payload: {}, created_at: atIso,
    }).catch(() => undefined);
    return { status: 401, body: { ok: false, error: "invalid webhook signature", reason: verified.reason } };
  }
  const parsed = parseTossWebhook(rawBody);
  if (!parsed) return { status: 400, body: { ok: false, error: "invalid json" } };

  let sub: SubscriptionRow | null = null;
  if (parsed.orderId) sub = await store.findSubscriptionByOrderId(parsed.orderId).catch(() => null);
  const stored = await store.addPaymentEvent({
    subscription_id: sub?.id ?? null, org_id: sub?.org_id ?? "system", kind: "webhook", provider: "toss", event_id: parsed.eventId,
    order_id: parsed.orderId, payment_key: parsed.paymentKey, amount: parsed.totalAmount, status: parsed.status, message: parsed.eventType,
    payload: { eventType: parsed.eventType, status: parsed.status, totalAmount: parsed.totalAmount, mId: parsed.mId, orderId: parsed.orderId }, created_at: atIso,
  });
  if (stored === "duplicate") return { status: 200, body: { ok: true, duplicate: true } };

  let reconciled = false;
  if (parsed.orderId && parsed.status === "DONE" && sub && sub.billing_key_enc && !sub.cancel_at_period_end) {
    const already = await store.hasChargeSucceeded(parsed.orderId).catch(() => true);
    const env = billingEnv();
    const guard = evaluateBillingGuard(env);
    const adapter = guard.provider === "toss" ? adapterFor(env, guard, fetchImpl) : null;
    if (!already && adapter) {
      // 웹훅 본문 금액을 그대로 믿지 않고 결제 조회 API 로 주문번호·금액·상태를 다시 확인한다.
      const look = await adapter.lookupPayment(parsed.orderId);
      if (look.ok && look.data.status === "DONE" && look.data.totalAmount === MONTHLY_PRICE_KRW) {
        await store.saveSubscription(applyChargeSuccess(sub, atIso));
        const ins = await store.addPaymentEvent({
          subscription_id: sub.id, org_id: sub.org_id, kind: "charge_succeeded", provider: "toss", event_id: null, order_id: parsed.orderId,
          payment_key: look.data.paymentKey, amount: look.data.totalAmount, status: "DONE", message: "웹훅 → 결제 조회로 교차 확인",
          payload: { reconciledFromWebhook: true }, created_at: atIso,
        });
        reconciled = ins === "inserted";
      }
    }
  }
  return { status: 200, body: { ok: true, duplicate: false, eventType: parsed.eventType, reconciled } };
}

export { BillingDbNotReadyError };
export type { NewPaymentEvent };
