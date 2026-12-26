import { getBillingIdentity } from "@/tablehub/server/billingAuth";
import { completeBillingKey, removeBillingKey } from "@/tablehub/server/billingService";
import { fromRes, handleBillingError, jsonError, readJson, strField } from "@/tablehub/server/billingHttp";
import { isNativeApp, NATIVE_HEADER } from "@/tablehub/lib/billing/nativeGuard";

// 빌링키(카드) 저장·삭제 API.
//   POST   /api/tablehub/billing/keys   { authKey, customerKey }  → 토스 빌링키 발급·암호화 저장 (콜백과 같은 처리)
//   DELETE /api/tablehub/billing/keys                              → 해지된 구독의 등록 카드(빌링키)만 정리
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    if (isNativeApp({ header: req.headers.get(NATIVE_HEADER), userAgent: req.headers.get("user-agent") })) {
      return jsonError(403, "NATIVE_APP_BLOCKED", "앱 안에서는 카드를 등록할 수 없습니다. 구독은 웹에서 관리합니다.");
    }
    const identity = await getBillingIdentity();
    if (!identity) return jsonError(401, "NOT_LOGGED_IN", "로그인 후 이용할 수 있습니다.");
    const body = await readJson(req);
    if (!body) return jsonError(400, "BAD_REQUEST", "요청 본문이 JSON 형식이 아닙니다.");
    return fromRes(await completeBillingKey(identity, { authKey: strField(body, "authKey"), customerKey: strField(body, "customerKey") }));
  } catch (e) {
    return handleBillingError(e);
  }
}

export async function DELETE(req: Request) {
  try {
    const identity = await getBillingIdentity();
    if (!identity) return jsonError(401, "NOT_LOGGED_IN", "로그인 후 이용할 수 있습니다.");
    return fromRes(await removeBillingKey(identity));
  } catch (e) {
    return handleBillingError(e);
  }
}
