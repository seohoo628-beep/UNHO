import { getBillingIdentity } from "@/tablehub/server/billingAuth";
import { prepareCheckout } from "@/tablehub/server/billingService";
import { fromRes, handleBillingError, jsonError } from "@/tablehub/server/billingHttp";
import { isNativeApp, NATIVE_HEADER } from "@/tablehub/lib/billing/nativeGuard";

// 카드 등록창(토스 requestBillingAuth)을 열기 전에 클라이언트 키·customerKey 를 받아 간다.
//   POST /api/tablehub/billing/checkout/prepare
// 테스트 모드 가드(TOSS_CLIENT_KEY·TOSS_SECRET_KEY 가 test_ 키)가 아니면 409/503 으로 막는다.
// 네이티브 앱 요청(x-tablehub-native / Capacitor UA)은 403 — 앱 안에서 결제를 시작하지 않는다.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    if (isNativeApp({ header: req.headers.get(NATIVE_HEADER), userAgent: req.headers.get("user-agent") })) {
      return jsonError(403, "NATIVE_APP_BLOCKED", "앱 안에서는 결제를 시작할 수 없습니다. 구독은 웹에서 관리합니다.");
    }
    const identity = await getBillingIdentity();
    if (!identity) return jsonError(401, "NOT_LOGGED_IN", "로그인 후 이용할 수 있습니다.");
    return fromRes(await prepareCheckout(identity));
  } catch (e) {
    return handleBillingError(e);
  }
}
