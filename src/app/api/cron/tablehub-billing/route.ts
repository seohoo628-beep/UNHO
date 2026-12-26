import { NextResponse } from "next/server";
import { runDueCharges } from "@/tablehub/server/billingService";
import { BillingDbNotReadyError } from "@/tablehub/server/billingStore";

// 테이블허브 월 정기결제 Cron (vercel.json schedule: "0 0 * * *" = 매일 09:00 Asia/Seoul).
//   GET /api/cron/tablehub-billing            Authorization: Bearer <CRON_SECRET>
//   GET /api/cron/tablehub-billing?dry=1      대상 목록만 확인(결제 없음)
// · CRON_SECRET 이 없거나 다르면 401.
// · 테스트 모드 가드(test_ 키)가 아니면 토스 API 를 부르지 않고 skipped 로 200 을 돌려준다(초기 상태에서 조용히 넘어감).
// · 한 번에 최대 20건(동시 4건) 처리. 같은 주기는 같은 orderId 라 여러 번 돌아도 중복 결제되지 않는다.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

async function handle(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const url = new URL(req.url);
  const dryRun = url.searchParams.get("dry") === "1" || url.searchParams.get("dryRun") === "1";
  try {
    const summary = await runDueCharges({ dryRun });
    return NextResponse.json(summary, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof BillingDbNotReadyError) {
      return NextResponse.json({ ok: true, skipped: "db_not_ready", message: e.message, mode: "unconfigured", due: 0, charged: 0, failed: 0, canceled: 0 }, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ ok: false, error: (e as Error)?.message ?? "cron error" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}

export async function GET(req: Request) {
  return handle(req);
}

export async function POST(req: Request) {
  return handle(req);
}
