import { NextResponse } from "next/server";
import { handleTossWebhook } from "@/tablehub/server/billingService";

// 토스페이먼츠 웹훅 수신.
//   POST /api/tablehub/billing/webhook
// 서명(tosspayments-webhook-signature, HMAC-SHA256 "{본문}:{transmission-time}")과 전송 시각(5분)을 검증하고,
// eventId 로 중복을 막은 뒤, 상태 반영 전 결제 조회 API 로 금액·상태를 교차 확인한다.
// 검증 실패는 401(처리하지 않음). TOSS_WEBHOOK_SECRET 이 없으면 항상 401.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    const out = await handleTossWebhook(rawBody, (name) => req.headers.get(name));
    return NextResponse.json(out.body, { status: out.status, headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    // 저장소 오류로 검증 뒤 처리가 실패하면 토스가 재전송한다(최대 7회). 500 을 돌려 재시도를 받는다.
    return NextResponse.json({ ok: false, error: (e as Error)?.message ?? "webhook 처리 오류" }, { status: 500 });
  }
}
