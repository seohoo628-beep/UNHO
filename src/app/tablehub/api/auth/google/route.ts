import { NextResponse } from "next/server";
import { STATE_COOKIE, authUrl, googleReady, newState } from "@th/server/google";

// 구글 간편 로그인 시작: 구글 계정 선택 화면으로 보낸다.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const origin = new URL(req.url).origin;
  if (!googleReady()) return NextResponse.redirect(`${origin}/tablehub/join?g=off`);
  const state = newState();
  const res = NextResponse.redirect(authUrl(origin, state));
  res.cookies.set(STATE_COOKIE, state, { httpOnly: true, secure: origin.startsWith("https"), sameSite: "lax", path: "/tablehub", maxAge: 600 });
  return res;
}
