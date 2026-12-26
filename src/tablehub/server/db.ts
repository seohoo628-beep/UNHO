// th_records 읽기·쓰기(서버 전용).
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import type { AnyRecord, Kind } from "../lib/types";

export interface Row { id: string; kind: string; store_id: string; data: Record<string, unknown>; dedup_key: string | null; batch_id: string | null; rec_date: string | null; created_by: string | null; created_at: string }

export function toRow(r: AnyRecord, by: string | null): Omit<Row, "created_at"> & { updated_at: string } {
  const { id, kind, storeId, dedupKey, batchId, createdAt: _c, createdBy: _b, ...data } = r as AnyRecord & Record<string, unknown>;
  const date = typeof (data as { date?: unknown }).date === "string" && /^\d{4}-\d{2}-\d{2}$/.test((data as { date: string }).date) ? (data as { date: string }).date : null;
  return { id, kind, store_id: storeId, data, dedup_key: dedupKey ?? null, batch_id: batchId ?? null, rec_date: date, created_by: by, updated_at: new Date().toISOString() };
}

export function fromRow(row: Row): AnyRecord {
  return { ...(row.data as object), id: row.id, kind: row.kind as Kind, storeId: row.store_id, dedupKey: row.dedup_key, batchId: row.batch_id, createdAt: row.created_at, createdBy: row.created_by } as AnyRecord;
}

// 날짜(rec_date)가 있는 기록은 최근 400일만 화면에 싣는다. 날짜가 없는 기록(설정·식자재 등)은 전부 싣는다.

export async function loadAll(exclude: Kind[] = []): Promise<AnyRecord[]> {
  const svc = createSupabaseServiceClient();
  const since = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
  const out: AnyRecord[] = [];
  for (let from = 0; ; from += 1000) {
    // audit(수정·삭제 감사 로그)·qrcard(매장 고정 QR 토큰)·invite(지점 초대 토큰)는 화면 본문에 싣지 않는다(전용 함수로만 읽는다).
    let q = svc.from("th_records").select("*").not("kind", "in", "(photo,member,push,notice,poskey,audit,qrcard,invite)").order("created_at", { ascending: true }).range(from, from + 999);
    if (exclude.length) q = q.not("kind", "in", `(${exclude.join(",")})`);
    q = q.or(`rec_date.is.null,rec_date.gte.${since}`);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    out.push(...(data as Row[]).map(fromRow));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function loadKinds(kinds: Kind[], sinceDate?: string): Promise<AnyRecord[]> {
  const svc = createSupabaseServiceClient();
  const out: AnyRecord[] = [];
  for (let from = 0; ; from += 1000) {
    let q = svc.from("th_records").select("*").in("kind", kinds).range(from, from + 999);
    if (sinceDate) q = q.or(`rec_date.is.null,rec_date.gte.${sinceDate}`);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    out.push(...(data as Row[]).map(fromRow));
    if (!data || data.length < 1000) break;
  }
  return out;
}
