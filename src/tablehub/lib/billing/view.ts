// 구독 화면(/tablehub/billing)에 내려 줄 뷰 모델(순수 함수).
// 서버 비밀값(빌링키 암호문·API Secret·customerKey 외 내부값)은 넣지 않는다.
import type { PublicBillingConfig } from "./guard";
import { remainingDays } from "./plans";
import { accessUntil, phaseOf } from "./status";
import type { AccountDeletionRow, BillingPhase, PaymentEventRow, PlanId, SubscriptionRow, SubscriptionStatus } from "./types";

export interface BillingPaymentItem {
  at: string;
  kind: "charge_succeeded" | "charge_failed";
  amount: number | null;
  status: string | null;
  message: string | null;
  orderId: string | null;
}

export interface BillingView {
  orgId: string;
  plan: PlanId;
  status: SubscriptionStatus;
  phase: BillingPhase;
  trialStartedAt: string;
  trialEndsAt: string;
  trialDaysLeft: number;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  nextChargeAt: string | null;
  canceledAt: string | null;
  cancelAtPeriodEnd: boolean;
  accessUntil: string | null;
  failedAttempts: number;
  lastPaymentAt: string | null;
  lastPaymentStatus: "succeeded" | "failed" | null;
  hasBillingKey: boolean;
  card: { company: string | null; last4: string | null; type: string | null } | null;
  payments: BillingPaymentItem[];
  canManage: boolean;
  checkout: {
    /** 지금 카드 등록창을 열 수 있는가(테스트 + 암호화 키 + 서버 호출 가능) */
    available: boolean;
    mode: PublicBillingConfig["mode"];
    provider: "portone" | "toss" | null;
    testMode: boolean;
    clientKey: string | null;
    portone: { storeId: string; channelKey: string } | null;
    customerKey: string | null;
    notice: string;
  };
  deletionRequest: { id: string; status: AccountDeletionRow["status"]; requestedAt: string } | null;
}

export function toBillingView(args: {
  sub: SubscriptionRow;
  events: PaymentEventRow[];
  nowIso: string;
  config: PublicBillingConfig;
  canManage: boolean;
  deletion: AccountDeletionRow | null;
}): BillingView {
  const { sub, events, nowIso, config, canManage, deletion } = args;
  const available = config.testMode && config.canCallServer && config.encKeyConfigured
    && (config.provider === "portone" ? !!config.portone : config.provider === "toss" ? !!config.clientKey : false);
  const payments: BillingPaymentItem[] = events
    .filter((e): e is PaymentEventRow & { kind: "charge_succeeded" | "charge_failed" } => e.kind === "charge_succeeded" || e.kind === "charge_failed")
    .slice()
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, 10)
    .map((e) => ({ at: e.created_at, kind: e.kind, amount: e.amount, status: e.status, message: e.message, orderId: e.order_id }));
  return {
    orgId: sub.org_id,
    plan: sub.plan,
    status: sub.status,
    phase: phaseOf(sub, nowIso),
    trialStartedAt: sub.trial_started_at,
    trialEndsAt: sub.trial_ends_at,
    trialDaysLeft: remainingDays(sub.status === "trialing" ? sub.trial_ends_at : sub.current_period_end, nowIso),
    currentPeriodStart: sub.current_period_start,
    currentPeriodEnd: sub.current_period_end,
    nextChargeAt: sub.next_charge_at,
    canceledAt: sub.canceled_at,
    cancelAtPeriodEnd: sub.cancel_at_period_end,
    accessUntil: accessUntil(sub),
    failedAttempts: sub.failed_attempts ?? 0,
    lastPaymentAt: sub.last_payment_at,
    lastPaymentStatus: sub.last_payment_status ?? null,
    hasBillingKey: !!sub.billing_key_enc,
    card: sub.card_last4 || sub.card_company ? { company: sub.card_company, last4: sub.card_last4, type: sub.card_type } : null,
    payments,
    canManage,
    checkout: {
      available,
      mode: config.mode,
      provider: config.provider,
      testMode: config.testMode,
      clientKey: available && config.provider === "toss" ? config.clientKey : null,
      portone: available && config.provider === "portone" ? config.portone : null,
      customerKey: available ? sub.customer_key : null,
      notice: config.notice,
    },
    deletionRequest: deletion ? { id: deletion.id, status: deletion.status, requestedAt: deletion.requested_at } : null,
  };
}
