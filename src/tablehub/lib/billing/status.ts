// 구독 상태 파생값과 화면 문구(순수 함수). 날짜와 상태만 보고 계산한다.
import { formatKstDate, formatKstDateLong, formatKrw, MONTHLY_PRICE_KRW, remainingDays } from "./plans";
import type { BillingPhase, SubscriptionRow } from "./types";

type PhaseInput = Pick<SubscriptionRow, "status" | "trial_ends_at" | "current_period_end" | "cancel_at_period_end" | "failed_attempts">;

export function phaseOf(sub: PhaseInput, nowIso: string): BillingPhase {
  const now = Date.parse(nowIso);
  const trialEnd = Date.parse(sub.trial_ends_at);
  const periodEnd = sub.current_period_end ? Date.parse(sub.current_period_end) : NaN;
  switch (sub.status) {
    case "trialing":
      return now < trialEnd ? "trial" : "trial_expired";
    case "active":
      return Number.isFinite(periodEnd) && now < periodEnd ? "active" : "active_due";
    case "past_due":
      return (sub.failed_attempts ?? 0) === 0 ? "payment_pending" : "past_due";
    case "canceled":
      return sub.cancel_at_period_end && Number.isFinite(periodEnd) && now < periodEnd ? "canceled_active" : "canceled";
    default:
      return "canceled";
  }
}

/** 지금 누릴 수 있는 이용 만료 시각. 해지하면 이번 주기 끝(체험이면 체험 끝)까지. */
export function accessUntil(sub: PhaseInput & Pick<SubscriptionRow, "canceled_at">): string | null {
  if (sub.status === "canceled") return sub.cancel_at_period_end ? sub.current_period_end : sub.canceled_at ?? sub.current_period_end;
  if (sub.status === "trialing") return sub.trial_ends_at;
  return sub.current_period_end;
}

/** 지금 서비스를 쓸 수 있는가. 결제 실패(past_due) 중에도 재시도 기간 동안은 유지한다(3회 실패 시 canceled 로 바뀐다). */
export function hasAccess(sub: PhaseInput & Pick<SubscriptionRow, "canceled_at">, nowIso: string): boolean {
  if (sub.status === "active" || sub.status === "past_due") return true;
  const now = Date.parse(nowIso);
  if (sub.status === "trialing") return now < Date.parse(sub.trial_ends_at);
  if (sub.status === "canceled") {
    if (!sub.cancel_at_period_end) return false;
    const until = sub.current_period_end ? Date.parse(sub.current_period_end) : NaN;
    return Number.isFinite(until) && now < until;
  }
  return false;
}

/** 정기결제 Cron 이 지금 결제해야 하는 구독인가. */
export function dueForCharge(
  sub: Pick<SubscriptionRow, "status" | "billing_key_enc" | "cancel_at_period_end" | "next_charge_at">,
  nowIso: string,
): boolean {
  if (sub.status !== "trialing" && sub.status !== "active" && sub.status !== "past_due") return false;
  if (!sub.billing_key_enc || sub.cancel_at_period_end) return false;
  if (!sub.next_charge_at) return false;
  return Date.parse(sub.next_charge_at) <= Date.parse(nowIso);
}

export interface StatusCopy {
  phase: BillingPhase;
  badge: string;
  title: string;
  detail: string;
  tone: "good" | "warn" | "bad" | "neutral";
}

export const NATIVE_MANAGE_NOTICE = "구독 상태는 웹 계정에서 관리됩니다.";

function cardLabel(sub: Pick<SubscriptionRow, "card_company" | "card_last4">): string {
  const parts = [sub.card_company, sub.card_last4 ? `끝자리 ${sub.card_last4}` : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : "등록한 카드";
}

/**
 * 상태 카드에 쓸 문구. native=true(앱 안)이면 요금·결제 유도 문구를 넣지 않는다.
 * (Apple/Google 심사: 앱 안에서 외부 결제·가격을 안내하지 않는다.)
 */
export function statusCopy(sub: SubscriptionRow, nowIso: string, opts: { native?: boolean } = {}): StatusCopy {
  const native = !!opts.native;
  const phase = phaseOf(sub, nowIso);
  const daysLeft = remainingDays(sub.status === "trialing" ? sub.trial_ends_at : sub.current_period_end, nowIso);
  switch (phase) {
    case "trial":
      return {
        phase, tone: "good", badge: "무료 체험",
        title: `무료 체험 D-${daysLeft}`,
        detail: `${formatKstDateLong(sub.trial_ends_at)}까지 무료로 이용합니다.${native ? "" : " 체험 기간이 끝나기 전에 카드를 등록하면 끊김 없이 이어서 쓸 수 있습니다."}`,
      };
    case "trial_expired":
      return {
        phase, tone: "warn", badge: "체험 종료",
        title: "무료 체험이 끝났습니다",
        detail: native ? NATIVE_MANAGE_NOTICE : `카드를 등록하면 월 ${formatKrw(MONTHLY_PRICE_KRW)}으로 계속 이용할 수 있습니다.`,
      };
    case "payment_pending":
      return {
        phase, tone: "warn", badge: "결제 대기",
        title: "카드 등록 완료 · 첫 결제를 준비하고 있습니다",
        detail: "정기결제가 확인되면 이용 중으로 바뀝니다.",
      };
    case "active":
      return {
        phase, tone: "good", badge: "이용 중",
        title: sub.plan === "monthly_19900" ? "매장 플랜 이용 중" : "이용 중",
        detail: native
          ? `다음 결제일은 ${formatKstDate(sub.current_period_end)}입니다.`
          : `다음 결제일은 ${formatKstDate(sub.current_period_end)}이며, 월 ${formatKrw(MONTHLY_PRICE_KRW)}이 ${cardLabel(sub)}로 결제됩니다.`,
      };
    case "active_due":
      return {
        phase, tone: "warn", badge: "결제 예정",
        title: "다음 결제를 진행하고 있습니다",
        detail: native
          ? `결제 예정일은 ${formatKstDate(sub.next_charge_at ?? sub.current_period_end)}입니다.`
          : `${formatKstDate(sub.next_charge_at ?? sub.current_period_end)}에 월 ${formatKrw(MONTHLY_PRICE_KRW)}을 결제합니다.`,
      };
    case "past_due":
      return {
        phase, tone: "bad", badge: "결제 실패",
        title: `결제가 ${sub.failed_attempts}번 실패했습니다`,
        detail: `${cardLabel(sub)}를 확인해 주세요. ${sub.next_charge_at ? `${formatKstDate(sub.next_charge_at)}에 다시 결제를 시도합니다.` : "다음 시도가 없으면 구독이 해지됩니다."}`,
      };
    case "canceled_active":
      return {
        phase, tone: "neutral", badge: "해지 완료",
        title: `${formatKstDateLong(sub.current_period_end)}까지 이용 가능`,
        detail: "이용 기간이 끝나면 자동으로 결제가 중단되고 더 이상 청구되지 않습니다.",
      };
    case "canceled":
    default:
      return {
        phase, tone: "neutral", badge: "해지됨",
        title: "구독이 해지되었습니다",
        detail: native ? NATIVE_MANAGE_NOTICE : "다시 시작하려면 카드를 등록하고 구독을 시작하면 됩니다.",
      };
  }
}
