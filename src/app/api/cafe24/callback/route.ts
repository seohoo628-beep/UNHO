import { NextResponse } from "next/server";
import { getSetting, setSetting } from "@/lib/settings";
import { exchangeCafe24Code } from "@/lib/channels/cafe24";
import { CAFE24_STATE_COOKIE, readCookie, verifyCafe24State } from "@/lib/channels/cafe24OAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 카페24 승인 결과. state 가 방금 시작한 값(10분 이내)과 같을 때만 토큰을 받는다.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";
  const oauthError = [url.searchParams.get("error"), url.searchParams.get("error_description")].filter(Boolean).join(" ");

  let dbState = "";
  let dbAt = NaN;
  try {
    const raw = (await getSetting("cafe24_oauth_state")) ?? "";
    const [s, at] = raw.split(":");
    dbState = s ?? "";
    dbAt = Number(at);
  } catch {
    /* DB 보조 조회 실패는 쿠키로 대체 */
  }
  const check = verifyCafe24State({
    queryState: state,
    cookieState: readCookie(req.headers.get("cookie"), CAFE24_STATE_COOKIE),
    dbState,
    dbAt,
    now: Date.now(),
  });

  const finish = (msg: string) => {
    const res = NextResponse.redirect(`${url.origin}/channel-sales?cafe24=${encodeURIComponent(msg)}`);
    res.cookies.set(CAFE24_STATE_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: true, path: "/api/cafe24", maxAge: 0 });
    return res;
  };

  if (!check.ok) {
    const extra = oauthError ? ` [카페24: ${oauthError.slice(0, 80)}]` : "";
    return finish(`승인 요청이 맞지 않습니다. 다시 연결해 주세요. (${check.reason})${extra}`);
  }
  if (!code) {
    const extra = oauthError ? ` [카페24: ${oauthError.slice(0, 80)}]` : "";
    return finish(`카페24 승인 코드가 비어 있습니다. 다시 연결해 주세요.${extra}`);
  }
  try {
    await exchangeCafe24Code(code, `${url.origin}/api/cafe24/callback`);
  } catch (e) {
    return finish(e instanceof Error ? e.message.slice(0, 600) : "토큰 발급 실패");
  }
  try {
    await setSetting("cafe24_oauth_state", null);
  } catch {
    /* 남아도 쿠키가 없으면 검증에 쓰이지 않는다 */
  }
  return finish("연결되었습니다.");
}
