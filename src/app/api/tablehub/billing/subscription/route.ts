import { getBillingIdentity } from "@/tablehub/server/billingAuth";
import { buildBillingView } from "@/tablehub/server/billingService";
import { handleBillingError, jsonError, jsonOk } from "@/tablehub/server/billingHttp";

// 현재 로그인한 계정의 구독 상태·결제내역·결제 설정(가드 상태)을 돌려준다.
//   GET /api/tablehub/billing/subscription
// 로그인 전(체험 모드)이면 401. 처음 부르면 30일 무료 체험 구독이 1회 만들어진다.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    const identity = await getBillingIdentity();
    if (!identity) return jsonError(401, "NOT_LOGGED_IN", "로그인 후 구독 정보를 볼 수 있습니다.");
    const view = await buildBillingView(identity);
    return jsonOk(view);
  } catch (e) {
    return handleBillingError(e);
  }
}
