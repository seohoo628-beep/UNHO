import { NextResponse } from "next/server";
import { getSetting, setSetting } from "@/lib/settings";
import { exchangeCafe24Code } from "@/lib/channels/cafe24";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 카페24 승인 결과. state 가 방금 시작한 값(10분 이내)과 같을 때만 토큰을 받는다.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (msg: string) => NextResponse.redirect(`${url.origin}/channel-sales?cafe24=${encodeURIComponent(msg)}`);
  const code = url.searchParams.get("code") ?? "", state = url.searchParams.get("state") ?? "";
  const [saved, at] = ((await getSetting("cafe24_oauth_state")) ?? "").split(":");
  await setSetting("cafe24_oauth_state", null);
  if (!code || !state || state !== saved || Date.now() - Number(at) > 10 * 60000) return back("승인 요청이 맞지 않습니다. 다시 연결해 주세요.");
  try {
    await exchangeCafe24Code(code, `${url.origin}/api/cafe24/callback`);
    return back("연결되었습니다.");
  } catch (e) {
    return back(e instanceof Error ? e.message.slice(0, 200) : "토큰 발급 실패");
  }
}
