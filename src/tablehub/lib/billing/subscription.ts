// 구독 상태 전이(순수 함수). DB·네트워크 없이 입력과 시각만으로 다음 행을 만든다.
import { createHash, randomBytes } from "crypto";
import { addDaysIso, addMonthsIso, MONTHLY_PRICE_KRW, trialEndsAt } from "./plans";
import { phaseOf } from "./status";
import type { SubscriptionRow } from "./types";

/** 결제 실패 시 재시도 간격(일). 3번째 실패부터는 해지된다. */
export const RETRY_DELAY_DAYS = [1, 3] as const;
export const MAX_CHARGE_ATTEMPTS = 3;

export interface CardMeta {
  /** 빌링키 지문(원문 아님) */
  fingerprint: string;
  cardCompany: string | null;
  cardLast4: string | null;
  cardType: string | null;
}

/** 토스 customerKey: 무작위 22~255자([A-Za-z0-9-_=.@]). 추측할 수 없는 값이어야 한다. */
export function newCustomerKey(): string {
  return `thc_${randomBytes(20).toString("hex")}`; // 44자
}

export function newTrialRow(args: { id: string; orgId: string; userId: string | null; storeId: string | null; customerKey: string; nowIso: string }): SubscriptionRow {
  const trialEnds = trialEndsAt(args.nowIso);
  return {
    id: args.id,
    org_id: args.orgId,
    user_id: args.userId,
    store_id: args.storeId,
    plan: "trial",
    status: "trialing",
    trial_started_at: args.nowIso,
    trial_ends_at: trialEnds,
    current_period_start: null,
    current_period_end: trialEnds,
    next_charge_at: null,
    customer_key: args.customerKey,
    billing_key_enc: null,
    billing_key_fp: null,
    card_company: null,
    card_last4: null,
    card_type: null,
    canceled_at: null,
    cancel_at_period_end: false,
    cancel_reason: null,
    failed_attempts: 0,
    last_payment_at: null,
    last_payment_status: null,
    created_at: args.nowIso,
    updated_at: args.nowIso,
  };
}

/**
 * 빌링키 등록 콜백이 끝났을 때: 카드·빌링키 메타를 붙이고 플랜을 매장 플랜으로 바꾼다.
 * - 체험 중이면 체험이 끝나는 날(next_charge_at = trial_ends_at)에 첫 결제가 나가게 한다.
 * - 체험이 이미 끝났거나 연체·해지 상태였으면 바로 결제가 나가게 next_charge_at = now.
 */
export function applyBillingKeyRegistered(sub: SubscriptionRow, card: CardMeta, billingKeyEnc: string, nowIso: string): SubscriptionRow {
  const now = Date.parse(nowIso);
  const trialEnd = Date.parse(sub.trial_ends_at);
  const trialActive = sub.status === "trialing" && now < trialEnd;
  const status = trialActive ? "trialing" : sub.status === "active" || sub.status === "canceled" ? "active" : "past_due";
  const periodEnd = sub.current_period_end ?? sub.trial_ends_at;
  return {
    ...sub,
    plan: "monthly_19900",
    status,
    current_period_start: sub.current_period_start ?? sub.trial_started_at,
    current_period_end: periodEnd,
    next_charge_at: trialActive ? sub.trial_ends_at : nowIso,
    billing_key_enc: billingKeyEnc,
    billing_key_fp: card.fingerprint,
    card_company: card.cardCompany,
    card_last4: card.cardLast4,
    card_type: card.cardType,
    canceled_at: null,
    cancel_at_period_end: false,
    cancel_reason: null,
    // 새 카드로 다시 시도하는 것이므로 실패 횟수를 초기화한다.
    failed_attempts: 0,
    updated_at: nowIso,
  };
}

/** 정기결제 성공: 오늘부터 한 달 뒤가 다음 결제일. */
export function applyChargeSuccess(sub: SubscriptionRow, paidAtIso: string): SubscriptionRow {
  const periodEnd = addMonthsIso(paidAtIso, 1);
  return {
    ...sub,
    plan: "monthly_19900",
    status: "active",
    current_period_start: paidAtIso,
    current_period_end: periodEnd,
    next_charge_at: periodEnd,
    failed_attempts: 0,
    last_payment_at: paidAtIso,
    last_payment_status: "succeeded",
    canceled_at: null,
    cancel_at_period_end: false,
    cancel_reason: null,
    updated_at: paidAtIso,
  };
}

/** 정기결제 실패: 재시도 간격(1일 → 3일)을 두고 past_due, 3번째 실패면 해지. */
export function applyChargeFailure(sub: SubscriptionRow, failedAtIso: string): SubscriptionRow {
  const attempts = (sub.failed_attempts ?? 0) + 1;
  if (attempts >= MAX_CHARGE_ATTEMPTS) {
    return {
      ...sub,
      status: "canceled",
      failed_attempts: attempts,
      last_payment_status: "failed",
      next_charge_at: null,
      canceled_at: failedAtIso,
      cancel_at_period_end: false,
      cancel_reason: "결제 실패 누적",
      updated_at: failedAtIso,
    };
  }
  return {
    ...sub,
    status: "past_due",
    failed_attempts: attempts,
    last_payment_status: "failed",
    next_charge_at: addDaysIso(failedAtIso, RETRY_DELAY_DAYS[Math.min(attempts - 1, RETRY_DELAY_DAYS.length - 1)]),
    updated_at: failedAtIso,
  };
}

/**
 * 구독 해지: 다음 결제를 멈추고(next_charge_at = null), 이번 주기 끝까지는 이용하게 둔다.
 * 위약금·해지 수수료는 없다(0원). 이용 기간이 이미 지났으면 바로 종료.
 */
export function applyCancel(sub: SubscriptionRow, canceledAtIso: string, reason?: string | null): SubscriptionRow {
  const now = Date.parse(canceledAtIso);
  const until = sub.status === "trialing" ? sub.trial_ends_at : sub.current_period_end ?? sub.trial_ends_at;
  const stillActive = Date.parse(until) > now;
  return {
    ...sub,
    status: "canceled",
    canceled_at: canceledAtIso,
    cancel_at_period_end: stillActive,
    cancel_reason: reason?.trim() || null,
    current_period_end: until,
    next_charge_at: null,
    updated_at: canceledAtIso,
  };
}

/** 빌링키를 지운 뒤(토스 삭제 성공·또는 해지) 저장된 암호문·지문을 비운다. 카드 표시 메타는 남긴다. */
export function clearBillingKey(sub: SubscriptionRow, atIso: string): SubscriptionRow {
  return { ...sub, billing_key_enc: null, billing_key_fp: null, updated_at: atIso };
}

/**
 * 정기결제 orderId. 같은 구독·같은 주기·같은 시도면 항상 같은 값이 나와
 * Cron 이 두 번 돌아도 두 번 결제되지 않게 한다(토스가 중복 orderId 를 거절 → 조회로 확인).
 * 길이 6~64, [A-Za-z0-9-_=] 만 쓴다.
 */
export function orderIdForCharge(orgId: string, periodEndIso: string, attempt: number): string {
  const hash = createHash("sha256").update(`org:${orgId}`).digest("hex").slice(0, 10);
  const day = (periodEndIso || "").slice(0, 10).replace(/-/g, "") || "00000000";
  const r = Math.max(0, Math.floor(attempt || 0));
  return `thb-${hash}-${day}-a${r}`;
}

export const CHARGE_ORDER_NAME = "테이블허브 매장 플랜 월 이용료";
export const CHARGE_AMOUNT = MONTHLY_PRICE_KRW;

/** Cron 이 이 구독을 결제할 때 쓸 orderId(기간 끝·실패 횟수 기준). */
export function orderIdForSubscription(sub: SubscriptionRow, nowIso: string): string {
  const phase = phaseOf(sub, nowIso);
  const periodEnd = sub.current_period_end ?? nowIso;
  // 체험 중에 등록한 카드의 첫 결제는 체험 종료일을 주기 기준으로 쓴다.
  if (phase === "trial") return orderIdForCharge(sub.org_id, sub.trial_ends_at, 0);
  return orderIdForCharge(sub.org_id, periodEnd, sub.failed_attempts);
}
