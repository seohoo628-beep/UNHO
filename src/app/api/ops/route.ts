import { NextResponse } from "next/server";
import crypto from "crypto";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { runOps } from "@/lib/opsApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * 채팅 연동 창구. 대표가 Claude 대화에서 "계산서 끊어줘", "CS 미처리 보여줘", "발주 넣어줘"라고 하면
 * Claude 가 이 주소를 부른다. 요청: POST { action, params } + Authorization: Bearer OPS_API_TOKEN.
 * 토큰이 없으면 창구 자체가 닫혀 있다(503). 할 수 있는 일의 목록은 src/lib/opsApi.ts.
 */
export async function POST(req: Request) {
  const token = process.env.OPS_API_TOKEN ?? "";
  if (token.length < 24) return NextResponse.json({ ok: false, error: "OPS_API_TOKEN 미설정(24자 이상)" }, { status: 503 });
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(given), b = Buffer.from(token);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  let body: { action?: string; params?: Record<string, unknown> };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "JSON 본문이 필요합니다." }, { status: 400 });
  }
  try {
    const result = await runOps(createSupabaseServiceClient(), String(body.action ?? ""), body.params ?? {});
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? "처리 실패");
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
