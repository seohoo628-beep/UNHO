// 구독·결제 API 를 부른 사람이 누구인지 찾는다(서버 전용).
// - 플랫폼 로그인 계정(운영 플랫폼 Supabase Auth): org_id = "acct:<users.id>"
// - 테이블허브 가입 계정(th_sess 쿠키, 승인됨): org_id = "store:<배정된 첫 매장>"
// 로그인 전(체험 모드)이면 null → API 가 401 을 돌려준다.
import { cookies } from "next/headers";
import { getAppUserOrNull } from "@/lib/auth";
import { SESSION_COOKIE, getMemberRow } from "./auth";
import { readSession } from "./authCore";
import { STORE_IDS, isCustomStoreId } from "../lib/stores";
import type { StoreId } from "../lib/types";

export interface BillingIdentity {
  /** 구독 단위 키 */
  orgId: string;
  /** 플랫폼 계정(users.id) */
  userId: string | null;
  /** 테이블허브 가입 계정(th_records member) id */
  memberId: string | null;
  storeId: string | null;
  email: string | null;
  name: string;
  via: "platform" | "member";
  role: string;
  /** 구독 시작·해지·카드 변경 권한(대표만) */
  canManage: boolean;
}

export async function getBillingIdentity(): Promise<BillingIdentity | null> {
  const user = await getAppUserOrNull().catch(() => null);
  if (user) {
    const role = String(user.role ?? "");
    return {
      orgId: `acct:${user.id}`,
      userId: user.id,
      memberId: null,
      storeId: null,
      email: user.email ?? null,
      name: user.name ?? "대표",
      via: "platform",
      role,
      canManage: role === "owner",
    };
  }
  let sid: string | null = null;
  try {
    sid = readSession(cookies().get(SESSION_COOKIE)?.value);
  } catch {
    sid = null;
  }
  if (sid) {
    const row = await getMemberRow(sid).catch(() => null);
    if (row && row.data.status === "approved") {
      const stores = (row.data.stores ?? []).filter((s) => STORE_IDS.includes(s) || isCustomStoreId(s)) as StoreId[];
      const storeId = stores[0] ?? null;
      if (storeId) {
        return {
          orgId: `store:${storeId}`,
          userId: null,
          memberId: row.id,
          storeId,
          email: row.data.email ?? null,
          name: row.data.name ?? "대표",
          via: "member",
          role: row.data.role,
          canManage: row.data.role === "owner",
        };
      }
    }
  }
  return null;
}
