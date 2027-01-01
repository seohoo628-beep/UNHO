// 포스 연동 키와 수신 저장(서버 전용). 키는 해시만 보관하고 원문은 발급 때 한 번만 보여 준다.
import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { normalizePosSales, POS_MAX, type PosSaleIn } from "../lib/pos";
import { normalizePosMonths } from "../lib/posMonth";
import { normalizePosSyncDaily, normalizePosSyncHourly, normalizePosSyncMenu, posSyncMenuClearDates, posSyncMenuPrefix, POS_SYNC_MENU_MAX_DATES } from "../lib/posSync";
import { matchSyncToken, parsePosKeyStoreId } from "../lib/posSyncAuth";
import { toRow } from "./db";
import type { StoreId } from "../lib/types";

export interface PosKeyData { hash: string; hint: string; issuedAt: string; issuedBy: string; lastAt?: string; lastCount?: number; total?: number; vendor?: string; lastFormat?: "json" | "csv"; lastErrors?: string[] }
const keyId = (storeId: StoreId) => `poskey-${storeId}`;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export async function posKeyRow(storeId: StoreId): Promise<PosKeyData | null> {
  const svc = createSupabaseServiceClient();
  const { data } = await svc.from("th_records").select("data").eq("id", keyId(storeId)).eq("kind", "poskey").maybeSingle();
  return (data?.data as PosKeyData | undefined) ?? null;
}

/** 새 키 발급. 기존 키는 즉시 못 쓰게 된다. */
export async function issuePosKey(storeId: StoreId, by: string): Promise<string> {
  const key = `thp_${storeId}_${randomBytes(24).toString("base64url")}`;
  const data: PosKeyData = { hash: sha(key), hint: key.slice(-4), issuedAt: new Date().toISOString(), issuedBy: by };
  const svc = createSupabaseServiceClient();
  const { error } = await svc.from("th_records").upsert({ id: keyId(storeId), kind: "poskey", store_id: storeId, data, created_by: by, updated_at: data.issuedAt }, { onConflict: "id" });
  if (error) throw new Error(error.message);
  return key;
}

export async function revokePosKey(storeId: StoreId): Promise<void> {
  const svc = createSupabaseServiceClient();
  const { error } = await svc.from("th_records").delete().eq("id", keyId(storeId)).eq("kind", "poskey");
  if (error) throw new Error(error.message);
}

/** 연동 키(thp_<매장>_...)로 매장을 찾는다. 키 안의 매장 표시는 조회용일 뿐이고, 해시가 맞아야 통과한다. */
export async function storeOfPosKey(key: string): Promise<StoreId | null> {
  const storeId = parsePosKeyStoreId(key);
  if (!storeId) return null;
  const row = await posKeyRow(storeId).catch(() => null);
  if (!row) return null;
  const a = Buffer.from(sha(key)), b = Buffer.from(row.hash);
  return a.length === b.length && timingSafeEqual(a, b) ? storeId : null;
}

export async function receivePosSales(storeId: StoreId, sales: PosSaleIn[], meta: { vendor?: string; format?: "json" | "csv" } = {}): Promise<{ saved: number; canceled: number; menus: number; errors: string[] }> {
  if (sales.length > POS_MAX) throw new Error(`한 번에 ${POS_MAX}건까지 보낼 수 있습니다.`);
  const n = normalizePosSales(storeId, sales);
  const svc = createSupabaseServiceClient();
  // 다시 보낸 영수증·취소 영수증의 메뉴 줄은 지우고 새로 쓴다.
  for (const prefix of n.menuPrefixes) {
    const { error } = await svc.from("th_records").delete().eq("kind", "menusale").eq("store_id", storeId).like("id", `${prefix}%`);
    if (error) throw new Error(error.message);
  }
  if (n.cancelIds.length) {
    const { error } = await svc.from("th_records").delete().eq("kind", "tx").eq("store_id", storeId).in("id", n.cancelIds);
    if (error) throw new Error(error.message);
  }
  const rows = [...n.txs, ...n.menus].map((r) => toRow(r, "포스 연동"));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await svc.from("th_records").upsert(rows.slice(i, i + 500), { onConflict: "id" });
    if (error) throw new Error(error.message);
  }
  const row = await posKeyRow(storeId);
  if (row) {
    const now = new Date().toISOString();
    await svc.from("th_records").update({ data: { ...row, lastAt: now, lastCount: n.txs.length, total: (row.total ?? 0) + n.txs.length, vendor: meta.vendor ?? row.vendor, lastFormat: meta.format ?? "json", lastErrors: n.errors.slice(0, 5) }, updated_at: now }).eq("id", keyId(storeId)).eq("kind", "poskey");
  }
  return { saved: n.txs.length, canceled: n.cancelIds.length, menus: n.menus.length, errors: n.errors };
}

/** POS 월별 종합(FirstPOS '월별종합') 수신. 달·매장마다 id 가 고정이라 다시 보내면 그 달을 덮어쓴다. 일별 매출(tx)과는 섞지 않는다. */
export async function receivePosMonthly(storeId: StoreId, list: unknown[], meta: { vendor?: string } = {}): Promise<{ saved: number; errors: string[] }> {
  const { records, errors } = normalizePosMonths(storeId, list);
  if (!records.length) return { saved: 0, errors };
  const svc = createSupabaseServiceClient();
  const rows = records.map((r) => toRow(r, "포스 월별"));
  const { error } = await svc.from("th_records").upsert(rows, { onConflict: "id" });
  if (error) throw new Error(error.message);
  const row = await posKeyRow(storeId);
  if (row) {
    const now = new Date().toISOString();
    await svc.from("th_records").update({ data: { ...row, lastAt: now, lastCount: records.length, total: (row.total ?? 0) + records.length, vendor: meta.vendor ?? row.vendor, lastFormat: "json", lastErrors: errors.slice(0, 5) }, updated_at: now }).eq("id", keyId(storeId)).eq("kind", "poskey");
  }
  return { saved: records.length, errors };
}

/** 자동 동기화 토큰 확인: 환경변수 토큰(매장별) → 없으면 설정 화면에서 발급한 매장 연동 키(thp_...). */
export async function storeOfSyncToken(token: string): Promise<{ storeId: StoreId; via: "env" | "poskey" } | null> {
  const envHit = matchSyncToken(token);
  if (envHit) return { storeId: envHit.storeId, via: "env" };
  const storeId = await storeOfPosKey(token).catch(() => null);
  return storeId ? { storeId, via: "poskey" } : null;
}

/** 연결 키의 최근 수신 기록을 갱신한다(키가 없는 환경변수 토큰이면 조용히 넘어간다). */
async function touchPosKey(storeId: StoreId, meta: { count: number; vendor: string; errors: string[] }): Promise<void> {
  const row = await posKeyRow(storeId);
  if (!row) return;
  const now = new Date().toISOString();
  const svc = createSupabaseServiceClient();
  await svc.from("th_records").update({ data: { ...row, lastAt: now, lastCount: meta.count, total: (row.total ?? 0) + meta.count, vendor: meta.vendor, lastFormat: "json", lastErrors: meta.errors.slice(0, 5) }, updated_at: now }).eq("id", keyId(storeId)).eq("kind", "poskey");
}

/** POS 일별 매출(FirstPOS 자동 동기화 mode: daily) 수신. 날짜·매장마다 id 가 고정이라 다시 보내면 그 날을 덮어쓴다. */
export async function receivePosSyncDaily(storeId: StoreId, list: unknown[]): Promise<{ saved: number; failed: number; errors: string[]; warnings: string[] }> {
  const n = normalizePosSyncDaily(storeId, list);
  if (!n.txs.length) return { saved: 0, failed: n.errors.length, errors: n.errors, warnings: n.warnings };
  const svc = createSupabaseServiceClient();
  const rows = n.txs.map((r) => toRow(r, "FirstPOS 자동연동"));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await svc.from("th_records").upsert(rows.slice(i, i + 500), { onConflict: "id" });
    if (error) throw new Error(error.message);
  }
  await touchPosKey(storeId, { count: n.txs.length, vendor: "firstpos", errors: n.errors });
  return { saved: n.txs.length, failed: n.errors.length, errors: n.errors, warnings: n.warnings };
}

/** POS 메뉴별 판매(FirstPOS 자동 동기화 mode: menu) 수신. 보낸 날짜들의 기존 메뉴 줄을 지우고 새로 쓴다.
 * clearDates(선택)는 records 에 없는 날짜까지 지운다 — 그날 매출이 0이면 보낼 줄이 없어 옛 기록이 남기 때문. */
export async function receivePosSyncMenu(storeId: StoreId, list: unknown[], clearDates: string[] = []): Promise<{ saved: number; failed: number; errors: string[] }> {
  const n = normalizePosSyncMenu(storeId, list);
  const dates = posSyncMenuClearDates(n.dates, clearDates.slice(0, POS_SYNC_MENU_MAX_DATES));
  if (!n.menus.length && !dates.length) return { saved: 0, failed: n.errors.length, errors: n.errors };
  const svc = createSupabaseServiceClient();
  for (const date of dates) {
    const { error } = await svc.from("th_records").delete().eq("kind", "menusale").eq("store_id", storeId).like("id", `${posSyncMenuPrefix(storeId, date)}%`);
    if (error) throw new Error(error.message);
  }
  if (!n.menus.length) {
    await touchPosKey(storeId, { count: 0, vendor: "firstpos", errors: n.errors });
    return { saved: 0, failed: n.errors.length, errors: n.errors };
  }
  const rows = n.menus.map((r) => toRow(r, "FirstPOS 자동연동"));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await svc.from("th_records").upsert(rows.slice(i, i + 500), { onConflict: "id" });
    if (error) throw new Error(error.message);
  }
  await touchPosKey(storeId, { count: n.menus.length, vendor: "firstpos", errors: n.errors });
  return { saved: n.menus.length, failed: n.errors.length, errors: n.errors };
}

/** POS 시간대별 매출(FirstPOS 자동 동기화 mode: hourly → poshourly) 수신. 날짜·시간마다 id 가 고정이라 다시 보내면 그 시간대를 덮어쓴다. */
export async function receivePosSyncHourly(storeId: StoreId, list: unknown[]): Promise<{ saved: number; failed: number; errors: string[] }> {
  const n = normalizePosSyncHourly(storeId, list);
  if (!n.rows.length) return { saved: 0, failed: n.errors.length, errors: n.errors };
  const svc = createSupabaseServiceClient();
  const rows = n.rows.map((r) => toRow(r, "FirstPOS 자동연동"));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await svc.from("th_records").upsert(rows.slice(i, i + 500), { onConflict: "id" });
    if (error) throw new Error(error.message);
  }
  await touchPosKey(storeId, { count: n.rows.length, vendor: "firstpos", errors: n.errors });
  return { saved: n.rows.length, failed: n.errors.length, errors: n.errors };
}
