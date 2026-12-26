import { NextResponse } from "next/server";
import { getBillingIdentity } from "@/tablehub/server/billingAuth";
import { completeBillingKey } from "@/tablehub/server/billingService";
import { BillingDbNotReadyError } from "@/tablehub/server/billingStore";
import { isNativeApp, NATIVE_HEADER } from "@/tablehub/lib/billing/nativeGuard";

// 토스 자동결제 카드 등록창이 돌아오는 콜백(성공: authKey·customerKey / 실패: code·message).
//   GET /api/tablehub/billing/callback?result=success|fail
// 빌링키를 발급받아 암호화해 저장한 뒤 /tablehub/billing 으로 되돌린다(303).
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const origin = url.origin;
  const back = (params: Record<string, string>) => {
    const qs = new URLSearchParams(params).toString();
    return NextResponse.redirect(`${origin}/tablehub/billing?${qs}`, 303);
  };
  try {
    if (isNativeApp({ header: req.headers.get(NATIVE_HEADER), userAgent: req.headers.get("user-agent") })) {
      return back({ key: "failed", code: "NATIVE_APP_BLOCKED", message: "앱 안에서는 결제를 시작할 수 없습니다." });
    }
    const result = url.searchParams.get("result");
    if (result === "fail") {
      return back({
        key: "failed",
        code: url.searchParams.get("code") ?? "FAILED",
        message: url.searchParams.get("message") ?? "카드 등록이 취소되었습니다.",
      });
    }
    const identity = await getBillingIdentity();
    if (!identity) return NextResponse.redirect(`${origin}/tablehub/join`, 303);
    const res = await completeBillingKey(identity, {
      authKey: url.searchParams.get("authKey"),
      customerKey: url.searchParams.get("customerKey"),
    });
    if (!res.ok) return back({ key: "failed", code: res.code, message: res.error });
    return back({ key: "registered" });
  } catch (e) {
    const message = e instanceof BillingDbNotReadyError ? "구독 저장소가 아직 준비되지 않았습니다." : (e as Error)?.message ?? "카드 등록 처리 중 오류가 났습니다.";
    return back({ key: "failed", code: "ERROR", message });
  }
}
