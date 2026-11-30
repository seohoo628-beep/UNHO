import { NextResponse } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { syncAllChannels } from "@/lib/channels";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * 판매 채널 매출 가져오기(스마트스토어 · 카페24 · 쿠팡).
 * vercel.json schedule: "50 21 * * *" (= 06:50 Asia/Seoul, 매일). 최근 3일치를 다시 읽어 취소·변경을 반영한다.
 * 키가 없는 채널은 건너뛴다. 한 채널이 실패해도 나머지는 계속 돈다.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const results = await syncAllChannels(createSupabaseServiceClient(), { days: 3 });
  return NextResponse.json({ ok: results.every((r) => r.ok), results });
}
