import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { SESSION_DAYS, makeSession } from "@th/server/authCore";
import { SESSION_COOKIE, getMemberRow, memberIdOf } from "@th/server/auth";
import { SIGNUP_COOKIE, STATE_COOKIE, INVITE_STORE_COOKIE, exchangeCode, makeSignupToken } from "@th/server/google";
import { STORE_IDS, resolveStoreParam } from "@th/lib/stores";

// 구글 간편 로그인 돌아오는 곳. 승인된 계정이면 바로 로그인, 처음 보는 이메일이면 가입 신청 화면으로 보낸다.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const origin = url.origin;
  const secure = origin.startsWith("https");
  const invite = resolveStoreParam(cookies().get(INVITE_STORE_COOKIE)?.value);
  const back = (g: string, m?: string) => {
    const r = NextResponse.redirect(`${origin}/tablehub/join?g=${g}${invite ? `&store=${invite}` : ""}${m ? `&m=${encodeURIComponent(m.slice(0, 120))}` : ""}`);
    r.cookies.delete({ name: STATE_COOKIE, path: "/tablehub" });
    r.cookies.delete({ name: INVITE_STORE_COOKIE, path: "/tablehub" });
    return r;
  };
  if (url.searchParams.get("error")) return back("cancel");
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  if (!state || !code || cookies().get(STATE_COOKIE)?.value !== state) return back("error", "로그인 요청이 만료되었습니다. 다시 눌러 주세요.");
  try {
    const p = await exchangeCode(origin, code);
    const row = await getMemberRow(memberIdOf(p.email));
    if (!row || row.data.status === "rejected") {
      const r = back(row ? "rejected" : "signup");
      if (!row) r.cookies.set(SIGNUP_COOKIE, makeSignupToken(p.email, p.name), { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 1800 });
      return r;
    }
    if (row.data.status === "pending") return back("pending");
    const stores = (row.data.stores ?? []).filter((s) => STORE_IDS.includes(s));
    if (row.data.status !== "approved" || !stores.length) return back("error", "승인되지 않은 계정입니다. 대표에게 문의해 주세요.");
    if (p.sub && row.data.googleSub !== p.sub) await createSupabaseServiceClient().from("th_records").update({ data: { ...row.data, googleSub: p.sub, fails: 0, lockUntil: undefined } }).eq("id", row.id);
    const r = NextResponse.redirect(`${origin}/tablehub`);
    r.cookies.delete({ name: STATE_COOKIE, path: "/tablehub" });
    r.cookies.delete({ name: INVITE_STORE_COOKIE, path: "/tablehub" });
    r.cookies.set(SESSION_COOKIE, makeSession(row.id), { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: SESSION_DAYS * 86400 });
    return r;
  } catch (e) {
    return back("error", (e as Error).message || "구글 로그인에 실패했습니다.");
  }
}
