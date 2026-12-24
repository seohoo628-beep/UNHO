// 테이블허브 계정·세션(서버 전용). 서버 액션 파일이 아니므로 브라우저에서 직접 부를 수 없다.
// 직원 계정은 운영 플랫폼 로그인(Supabase Auth)과 분리해 th_records(kind=member)에만 둔다.
// 플랫폼 로그인 계정을 만들면 플랫폼 데이터 읽기 권한까지 생기기 때문이다.
import { cookies } from "next/headers";
import { getAppUserOrNull } from "@/lib/auth";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import type { Member, MemberRole, MemberStatus, Mode, Role, StoreId } from "../lib/types";
import { STORE_IDS } from "../lib/stores";

import { SESSION_DAYS, makeSession, readSession } from "./authCore";

export { checkPassword, hashPassword, memberIdOf, normEmail } from "./authCore";
export const SESSION_COOKIE = "th_sess";

export interface MemberData { email: string; name: string; phone?: string; stores: StoreId[]; reqRole: MemberRole; role: MemberRole; status: MemberStatus; salt: string; hash: string; fails?: number; lockUntil?: number; decidedAt?: string; google?: boolean; googleSub?: string }
export interface Who { mode: Mode; role: Role; name: string; stores: StoreId[]; memberId?: string }

export function setSessionCookie(memberId: string) {
  cookies().set(SESSION_COOKIE, makeSession(memberId), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: SESSION_DAYS * 86400 });
}
export function clearSessionCookie() { cookies().delete(SESSION_COOKIE); }

export function toMember(id: string, d: MemberData, createdAt?: string): Member {
  return { id, email: d.email, name: d.name, phone: d.phone, stores: (d.stores ?? []).filter((s) => STORE_IDS.includes(s)), reqRole: d.reqRole, role: d.role, status: d.status, createdAt, decidedAt: d.decidedAt, google: !!(d.google || d.googleSub) || undefined };
}

export async function getMemberRow(id: string): Promise<{ id: string; data: MemberData; created_at: string } | null> {
  const { data } = await createSupabaseServiceClient().from("th_records").select("id,data,created_at").eq("id", id).eq("kind", "member").maybeSingle();
  return (data as { id: string; data: MemberData; created_at: string } | null) ?? null;
}

/** 지금 요청을 보낸 사람. 가입 계정은 요청마다 승인 상태·권한·매장을 다시 읽어 회수가 바로 반영되게 한다. */
export async function who(): Promise<Who> {
  const user = await getAppUserOrNull().catch(() => null);
  if (user && user.role === "owner") return { mode: "live", role: "master", name: user.name ?? "대표", stores: STORE_IDS };
  let sid: string | null = null;
  try { sid = readSession(cookies().get(SESSION_COOKIE)?.value); } catch { sid = null; }
  if (sid) {
    const row = await getMemberRow(sid).catch(() => null);
    const stores = (row?.data.stores ?? []).filter((s) => STORE_IDS.includes(s));
    if (row && row.data.status === "approved" && stores.length) return { mode: "live", role: row.data.role, name: row.data.name, stores, memberId: row.id };
  }
  if (user && user.role === "staff") return { mode: "live", role: "staff", name: user.name ?? "직원", stores: STORE_IDS };
  const code = process.env.STORE_ACCESS_CODE;
  if (code && cookies().get("store_ac")?.value === code) return { mode: "live", role: "staff", name: "매장 계정", stores: STORE_IDS };
  return { mode: "demo", role: "guest", name: "게스트", stores: STORE_IDS };
}
