// 월 정기결제 Cron 핵심 로직(순수 오케스트레이션). 저장소·결제 어댑터를 주입받아 단위 테스트로 검증한다.
// 어댑터는 포트원 V2(토스페이먼츠 신모듈 채널) 또는 토스페이먼츠 직접(테스트) 중 가드가 고른 하나.
import { decryptBillingKey } from "./crypto";
import type { BillingAdapter } from "./adapter";
import type { BillingGuardResult } from "./guard";
import { MONTHLY_PRICE_KRW } from "./plans";
import { applyChargeFailure, applyChargeSuccess, CHARGE_ORDER_NAME, orderIdForSubscription } from "./subscription";
import type { NewPaymentEvent, SubscriptionRow } from "./types";

export interface BillingCronRepo {
  /** status in (trialing, active, past_due) · next_charge_at <= now · billing_key_enc 있음 · cancel_at_period_end=false */
  listDue(nowIso: string, limit: number): Promise<SubscriptionRow[]>;
  updateSubscription(next: SubscriptionRow): Promise<void>;
  addEvent(e: NewPaymentEvent): Promise<void>;
}

export interface BillingCronOptions {
  nowIso: string;
  guard: BillingGuardResult;
  /** buildBillingAdapter 결과. 서버 호출이 불가능한 상태면 null */
  adapter: BillingAdapter | null;
  encKey: Buffer | null;
  repo: BillingCronRepo;
  dryRun?: boolean;
  limit?: number;
  concurrency?: number;
}

export interface BillingCronItemResult {
  orgId: string;
  orderId: string | null;
  outcome: "charged" | "failed" | "canceled" | "skipped" | "dry";
  code: string | null;
}

export interface BillingCronSummary {
  ok: boolean;
  mode: BillingGuardResult["mode"];
  provider: string | null;
  testMode: boolean;
  dryRun: boolean;
  due: number;
  charged: number;
  failed: number;
  canceled: number;
  skipped: number;
  reason: string | null;
  results: BillingCronItemResult[];
}

const DEFAULT_LIMIT = 20;
/** 이미 처리된 주문(재전송·이전 실행)을 뜻하는 오류 코드(토스·포트원). */
const ALREADY_CODES = new Set(["ALREADY_PROCESSED_PAYMENT", "ALREADY_PAID", "PaymentAlreadyPaidError"]);

async function chargeOne(o: BillingCronOptions, sub: SubscriptionRow): Promise<BillingCronItemResult> {
  const { nowIso, repo, adapter } = o;
  const orderId = orderIdForSubscription(sub, nowIso);
  const billingKey = decryptBillingKey(sub.billing_key_enc, o.encKey);
  const baseEvent = { subscription_id: sub.id, org_id: sub.org_id, provider: adapter?.provider ?? "none", event_id: null, order_id: orderId, created_at: nowIso };
  if (!billingKey || !adapter) {
    await repo.addEvent({ ...baseEvent, kind: "charge_skipped", payment_key: null, amount: MONTHLY_PRICE_KRW, status: "skipped", message: "빌링키를 복호화하지 못했습니다(암호화 키 불일치 또는 미설정).", payload: {} });
    return { orgId: sub.org_id, orderId, outcome: "skipped", code: "BILLING_KEY_UNREADABLE" };
  }
  try {
    const res = await adapter.charge({
      billingKey, customerKey: sub.customer_key, orderId, orderName: CHARGE_ORDER_NAME, amount: MONTHLY_PRICE_KRW,
      customerEmail: null, customerName: null,
    });
    if (res.ok && res.data.status === "DONE") {
      const next = applyChargeSuccess(sub, nowIso);
      await repo.updateSubscription(next);
      await repo.addEvent({ ...baseEvent, kind: "charge_succeeded", payment_key: res.data.paymentKey, amount: res.data.totalAmount ?? MONTHLY_PRICE_KRW, status: "DONE", message: null, payload: { httpStatus: res.httpStatus } });
      return { orgId: sub.org_id, orderId, outcome: "charged", code: null };
    }
    let code = res.ok ? `STATUS_${res.data.status ?? "UNKNOWN"}` : res.code;
    let message = res.ok ? `결제 상태가 완료(DONE)가 아닙니다: ${res.data.status ?? "?"}` : res.message;

    // 같은 orderId 로 이미 처리된 결제(재전송·이전 실행)라면 결제 조회로 확인한다(이중 결제 없음).
    if (!res.ok && ALREADY_CODES.has(res.code)) {
      const look = await adapter.lookupPayment(orderId);
      if (look.ok && look.data.status === "DONE") {
        const next = applyChargeSuccess(sub, nowIso);
        await repo.updateSubscription(next);
        await repo.addEvent({ ...baseEvent, kind: "charge_succeeded", payment_key: look.data.paymentKey, amount: look.data.totalAmount ?? MONTHLY_PRICE_KRW, status: "DONE", message: `${res.code} → 결제 조회로 확인`, payload: { reconciled: true } });
        return { orgId: sub.org_id, orderId, outcome: "charged", code: null };
      }
      code = look.ok ? `STATUS_${look.data.status ?? "UNKNOWN"}` : look.code;
      message = `이미 처리된 주문이지만 완료 결제를 확인하지 못했습니다: ${look.ok ? look.data.status : look.message}`;
    }

    const next = applyChargeFailure(sub, nowIso);
    await repo.updateSubscription(next);
    await repo.addEvent({ ...baseEvent, kind: "charge_failed", payment_key: null, amount: MONTHLY_PRICE_KRW, status: "failed", message: `${code}: ${message}`, payload: { code, httpStatus: res.httpStatus } });
    return { orgId: sub.org_id, orderId, outcome: next.status === "canceled" ? "canceled" : "failed", code };
  } catch (e) {
    const code = "EXCEPTION";
    await repo.addEvent({ ...baseEvent, kind: "charge_failed", payment_key: null, amount: MONTHLY_PRICE_KRW, status: "failed", message: `${code}: ${(e as Error)?.message ?? String(e)}`, payload: { code } }).catch(() => undefined);
    return { orgId: sub.org_id, orderId, outcome: "failed", code };
  }
}

/**
 * 정기결제 실행. 테스트 모드 가드가 아니면 결제 API 를 한 번도 부르지 않고 건너뛴다.
 */
export async function runBillingCron(o: BillingCronOptions): Promise<BillingCronSummary> {
  const summary: BillingCronSummary = {
    ok: true, mode: o.guard.mode, provider: o.guard.provider, testMode: o.guard.testMode, dryRun: !!o.dryRun,
    due: 0, charged: 0, failed: 0, canceled: 0, skipped: 0, reason: null, results: [],
  };
  if (!o.guard.canCallProvider || !o.guard.testMode || !o.adapter) {
    summary.reason = o.guard.canCallProvider ? "adapter_unavailable" : o.guard.reason ?? o.guard.mode;
    return summary;
  }
  const limit = Math.max(1, Math.min(100, o.limit ?? DEFAULT_LIMIT));
  const due = await o.repo.listDue(o.nowIso, limit);
  summary.due = due.length;
  if (o.dryRun) {
    summary.results = due.map((s) => ({ orgId: s.org_id, orderId: orderIdForSubscription(s, o.nowIso), outcome: "dry" as const, code: null }));
    return summary;
  }
  const concurrency = Math.max(1, Math.min(8, o.concurrency ?? 4));
  for (let i = 0; i < due.length; i += concurrency) {
    const chunk = due.slice(i, i + concurrency);
    const settled = await Promise.all(chunk.map((s) => chargeOne(o, s)));
    for (const r of settled) {
      summary.results.push(r);
      if (r.outcome === "charged") summary.charged++;
      else if (r.outcome === "canceled") summary.canceled++;
      else if (r.outcome === "failed") summary.failed++;
      else summary.skipped++;
    }
  }
  return summary;
}
