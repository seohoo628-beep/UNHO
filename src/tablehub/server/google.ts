// 테이블허브 구글 간편 로그인(OAuth 2.0 / OpenID Connect, 서버 전용).
// 운영 플랫폼 로그인(Supabase Auth)과 분리된 테이블허브 계정(th_records kind=member)에 구글 이메일을 맞춰 붙인다.
// - 승인된 계정의 이메일과 구글 이메일(인증됨)이 같으면 바로 로그인
// - 처음 보는 이메일이면 서명된 쿠키에 이메일을 담아 가입 신청 화면으로 보낸다(비밀번호 없이 신청, 대표 승인 후 로그인)
import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { secret } from "./authCore";

export const STATE_COOKIE = "th_gstate";
export const SIGNUP_COOKIE = "th_gsu";
// 구글 인증을 오가는 동안 매장별 초대 링크의 store 값을 기억한다(가입 화면이 그 매장으로 고정되게).
export const INVITE_STORE_COOKIE = "th_istore";
const SIGNUP_MIN = 30;

export function googleConfig(): { id: string; secret: string } | null {
  const id = process.env.TH_GOOGLE_CLIENT_ID || process.env.GMAIL_OAUTH_CLIENT_ID || "";
  const sec = process.env.TH_GOOGLE_CLIENT_SECRET || process.env.GMAIL_OAUTH_CLIENT_SECRET || "";
  return id && sec ? { id, secret: sec } : null;
}
export const googleReady = () => !!googleConfig();
export const redirectUriOf = (origin: string) => `${origin}/tablehub/api/auth/google/callback`;
export const newState = () => randomBytes(18).toString("base64url");

export function authUrl(origin: string, state: string): string {
  const c = googleConfig();
  if (!c) throw new Error("구글 로그인 설정(TH_GOOGLE_CLIENT_ID·TH_GOOGLE_CLIENT_SECRET)이 없습니다.");
  const q = new URLSearchParams({ client_id: c.id, redirect_uri: redirectUriOf(origin), response_type: "code", scope: "openid email profile", state, prompt: "select_account" });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export interface GoogleProfile { email: string; name: string; sub: string }

/** 인가 코드를 토큰으로 바꾸고 id_token 의 발급자·대상·만료·이메일 인증을 확인한다.
 *  id_token 은 구글 토큰 주소에서 TLS로 직접 받은 것이라 서명 대신 클레임 확인으로 충분하다(OIDC Core 3.1.3.7). */
export async function exchangeCode(origin: string, code: string, nowMs = Date.now()): Promise<GoogleProfile> {
  const c = googleConfig();
  if (!c) throw new Error("구글 로그인 설정이 없습니다.");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, cache: "no-store",
    body: new URLSearchParams({ code, client_id: c.id, client_secret: c.secret, redirect_uri: redirectUriOf(origin), grant_type: "authorization_code" }),
  });
  const data = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string; error_description?: string };
  if (!res.ok || !data.id_token) throw new Error(`구글 인증에 실패했습니다(${data.error_description || data.error || res.status}).`);
  return profileOf(data.id_token, c.id, nowMs);
}

export function profileOf(idToken: string, clientId: string, nowMs = Date.now()): GoogleProfile {
  const part = idToken.split(".")[1];
  if (!part) throw new Error("구글 응답을 읽지 못했습니다.");
  const p = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as { iss?: string; aud?: string; exp?: number; email?: string; email_verified?: boolean | string; name?: string; sub?: string };
  if (p.iss !== "https://accounts.google.com" && p.iss !== "accounts.google.com") throw new Error("구글이 발급한 인증이 아닙니다.");
  if (p.aud !== clientId) throw new Error("다른 앱용 인증입니다.");
  if (!p.exp || p.exp * 1000 < nowMs) throw new Error("인증이 만료되었습니다. 다시 시도해 주세요.");
  if (!p.email || !(p.email_verified === true || p.email_verified === "true")) throw new Error("구글 계정의 이메일 인증이 확인되지 않았습니다.");
  return { email: p.email.trim().toLowerCase(), name: String(p.name || "").slice(0, 30), sub: String(p.sub || "") };
}

// ── 가입 신청용 이메일 확인 쿠키(30분) ────────────────────────
const sign = (body: string, key: string) => createHmac("sha256", key).update(`th-google:${body}`).digest("base64url");
export function makeSignupToken(email: string, name: string, nowMs = Date.now(), key = secret()): string {
  const body = Buffer.from(JSON.stringify({ email, name, exp: nowMs + SIGNUP_MIN * 60000 })).toString("base64url");
  return `${body}.${sign(body, key)}`;
}
export function readSignupToken(token: string | undefined, nowMs = Date.now(), key = secret()): { email: string; name: string } | null {
  const [body, sig] = String(token || "").split(".");
  if (!body || !sig) return null;
  const a = Buffer.from(sign(body, key)), b = Buffer.from(sig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const d = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { email?: string; name?: string; exp?: number };
    return d.email && Number(d.exp) > nowMs ? { email: d.email, name: d.name ?? "" } : null;
  } catch { return null; }
}
