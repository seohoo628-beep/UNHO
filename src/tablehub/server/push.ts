// 테이블허브 기기 알림(웹푸시, 서버 전용). 구독은 th_records(kind=push)에 기기별 한 줄로 둔다.
// 발송 키는 운영 플랫폼과 같은 VAPID 환경 변수를 쓴다. 키가 없으면 아무것도 보내지 않는다.
import "server-only";
import { createHash } from "node:crypto";
import webpush from "web-push";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import type { Role, StoreId } from "../lib/types";

/** 기기별 수신 설정. 값이 없으면 예약·직원 입력은 받고, 출퇴근은 받지 않는다. */
export interface PushPrefs { resv?: boolean; entry?: boolean; punch?: boolean }
export type PushType = keyof PushPrefs;
export interface PushData { endpoint: string; p256dh: string; auth: string; stores: StoreId[]; role: Role; name: string; prefs?: PushPrefs }
const DEFAULT_PREFS: Required<PushPrefs> = { resv: true, entry: true, punch: false };
export const prefsOf = (d: Pick<PushData, "prefs">): Required<PushPrefs> => ({ ...DEFAULT_PREFS, ...(d.prefs ?? {}) });
const MANAGERS: Role[] = ["master", "owner", "manager"];
export interface PushMsg { title: string; body: string; link?: string }

export function pushPublicKey(): string | null {
  return process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || process.env.VAPID_PUBLIC_KEY || null;
}
export const pushId = (endpoint: string) => `push-${createHash("sha256").update(endpoint).digest("hex").slice(0, 32)}`;

let ready = false;
function ensure(): boolean {
  if (ready) return true;
  const pub = pushPublicKey(), priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  try { webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:uc@unocompany.net", pub, priv); ready = true; } catch { return false; }
  return ready;
}
export const pushReady = () => ensure();

const PUSH_TIMEOUT_MS = 3000; // 푸시 서버가 응답하지 않아도 저장·알림 흐름을 붙잡지 않는다(web-push 기본값은 무한 대기).

async function send(rows: { id: string; data: PushData }[], msg: PushMsg): Promise<number> {
  if (!rows.length || !ensure()) return 0;
  const svc = createSupabaseServiceClient();
  const payload = JSON.stringify({ title: msg.title, body: msg.body, link: msg.link ?? "/tablehub", icon: "/icons/tablehub-192.png" });
  let sent = 0;
  await Promise.all(rows.map(async (r) => {
    try {
      await webpush.sendNotification({ endpoint: r.data.endpoint, keys: { p256dh: r.data.p256dh, auth: r.data.auth } }, payload, { timeout: PUSH_TIMEOUT_MS });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number })?.statusCode;
      if (code === 404 || code === 410) await svc.from("th_records").delete().eq("id", r.id).eq("kind", "push");
    }
  }));
  return sent;
}

async function all(): Promise<{ id: string; data: PushData }[]> {
  const { data } = await createSupabaseServiceClient().from("th_records").select("id,data").eq("kind", "push").limit(500);
  return (data ?? []) as { id: string; data: PushData }[];
}

/**
 * 그 매장을 맡은 기기에 알린다. 예약(resv)은 담당 직원 모두, 직원 입력(entry)·출퇴근(punch)은 매니저 이상에게만 간다.
 * 기기에서 그 종류를 꺼 두었거나 본인이 한 일이면 보내지 않는다. 실패는 호출부 흐름을 막지 않는다.
 */
export async function pushToStore(storeId: StoreId, msg: PushMsg, type: PushType = "resv", by?: string): Promise<number> {
  try {
    return await send((await all()).filter((r) => (r.data.stores ?? []).includes(storeId) && prefsOf(r.data)[type] && (type === "resv" || MANAGERS.includes(r.data.role)) && (!by || r.data.name !== by)), msg);
  } catch { return 0; }
}
/** 한 기기의 등록 정보(없으면 null). */
export async function pushRow(endpoint: string): Promise<{ id: string; data: PushData } | null> {
  const { data } = await createSupabaseServiceClient().from("th_records").select("id,data").eq("kind", "push").eq("id", pushId(endpoint)).maybeSingle();
  return (data as { id: string; data: PushData } | null) ?? null;
}
/** 마스터(대표) 기기에만 알린다. */
export async function pushToMasters(msg: PushMsg): Promise<number> {
  try { return await send((await all()).filter((r) => r.data.role === "master"), msg); } catch { return 0; }
}
/** 한 기기에만 보낸다(시험 알림). */
export async function pushToEndpoint(endpoint: string, msg: PushMsg): Promise<number> {
  try { return await send((await all()).filter((r) => r.id === pushId(endpoint)), msg); } catch { return 0; }
}
