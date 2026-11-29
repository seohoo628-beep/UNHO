import { NextResponse } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { syncNotionCeoTodos } from "@/lib/notionCeoTodos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 노션 '대표 투두'를 ceo_todos 로 가져온다(노션이 원본, 단방향).
// vercel.json schedule: "20 * * * *" (매시 20분).
// NOTION_TOKEN 이 없으면 아무것도 하지 않고 건너뛴다(응답 {skipped}).
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!process.env.NOTION_TOKEN) {
    return NextResponse.json({ skipped: "NOTION_TOKEN 미설정" });
  }
  const result = await syncNotionCeoTodos(createSupabaseServiceClient());
  return NextResponse.json(result, { status: result.ok ? 200 : 502 });
}
