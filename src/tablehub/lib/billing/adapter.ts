// 결제 어댑터 — 2026-12-26 대표님 확정: 포트원 V2 + 토스페이먼츠(신모듈) 채널이 기본.
// 토스페이먼츠 빌링키 직접 연동은 테스트 연동 대체 경로로 함께 둔다(같은 인터페이스).
import type { BillingEnv, BillingGuardResult } from "./guard";
import { chargePortoneBillingKey, deletePortoneBillingKey, getPortonePayment } from "./portoneClient";
import { chargeBillingKey, deleteBillingKey, getPaymentByOrderId, type FetchLike, type TossResult } from "./tossClient";

export interface ChargedPayment {
  paymentKey: string | null;
  orderId?: string | null;
  status: string | null;
  totalAmount: number | null;
}

export type AdapterResult<T> = TossResult<T>;

export interface BillingAdapter {
  provider: "toss" | "portone";
  /** 빌링키로 결제(첫 회차·매월 정기결제 공용). orderId 는 주기·시도마다 고정이라 같은 주문은 한 번만 결제된다. */
  charge(args: { billingKey: string; customerKey: string; orderId: string; orderName: string; amount: number; customerEmail?: string | null; customerName?: string | null }): Promise<AdapterResult<ChargedPayment>>;
  lookupPayment(orderId: string): Promise<AdapterResult<ChargedPayment>>;
  deleteBillingKey(billingKey: string): Promise<AdapterResult<{ deleted: true }>>;
}

/** 토스페이먼츠 직접(빌링키) — 테스트 키 테스트 연동 경로. */
export function tossAdapter(args: { secretKey: string; fetchImpl: FetchLike }): BillingAdapter {
  return {
    provider: "toss",
    charge: (a) => chargeBillingKey({
      secretKey: args.secretKey, billingKey: a.billingKey, customerKey: a.customerKey, orderId: a.orderId, orderName: a.orderName,
      amount: a.amount, customerEmail: a.customerEmail, customerName: a.customerName, fetchImpl: args.fetchImpl,
    }),
    lookupPayment: (orderId) => getPaymentByOrderId({ secretKey: args.secretKey, orderId, fetchImpl: args.fetchImpl }),
    deleteBillingKey: (billingKey) => deleteBillingKey({ secretKey: args.secretKey, billingKey, fetchImpl: args.fetchImpl }),
  };
}

/** 포트원 V2 + 토스페이먼츠(신모듈) 채널. */
export function portoneAdapter(args: { apiSecret: string; storeId: string; channelKey: string; fetchImpl: FetchLike }): BillingAdapter {
  return {
    provider: "portone",
    charge: (a) => chargePortoneBillingKey({
      apiSecret: args.apiSecret, storeId: args.storeId, channelKey: args.channelKey, billingKey: a.billingKey, paymentId: a.orderId,
      orderName: a.orderName, amount: a.amount, customerId: a.customerKey, customerEmail: a.customerEmail, customerName: a.customerName, fetchImpl: args.fetchImpl,
    }),
    lookupPayment: (paymentId) => getPortonePayment({ apiSecret: args.apiSecret, paymentId, fetchImpl: args.fetchImpl }),
    deleteBillingKey: (billingKey) => deletePortoneBillingKey({ apiSecret: args.apiSecret, billingKey, fetchImpl: args.fetchImpl }),
  };
}

/** 가드 결과에 맞는 어댑터를 만든다. 서버 호출이 불가능한 상태면 null. */
export function buildBillingAdapter(env: BillingEnv, guard: BillingGuardResult, fetchImpl: FetchLike): BillingAdapter | null {
  if (!guard.canCallProvider || !guard.testMode) return null;
  if (guard.provider === "portone") {
    const storeId = (env.PORTONE_STORE_ID ?? "").trim();
    const channelKey = (env.PORTONE_CHANNEL_KEY ?? "").trim();
    const apiSecret = (env.PORTONE_API_SECRET ?? "").trim();
    if (!storeId || !channelKey || !apiSecret) return null;
    return portoneAdapter({ apiSecret, storeId, channelKey, fetchImpl });
  }
  if (guard.provider === "toss") {
    const secretKey = (env.TOSS_SECRET_KEY ?? "").trim();
    if (!secretKey) return null;
    return tossAdapter({ secretKey, fetchImpl });
  }
  return null;
}
