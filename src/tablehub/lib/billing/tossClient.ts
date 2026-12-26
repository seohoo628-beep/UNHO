// 토스페이먼츠 코어 API 호출(서버 전용). fetch 를 주입받아 단위 테스트에서 모킹한다.
// 호출 전에 guard.evaluateBillingGuard 로 테스트 모드인지 반드시 확인한다(호출부 책임).
// 문서: 자동결제 빌링키 발급 POST /v1/billing/authorizations/issue · 자동결제 승인 POST /v1/billing/{billingKey}
//       빌링키 삭제 DELETE /v1/billing/{billingKey} · 주문번호로 결제 조회 GET /v1/payments/orders/{orderId}
import { basicAuthHeader, parseBillingIssue, parsePayment, parseTossError, type ParsedBillingIssue, type ParsedPayment } from "./toss";

export const TOSS_API_BASE = "https://api.tosspayments.com";
const DEFAULT_TIMEOUT_MS = 10000;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type TossResult<T> = { ok: true; data: T; httpStatus: number } | { ok: false; code: string; message: string; httpStatus: number };

async function callToss<T>(
  fetchImpl: FetchLike,
  path: string,
  init: { method: string; secretKey: string; body?: unknown; idempotencyKey?: string; timeoutMs?: number },
  parse: (json: unknown) => T | null,
): Promise<TossResult<T>> {
  const headers: Record<string, string> = { Authorization: basicAuthHeader(init.secretKey), Accept: "application/json" };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;
  let res: Response;
  try {
    res = await fetchImpl(`${TOSS_API_BASE}${path}`, {
      method: init.method,
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(init.timeoutMs ?? DEFAULT_TIMEOUT_MS) : undefined,
    });
  } catch (e) {
    return { ok: false, code: "NETWORK_ERROR", message: (e as Error)?.message ?? "토스페이먼츠에 연결하지 못했습니다.", httpStatus: 0 };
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
    if (parsed == null) return { ok: false, code: "BAD_RESPONSE", message: "토스페이먼츠 응답을 해석하지 못했습니다.", httpStatus: res.status };
    return { ok: true, data: parsed, httpStatus: res.status };
  }
  const err = parseTossError(json, `토스페이먼츠 요청이 실패했습니다(HTTP ${res.status}).`);
  return { ok: false, code: err.code, message: err.message, httpStatus: res.status };
}

/** authKey 로 빌링키 발급. */
export function issueBillingKey(args: { secretKey: string; authKey: string; customerKey: string; fetchImpl: FetchLike }): Promise<TossResult<ParsedBillingIssue>> {
  return callToss(args.fetchImpl, "/v1/billing/authorizations/issue", {
    method: "POST", secretKey: args.secretKey, body: { authKey: args.authKey, customerKey: args.customerKey },
  }, parseBillingIssue);
}

/** 빌링키로 자동결제 승인. Idempotency-Key 에 orderId 를 넣어 재전송에도 한 번만 결제되게 한다. */
export function chargeBillingKey(args: {
  secretKey: string; billingKey: string; customerKey: string; orderId: string; orderName: string; amount: number;
  customerEmail?: string | null; customerName?: string | null; fetchImpl: FetchLike; timeoutMs?: number;
}): Promise<TossResult<ParsedPayment>> {
  const body: Record<string, unknown> = {
    customerKey: args.customerKey, orderId: args.orderId, orderName: args.orderName, amount: args.amount,
  };
  if (args.customerEmail) body.customerEmail = args.customerEmail;
  if (args.customerName) body.customerName = args.customerName;
  return callToss(args.fetchImpl, `/v1/billing/${encodeURIComponent(args.billingKey)}`, {
    method: "POST", secretKey: args.secretKey, body, idempotencyKey: args.orderId, timeoutMs: args.timeoutMs ?? 10000,
  }, parsePayment);
}

/** 빌링키 삭제(해지·카드 교체). 성공하면 빈 본문 200. */
export async function deleteBillingKey(args: { secretKey: string; billingKey: string; fetchImpl: FetchLike }): Promise<TossResult<{ deleted: true }>> {
  return callToss<{ deleted: true }>(args.fetchImpl, `/v1/billing/${encodeURIComponent(args.billingKey)}`, {
    method: "DELETE", secretKey: args.secretKey,
  }, () => ({ deleted: true }));
}

/** orderId 로 결제 조회(웹훅 교차 확인·결제 결과 확인). */
export function getPaymentByOrderId(args: { secretKey: string; orderId: string; fetchImpl: FetchLike }): Promise<TossResult<ParsedPayment>> {
  return callToss(args.fetchImpl, `/v1/payments/orders/${encodeURIComponent(args.orderId)}`, {
    method: "GET", secretKey: args.secretKey,
  }, parsePayment);
}
