// 테이블허브 계정·세션(서버 전용). 서버 액션 파일이 아니므로 브라우저에서 직접 부를 수 없다.
// 직원 계정은 운영 플랫폼 로그인(Supabase Auth)과 분리해 th_records(kind=member)에만 둔다.
// 플랫폼 로그인 계정을 만들면 플랫폼 데이터 읽기 권한까지 생기기 때문이다.
import { cookies } from "next/headers";
import { getAppUserOrNull } from "@/lib/auth";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import type { Member, MemberRole, MemberStatus, Mode, Role, StoreId } from "../lib/types";
import { STORE_IDS, isCustomStoreId, scopedStores } from "../lib/stores";

import { SESSION_DAYS, makeSession, readSession } from "./authCore";

export { checkPassword, hashPassword, memberIdOf, normEmail } from "./authCore";
export const SESSION_COOKIE = "th_sess";

export interface MemberData { email: string; name: string; phone?: string; stores: StoreId[]; reqRole: MemberRole; role: MemberRole; status: MemberStatus; salt: string; hash: string; fails?: number; lockUntil?: number; decidedAt?: string; google?: boolean; googleSub?: string; /** 매니저에게만 따로 켜 주는 장부 권한(대표가 가입 승인·권한 화면에서 켠다) */ ledger?: boolean }
export interface Who { mode: Mode; role: Role; name: string; stores: StoreId[]; memberId?: string; /** 매니저 장부 권한 플래그(승인된 매니저 계정의 data.ledger) */ ledger?: boolean }

export function setSessionCookie(memberId: string) {
  cookies().set(SESSION_COOKIE, makeSession(memberId), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: SESSION_DAYS * 86400 });
}
export function clearSessionCookie() { cookies().delete(SESSION_COOKIE); }

export function toMember(id: string, d: MemberData, createdAt?: string): Member {
  return { id, email: d.email, name: d.name, phone: d.phone, stores: (d.stores ?? []).filter((s) => STORE_IDS.includes(s) || isCustomStoreId(s)), reqRole: d.reqRole, role: d.role, status: d.status, createdAt, decidedAt: d.decidedAt, google: !!(d.google || d.googleSub) || undefined, ledger: d.role === "manager" && d.ledger ? true : undefined };
}

export async function getMemberRow(id: string): Promise<{ id: string; data: MemberData; created_at: string } | null> {
  const { data } = await createSupabaseServiceClient().from("th_records").select("id,data,created_at").eq("id", id).eq("kind", "member").maybeSingle();
  return (data as { id: string; data: MemberData; created_at: string } | null) ?? null;
}

/** 지금 요청을 보낸 사람. 가입 계정은 요청마다 승인 상태·권한·매장을 다시 읽어 회수가 바로 반영되게 한다. */
// 전체 매장은 플랫폼 대표(owner → master)만 본다. 가입 계정은 승인 때 배정된 매장만,
// 매장 배정이 없는 플랫폼 직원 계정·매장 접근코드는 테이블허브 데이터를 하나도 보지 못한다(체험 모드와 같은 빈 매장).
export async function who(): Promise<Who> {
  const user = await getAppUserOrNull().catch(() => null);
  if (user && user.role === "owner") {
    // 마스터(플랫폼 대표)는 기본 4매장과, 사업자등록증으로 새로 등록된 매장 설정을 모두 본다.
    const base = scopedStores("master");
    const extra = await customStoreIds().catch(() => []);
    return { mode: "live", role: "master", name: user.name ?? "대표", stores: [...new Set([...base, ...extra])] };
  }
  let sid: string | null = null;
  try { sid = readSession(cookies().get(SESSION_COOKIE)?.value); } catch { sid = null; }
  if (sid) {
    const row = await getMemberRow(sid).catch(() => null);
    const stores = scopedStores(row?.data.role ?? "", (row?.data.stores ?? []).filter((s) => STORE_IDS.includes(s) || isCustomStoreId(s)));
    if (row && row.data.status === "approved" && stores.length) return { mode: "live", role: row.data.role, name: row.data.name, stores, memberId: row.id, ledger: row.data.role === "manager" && row.data.ledger === true };
  }
  return { mode: "demo", role: "guest", name: "게스트", stores: [] };
}

/** 사업자등록증으로 만든 새 매장 id 목록(설정 기록 기준). 마스터가 전체 매장을 볼 때만 쓴다. */
async function customStoreIds(): Promise<StoreId[]> {
  const { data } = await createSupabaseServiceClient().from("th_records").select("store_id,data").eq("kind", "settings");
  const out: StoreId[] = [];
  for (const r of (data ?? []) as { store_id: string; data: { customStore?: boolean } }[]) {
    if (r.data?.customStore && isCustomStoreId(r.store_id) && !out.includes(r.store_id as StoreId)) out.push(r.store_id as StoreId);
  }
  return out;
}
