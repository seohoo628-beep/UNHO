// 테이블허브 구독·정기결제(토스페이먼츠 빌링키) 도메인 타입.
// DB 테이블(tablehub_subscriptions · tablehub_payment_events)과 1:1로 맞춘 행 모양이다.

/** 요금제: 가입 직후 30일 무료 체험(trial) → 매장 플랜 월 19,900원(monthly_19900). */
export type PlanId = "trial" | "monthly_19900";

/** 구독 상태: 체험 중 · 이용 중 · 결제 실패(연체) · 해지. */
export type SubscriptionStatus = "trialing" | "active" | "past_due" | "canceled";

/** 화면에 보여 주는 단계(상태 + 날짜로 계산한 파생값). */
export type BillingPhase =
  | "trial" // 무료 체험 중
  | "trial_expired" // 체험 기간이 끝났는데 결제수단이 없음
  | "payment_pending" // 카드 등록 완료, 첫 결제(또는 재결제) 대기
  | "active" // 이용 중(이번 주기 안)
  | "active_due" // 주기는 끝났고 다음 결제가 곧 진행됨
  | "past_due" // 결제 실패, 재시도 예정
  | "canceled_active" // 해지 완료, 이번 주기 끝까지는 이용 가능
  | "canceled"; // 해지 완료(이용 종료)

export interface SubscriptionRow {
  id: string;
  /** 구독 단위 키. 'acct:<플랫폼 계정 id>' 또는 'store:<테이블허브 매장 id>' */
  org_id: string;
  /** 구독을 관리하는 플랫폼 계정(users.id). 테이블허브 가입 계정은 null */
  user_id: string | null;
  /** 매장 단위 구독이면 그 매장 id */
  store_id: string | null;
  plan: PlanId;
  status: SubscriptionStatus;
  trial_started_at: string;
  /** 가입(체험 시작) 후 +30일 */
  trial_ends_at: string;
  current_period_start: string | null;
  /** 이번 결제 주기 종료 = 다음 결제일 */
  current_period_end: string | null;
  /** 다음 정기결제 예정 시각(해지 시 null) */
  next_charge_at: string | null;
  /** 토스 customerKey (무작위 22자 이상, 빌링키와 짝) */
  customer_key: string;
  /** 빌링키 암호문(AES-256-GCM). 서버 환경변수 TABLEHUB_BILLING_ENC_KEY 로만 풀 수 있다. */
  billing_key_enc: string | null;
  /** 빌링키 지문(SHA-256 앞 16자). 원문 없이 같은 키인지만 확인한다. */
  billing_key_fp: string | null;
  card_company: string | null;
  card_last4: string | null;
  card_type: string | null;
  canceled_at: string | null;
  /** 해지했지만 이번 주기 끝까지 이용하는 상태 */
  cancel_at_period_end: boolean;
  cancel_reason: string | null;
  /** 정기결제 실패 누적 횟수(성공하면 0) */
  failed_attempts: number;
  last_payment_at: string | null;
  last_payment_status: "succeeded" | "failed" | null;
  created_at: string;
  updated_at: string;
}

export type PaymentEventKind =
  | "trial_started"
  | "billing_key_issued"
  | "charge_succeeded"
  | "charge_failed"
  | "charge_skipped"
  | "canceled"
  | "key_deleted"
  | "account_delete_requested"
  | "webhook"
  | "webhook_rejected";

export interface PaymentEventRow {
  id: string;
  subscription_id: string | null;
  org_id: string;
  kind: PaymentEventKind;
  provider: string;
  event_id: string | null;
  order_id: string | null;
  payment_key: string | null;
  amount: number | null;
  status: string | null;
  message: string | null;
  payload: Record<string, unknown>;
  created_at: string;
}

export type NewPaymentEvent = Omit<PaymentEventRow, "id" | "created_at"> & { created_at?: string };

export interface AccountDeletionRow {
  id: string;
  user_id: string | null;
  email: string | null;
  name: string | null;
  member_id: string | null;
  org_id: string | null;
  reason: string | null;
  status: "requested" | "processing" | "completed" | "withdrawn";
  mode: "soft";
  requested_at: string;
  processed_at: string | null;
  note: string | null;
}
