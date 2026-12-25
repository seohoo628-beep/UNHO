import { NextResponse } from "next/server";
import { INVITE_STORE_COOKIE, STATE_COOKIE, authUrl, googleReady, newState } from "@th/server/google";
import { resolveStoreParam } from "@th/lib/stores";

// 구글 간편 로그인 시작: 구글 계정 선택 화면으로 보낸다.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const origin = url.origin;
  const invite = resolveStoreParam(url.searchParams.get("store"));
  if (!googleReady()) return NextResponse.redirect(`${origin}/tablehub/join?g=off${invite ? `&store=${invite}` : ""}`);
  const state = newState();
  const res = NextResponse.redirect(authUrl(origin, state));
  res.cookies.set(STATE_COOKIE, state, { httpOnly: true, secure: origin.startsWith("https"), sameSite: "lax", path: "/tablehub", maxAge: 600 });
  if (invite) res.cookies.set(INVITE_STORE_COOKIE, invite, { httpOnly: true, secure: origin.startsWith("https"), sameSite: "lax", path: "/tablehub", maxAge: 600 });
  return res;
}
