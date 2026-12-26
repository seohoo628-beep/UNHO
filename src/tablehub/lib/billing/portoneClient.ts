// 포트원 V2 REST 호출(서버 전용, fetch 주입). Authorization: PortOne <PORTONE_API_SECRET>.
// 문서: https://developers.portone.io/api/rest-v2
//   · 빌링키 결제      POST   /payments/{paymentId}/billing-key
//   · 빌링키 단건 조회 GET    /billing-keys/{billingKey}
//   · 빌링키 삭제      DELETE /billing-keys/{billingKey}
//   · 결제 조회        GET    /payments/{paymentId}
import { parsePortoneBillingKey, parsePortoneError, parsePortonePayment, type ParsedPortoneBillingKey, type ParsedPortonePayment } from "./portone";
import type { FetchLike, TossResult } from "./tossClient";

export const PORTONE_API_BASE = "https://api.portone.io";
const DEFAULT_TIMEOUT_MS = 10000;

async function callPortone<T>(
  fetchImpl: FetchLike,
  path: string,
  init: { method: string; apiSecret: string; body?: unknown; idempotencyKey?: string; timeoutMs?: number },
  parse: (json: unknown) => T | null,
): Promise<TossResult<T>> {
  const headers: Record<string, string> = { Authorization: `PortOne ${init.apiSecret}`, Accept: "application/json" };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;
  let res: Response;
  try {
    res = await fetchImpl(`${PORTONE_API_BASE}${path}`, {
      method: init.method,
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(init.timeoutMs ?? DEFAULT_TIMEOUT_MS) : undefined,
    });
  } catch (e) {
    return { ok: false, code: "NETWORK_ERROR", message: (e as Error)?.message ?? "포트원에 연결하지 못했습니다.", httpStatus: 0 };
  }
  let json: unknown = null;
  try {
    const text = await res.text();
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (res.ok) {
    const parsed = parse(json);
    if (parsed == null) return { ok: false, code: "BAD_RESPONSE", message: "포트원 응답을 해석하지 못했습니다.", httpStatus: res.status };
    return { ok: true, data: parsed, httpStatus: res.status };
  }
  const err = parsePortoneError(json, `포트원 요청이 실패했습니다(HTTP ${res.status}).`);
  return { ok: false, code: err.code, message: err.message, httpStatus: res.status };
}

/** 빌링키로 결제(첫 회차·매월 정기결제 공용). paymentId = 우리 orderId(주기·시도마다 고정). */
export function chargePortoneBillingKey(args: {
  apiSecret: string; storeId: string; channelKey: string; billingKey: string; paymentId: string;
  orderName: string; amount: number; customerId: string; customerEmail?: string | null; customerName?: string | null;
  fetchImpl: FetchLike; timeoutMs?: number;
}): Promise<TossResult<ParsedPortonePayment>> {
  const customer: Record<string, unknown> = { id: args.customerId };
  if (args.customerEmail && args.customerEmail.includes("@")) customer.email = args.customerEmail;
  if (args.customerName) customer.name = { full: args.customerName };
  return callPortone(args.fetchImpl, `/payments/${encodeURIComponent(args.paymentId)}/billing-key`, {
    method: "POST", apiSecret: args.apiSecret, idempotencyKey: args.paymentId, timeoutMs: args.timeoutMs ?? 10000,
    body: {
      storeId: args.storeId, channelKey: args.channelKey, billingKey: args.billingKey, orderName: args.orderName,
      currency: "KRW", amount: { total: args.amount }, customer,
    },
  }, parsePortonePayment);
}

/** 빌링키 단건 조회 — 카드 등록 직후 상태(ISSUED)·카드 정보 확인. */
export function getPortoneBillingKey(args: { apiSecret: string; billingKey: string; fetchImpl: FetchLike }): Promise<TossResult<ParsedPortoneBillingKey>> {
  return callPortone(args.fetchImpl, `/billing-keys/${encodeURIComponent(args.billingKey)}`, { method: "GET", apiSecret: args.apiSecret }, parsePortoneBillingKey);
}

/** 빌링키 삭제(해지·카드 교체). */
export function deletePortoneBillingKey(args: { apiSecret: string; billingKey: string; fetchImpl: FetchLike }): Promise<TossResult<{ deleted: true }>> {
  return callPortone<{ deleted: true }>(args.fetchImpl, `/billing-keys/${encodeURIComponent(args.billingKey)}`, { method: "DELETE", apiSecret: args.apiSecret }, () => ({ deleted: true }));
}

/** 결제 단건 조회(웹훅 교차 확인). */
export function getPortonePayment(args: { apiSecret: string; paymentId: string; fetchImpl: FetchLike }): Promise<TossResult<ParsedPortonePayment>> {
  return callPortone(args.fetchImpl, `/payments/${encodeURIComponent(args.paymentId)}`, { method: "GET", apiSecret: args.apiSecret }, parsePortonePayment);
}
