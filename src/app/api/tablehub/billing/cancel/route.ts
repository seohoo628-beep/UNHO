import { getBillingIdentity } from "@/tablehub/server/billingAuth";
import { cancelSubscription } from "@/tablehub/server/billingService";
import { fromRes, handleBillingError, jsonError, readJson, strField } from "@/tablehub/server/billingHttp";

// 원클릭 구독 해지. 다음 결제일 전에 해지하면 위약금 0원, 이번 주기 끝까지는 이용할 수 있다.
//   POST /api/tablehub/billing/cancel   { reason? }
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const identity = await getBillingIdentity();
    if (!identity) return jsonError(401, "NOT_LOGGED_IN", "로그인 후 이용할 수 있습니다.");
    const body = await readJson(req);
    if (body === null) return jsonError(400, "BAD_REQUEST", "요청 본문이 JSON 형식이 아닙니다.");
    return fromRes(await cancelSubscription(identity, strField(body, "reason")));
  } catch (e) {
    return handleBillingError(e);
  }
}
