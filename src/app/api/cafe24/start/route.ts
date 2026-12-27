import { NextResponse } from "next/server";
import crypto from "crypto";
import { requireAppUser } from "@/lib/auth";
import { setSetting } from "@/lib/settings";
import { readKeys } from "@/lib/channels/config";
import { CAFE24_SCOPE } from "@/lib/channels/cafe24";
import { CAFE24_STATE_COOKIE, CAFE24_STATE_MAX_AGE_S } from "@/lib/channels/cafe24OAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 카페24 승인 시작(대표만). 카페24 개발자센터 앱의 Redirect URI 에 {사이트 주소}/api/cafe24/callback 을 등록해 둔다.
export async function GET(req: Request) {
  const u = await requireAppUser();
  const origin = new URL(req.url).origin;
  if (u.role !== "owner") return NextResponse.redirect(`${origin}/channel-sales`);
  const k = await readKeys("cafe24");
  if (!k) return NextResponse.redirect(`${origin}/channel-sales`);
  const state = crypto.randomBytes(16).toString("hex");
  const qs = new URLSearchParams({ response_type: "code", client_id: k.cafe24_client_id, state, redirect_uri: `${origin}/api/cafe24/callback`, scope: CAFE24_SCOPE });
  const res = NextResponse.redirect(`https://${k.cafe24_mall_id}.cafe24api.com/api/v2/oauth/authorize?${qs}`);
  // state 는 이 브라우저에 HttpOnly 쿠키로 심는다(1순위). DB 기록은 10분 안의 보조 확인용이며, 실패해도 승인 흐름은 쿠키로 계속된다.
  res.cookies.set(CAFE24_STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", secure: true, path: "/api/cafe24", maxAge: CAFE24_STATE_MAX_AGE_S });
  try {
    await setSetting("cafe24_oauth_state", `${state}:${Date.now()}`);
  } catch {
    /* DB 보조 기록 실패는 무시 — 쿠키로 검증한다 */
  }
  return res;
}
