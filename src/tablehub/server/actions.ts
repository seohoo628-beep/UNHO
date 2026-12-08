"use server";

import { cookies } from "next/headers";
import { createHash, randomUUID } from "crypto";
import { getAppUserOrNull } from "@/lib/auth";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { getAnthropic, getAnthropicKey, createMessageWithFallback, friendlyAiError } from "@/lib/anthropic";
import { sendSmsCore, smsConfig } from "@/lib/sms";
import type { AnyRecord, Attendance, Kind, Mode, Role, StoreId, StoreSettings, Staff } from "../lib/types";
import { STORE_IDS } from "../lib/stores";
import { distanceM, makeQrToken, verifyQrToken } from "../lib/geo";
import { todayKst, addDays } from "../lib/finance";
import { buildMorningReport } from "./jobs";
import { fromRow, loadAll, loadKinds, toRow, type Row } from "./db";

type Res<T = unknown> = { ok: true; data: T } | { ok: false; error: string };
const fail = (e: unknown): { ok: false; error: string } => ({ ok: false, error: (e as { message?: string })?.message ?? String(e) });

// 민감 기록(직원 급여·서류)은 마스터에게만 내려보낸다.
const MASTER_ONLY: Kind[] = ["staff"];

interface Who { mode: Mode; role: Role; name: string }
async function who(): Promise<Who> {
  const user = await getAppUserOrNull().catch(() => null);
  if (user && user.role === "owner") return { mode: "live", role: "master", name: user.name ?? "대표" };
  if (user && user.role === "staff") return { mode: "live", role: "staff", name: user.name ?? "직원" };
  const code = process.env.STORE_ACCESS_CODE;
  if (code && cookies().get("store_ac")?.value === code) return { mode: "live", role: "staff", name: "매장 계정" };
  return { mode: "demo", role: "guest", name: "게스트" };
}
async function requireLive(master = false): Promise<Who> {
  const w = await who();
  if (w.mode !== "live") throw new Error("체험 모드에서는 저장되지 않습니다. 로그인 후 이용해 주세요.");
  if (master && w.role !== "master") throw new Error("마스터(대표) 전용 기능입니다.");
  return w;
}

export interface Bootstrap { mode: Mode; role: Role; name: string; records: AnyRecord[]; dbReady: boolean; ai: boolean; sms: boolean; error?: string }

export async function thBootstrap(): Promise<Bootstrap> {
  const w = await who();
  if (w.mode === "demo") return { ...w, records: [], dbReady: true, ai: false, sms: false };
  let ai = false, sms = false;
  try { ai = !!(await getAnthropicKey()); } catch { /* 키 없음 */ }
  try { const c = await smsConfig(); sms = !!(c.key && c.secret && c.from); } catch { /* 설정 없음 */ }
  try {
    const records = await loadAll(w.role === "master" ? [] : MASTER_ONLY);
    return { ...w, records, dbReady: true, ai, sms };
  } catch (e) {
    const msg = (e as Error).message || "";
    return { ...w, records: [], dbReady: !/th_records|schema cache|does not exist/i.test(msg), ai, sms, error: msg };
  }
}

function checkRecord(r: AnyRecord, w: Who) {
  if (!r?.id || !r.kind) throw new Error("기록 형식이 올바르지 않습니다.");
  if (!STORE_IDS.includes(r.storeId)) throw new Error("매장을 선택해 주세요.");
  if ((MASTER_ONLY.includes(r.kind) || r.kind === "settings") && w.role !== "master") throw new Error("마스터(대표) 전용 기록입니다.");
  if (r.kind === "attendance" && w.role !== "master") throw new Error("근태 기록은 출퇴근 버튼으로만 남길 수 있습니다.");
}

export async function thSave(records: AnyRecord[]): Promise<Res<number>> {
  try {
    const w = await requireLive();
    records.forEach((r) => checkRecord(r, w));
    const svc = createSupabaseServiceClient();
    for (let i = 0; i < records.length; i += 500) {
      const { error } = await svc.from("th_records").upsert(records.slice(i, i + 500).map((r) => toRow(r, w.name)), { onConflict: "id" });
      if (error) throw new Error(error.message);
    }
    return { ok: true, data: records.length };
  } catch (e) { return fail(e); }
}

export async function thRemove(ids: string[]): Promise<Res<number>> {
  try {
    const w = await requireLive();
    const svc = createSupabaseServiceClient();
    const { data: rows } = await svc.from("th_records").select("id,kind").in("id", ids);
    if ((rows ?? []).some((r) => MASTER_ONLY.includes(r.kind as Kind) || r.kind === "attendance" || r.kind === "settings") && w.role !== "master") throw new Error("마스터(대표)만 삭제할 수 있는 기록입니다.");
    const { error } = await svc.from("th_records").delete().in("id", ids);
    if (error) throw new Error(error.message);
    return { ok: true, data: ids.length };
  } catch (e) { return fail(e); }
}

/** 가져오기 저장. 이미 있는 중복 키는 건너뛰고, 실제 저장된 기록만 돌려준다. */
export async function thImport(batch: AnyRecord, records: AnyRecord[]): Promise<Res<{ saved: AnyRecord[]; skipped: number }>> {
  try {
    const w = await requireLive();
    records.forEach((r) => checkRecord(r, w));
    const svc = createSupabaseServiceClient();
    const keys = records.map((r) => r.dedupKey).filter((k): k is string => !!k);
    const have = new Set<string>();
    for (let i = 0; i < keys.length; i += 300) {
      const { data, error } = await svc.from("th_records").select("dedup_key").in("dedup_key", keys.slice(i, i + 300));
      if (error) throw new Error(error.message);
      (data ?? []).forEach((d) => d.dedup_key && have.add(d.dedup_key));
    }
    const fresh = records.filter((r) => !r.dedupKey || !have.has(r.dedupKey));
    for (let i = 0; i < fresh.length; i += 500) {
      const { error } = await svc.from("th_records").insert(fresh.slice(i, i + 500).map((r) => toRow(r, w.name)));
      if (error) throw new Error(error.message);
    }
    const main = (list: AnyRecord[]) => list.filter((r) => r.kind !== "menusale" || (batch as { target?: string }).target === "menusale").length;
    const b = { ...batch, count: main(fresh), skipped: main(records) - main(fresh) } as AnyRecord;
    const { error } = await svc.from("th_records").insert(toRow(b, w.name));
    if (error) throw new Error(error.message);
    return { ok: true, data: { saved: [...fresh, b], skipped: records.length - fresh.length } };
  } catch (e) { return fail(e); }
}

/** 가져오기 되돌리기: 그 가져오기로 들어온 기록만 지운다. */
export async function thUndoBatch(batchId: string): Promise<Res<number>> {
  try {
    await requireLive();
    const svc = createSupabaseServiceClient();
    const { data, error } = await svc.from("th_records").delete().eq("batch_id", batchId).neq("kind", "batch").select("id");
    if (error) throw new Error(error.message);
    const { data: b } = await svc.from("th_records").select("*").eq("id", batchId).maybeSingle();
    if (b) await svc.from("th_records").update({ data: { ...(b as Row).data, undone: true } }).eq("id", batchId);
    return { ok: true, data: data?.length ?? 0 };
  } catch (e) { return fail(e); }
}

// ── 사진(증빙) ─ 본문 목록과 분리해 필요할 때만 읽는다 ──────────────
export async function thSavePhoto(storeId: StoreId, dataUrl: string): Promise<Res<string>> {
  try {
    const w = await requireLive();
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(dataUrl) || dataUrl.length > 600_000) throw new Error("사진 형식 또는 크기가 맞지 않습니다.");
    const id = `photo-${randomUUID()}`;
    const svc = createSupabaseServiceClient();
    const { error } = await svc.from("th_records").insert({ id, kind: "photo", store_id: storeId, data: { dataUrl }, created_by: w.name });
    if (error) throw new Error(error.message);
    return { ok: true, data: id };
  } catch (e) { return fail(e); }
}
export async function thGetPhoto(id: string): Promise<Res<string>> {
  try {
    await requireLive();
    const svc = createSupabaseServiceClient();
    const { data } = await svc.from("th_records").select("data").eq("id", id).eq("kind", "photo").maybeSingle();
    const url = (data?.data as { dataUrl?: string } | undefined)?.dataUrl;
    if (!url) throw new Error("사진을 찾지 못했습니다.");
    return { ok: true, data: url };
  } catch (e) { return fail(e); }
}

// ── AI ─────────────────────────────────────────────────────
async function askJson<T>(system: string, content: unknown[], maxTokens = 2000): Promise<T> {
  const anthropic = await getAnthropic();
  const { msg } = await createMessageWithFallback(anthropic, { max_tokens: maxTokens, system, messages: [{ role: "user", content: content as never }] });
  const text = msg.content.map((c) => (c.type === "text" ? c.text : "")).join("");
  const m = text.match(/[\[{][\s\S]*[\]}]/);
  if (!m) throw new Error("AI 응답을 읽지 못했습니다. 다시 시도해 주세요.");
  return JSON.parse(m[0]) as T;
}

export interface ReceiptRead { vendor: string; date: string; total: number; supply: number; vat: number; items: { name: string; qty: number; unit: string; unitPrice: number; amount: number }[]; unsure: string[] }
/** 영수증·거래명세서 사진을 읽는다. 확실하지 않은 칸은 unsure에 필드명을 담는다. */
export async function thReadReceipt(dataUrl: string): Promise<Res<ReceiptRead>> {
  try {
    await requireLive();
    const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
    if (!m) throw new Error("JPG·PNG 사진만 읽을 수 있습니다.");
    const data = await askJson<ReceiptRead>(
      "한국 식당의 매입 영수증·거래명세서를 읽어 JSON만 출력한다. 보이지 않는 값은 지어내지 말고 빈 문자열이나 0으로 둔다.",
      [{ type: "image", source: { type: "base64", media_type: m[1], data: m[2] } },
       { type: "text", text: '형식: {"vendor":"거래처명","date":"YYYY-MM-DD","total":합계,"supply":공급가,"vat":세액,"items":[{"name":"품목","qty":수량,"unit":"단위","unitPrice":단가,"amount":금액}],"unsure":["흐리거나 추정한 필드명"]} 금액은 원 단위 정수.' }]);
    return { ok: true, data: { vendor: data.vendor || "", date: data.date || "", total: Number(data.total) || 0, supply: Number(data.supply) || 0, vat: Number(data.vat) || 0, items: Array.isArray(data.items) ? data.items : [], unsure: Array.isArray(data.unsure) ? data.unsure : [] } };
  } catch (e) { return { ok: false, error: friendlyAiError(e) }; }
}

export async function thAiText(task: "resv" | "tx" | "reply" | "content", input: string, ctx: string): Promise<Res<unknown>> {
  try {
    await requireLive();
    if (!input.trim()) throw new Error("내용을 입력해 주세요.");
    if (input.length > 12000) throw new Error("내용이 너무 깁니다. 나눠서 넣어 주세요.");
    const year = todayKst().slice(0, 4);
    if (task === "resv") return { ok: true, data: await askJson("예약 알림 문구에서 예약을 추출해 JSON 배열만 출력한다. 문구에 없는 값은 빈 문자열로 둔다.", [{ type: "text", text: `연도가 없으면 ${year}년. 형식: [{"name":"","phone":"숫자만","date":"YYYY-MM-DD","time":"HH:mm","party":0,"channel":"캐치테이블|네이버|전화|기타","request":"","resvNo":""}]\n\n${input}` }]) };
    if (task === "tx") return { ok: true, data: await askJson("카드 승인·입출금·배달앱 알림 문구에서 거래를 추출해 JSON 배열만 출력한다. 문구에 없는 값은 지어내지 않는다.", [{ type: "text", text: `연도가 없으면 ${year}년. 형식: [{"date":"YYYY-MM-DD","time":"HH:mm","amount":0,"type":"매출|지출","vendor":"","pay":"카드|계좌|현금|기타","memo":""}]\n\n${input}` }]) };
    if (task === "reply") return { ok: true, data: await askJson("식당 리뷰에 사장님 답글 초안을 쓴다. 정중하고 담백하게, 3문장 이내. 사실로 확인되지 않은 보상·약속은 쓰지 않는다. JSON만 출력.", [{ type: "text", text: `매장: ${ctx}\n형식: {"reply":""}\n\n리뷰: ${input}` }], 600) };
    return { ok: true, data: await askJson("식당 SNS 게시글 초안을 쓴다. 과장된 효능·순위 표현과 확인되지 않은 사실은 쓰지 않는다. JSON만 출력.", [{ type: "text", text: `${ctx}\n형식: {"title":"","body":"","hashtags":""}\n\n소재: ${input}` }], 900) };
  } catch (e) { return { ok: false, error: friendlyAiError(e) }; }
}

// ── 근태 ───────────────────────────────────────────────────
function qrSecret(): string {
  const base = process.env.TH_QR_SECRET || process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!base) throw new Error("서버 비밀값이 설정되지 않았습니다.");
  return createHash("sha256").update(`th-qr:${base}`).digest("hex");
}

/** 매장 기기에 띄울 출근 QR 토큰(30초마다 바뀜). */
export async function thQrToken(storeId: StoreId): Promise<Res<{ token: string; ttl: number }>> {
  try {
    await requireLive();
    if (!STORE_IDS.includes(storeId)) throw new Error("매장을 선택해 주세요.");
    const now = Date.now();
    return { ok: true, data: { token: makeQrToken(qrSecret(), storeId, now), ttl: 30 - (Math.floor(now / 1000) % 30) } };
  } catch (e) { return fail(e); }
}

export interface PunchInput { storeId: StoreId; action: "in" | "out"; lat?: number; lng?: number; accuracy?: number; qr?: string }
/** 출퇴근 기록. 시간은 서버 시각. GPS 반경과 QR을 각각 판정해 검증 수준을 남긴다. 좌표 원본은 저장하지 않는다. */
export async function thPunch(i: PunchInput): Promise<Res<Attendance>> {
  try {
    const w = await requireLive();
    if (!STORE_IDS.includes(i.storeId)) throw new Error("근무 매장을 선택해 주세요.");
    const svc = createSupabaseServiceClient();
    const recs = await loadKinds(["settings", "staff"]);
    const st = recs.find((r) => r.kind === "settings" && r.storeId === i.storeId) as StoreSettings | undefined;
    const staff = recs.find((r) => r.kind === "staff" && r.storeId === i.storeId && (r as Staff).name === w.name) as Staff | undefined;
    let gpsOk = false, dist: number | undefined;
    if (st?.lat != null && st?.lng != null && i.lat != null && i.lng != null) {
      dist = distanceM(st.lat, st.lng, i.lat, i.lng);
      gpsOk = dist <= (st.radiusM || 100) + Math.min(i.accuracy ?? 0, 50);
    }
    const qrOk = !!i.qr && verifyQrToken(qrSecret(), i.storeId, i.qr);
    if (i.qr && !qrOk) throw new Error("QR이 만료됐거나 다른 매장의 QR입니다. 매장 화면의 QR을 다시 찍어 주세요.");
    if (!gpsOk && !qrOk) throw new Error(st?.lat == null ? "매장 좌표가 설정되지 않았습니다. 매장 QR로 출근하거나 대표에게 좌표 설정을 요청해 주세요." : `매장 반경 밖입니다${dist != null ? ` (약 ${dist}m)` : ""}. 매장에서 다시 시도해 주세요.`);
    const verify: Attendance["verify"] = (st?.qrRequired ? qrOk && (gpsOk || st.lat == null) : gpsOk || qrOk) ? "검증됨" : "부분 검증";
    const date = todayKst();
    const staffId = staff?.id ?? `user-${w.name}`;
    const now = new Date().toISOString();
    // 퇴근은 오늘 또는 어제 출근 기록(자정 넘김)에 붙인다.
    const { data: open } = await svc.from("th_records").select("*").eq("kind", "attendance").eq("store_id", i.storeId).gte("rec_date", addDays(date, -1)).order("created_at", { ascending: false });
    const mine = ((open ?? []) as Row[]).map(fromRow).filter((r) => (r as Attendance).staffId === staffId) as Attendance[];
    if (i.action === "in") {
      if (mine.some((r) => r.date === date && !r.outAt)) throw new Error("이미 출근 기록이 있습니다.");
      const rec: Attendance = { id: `att-${randomUUID()}`, kind: "attendance", storeId: i.storeId, staffId, staffName: w.name, date, inAt: now, verify, gpsOk, qrOk, distanceM: dist };
      const { error } = await svc.from("th_records").insert(toRow(rec, w.name));
      if (error) throw new Error(error.message);
      return { ok: true, data: rec };
    }
    const target = mine.find((r) => !r.outAt);
    if (!target) throw new Error("출근 기록이 없습니다. 출근한 매장에서 퇴근해 주세요.");
    const rec: Attendance = { ...target, outAt: now, verify: target.verify === "검증됨" && verify === "검증됨" ? "검증됨" : "부분 검증" };
    const { error } = await svc.from("th_records").update(toRow(rec, w.name)).eq("id", rec.id);
    if (error) throw new Error(error.message);
    return { ok: true, data: rec };
  } catch (e) { return fail(e); }
}

// ── 알림 ───────────────────────────────────────────────────
export async function thSendReportTest(): Promise<Res<string>> {
  try {
    await requireLive(true);
    const { text, phones } = await buildMorningReport();
    if (!phones.length) throw new Error("설정에 아침 리포트 수신 번호를 먼저 입력해 주세요.");
    const r = await sendSmsCore(phones, text);
    if (!r.ok) throw new Error(r.error ?? "발송 실패");
    return { ok: true, data: `${r.sent ?? phones.length}건 발송 접수` };
  } catch (e) { return fail(e); }
}
