"use server";

import { createHash, randomBytes, randomUUID } from "crypto";
import { getAppUserOrNull } from "@/lib/auth";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { getAnthropic, getAnthropicKey, createMessageWithFallback, friendlyAiError } from "@/lib/anthropic";
import { sendSmsCore, smsConfig } from "@/lib/sms";
import type { AlimtalkSettings, AnyRecord, Attendance, ComplianceRecord, FixedCost, GpsIssue, Kind, Member, Notice, NoticeSms, MemberRole, Mode, PosMonth, QrCard, Reservation, Role, Shift, StoreId, StoreSettings, Staff, Tx } from "../lib/types";
import { canOf, hiddenKindsFor } from "../lib/types";
import { emailTypo } from "../lib/validate";
import { RESV_TEMPLATE, STORE_IDS, defaultSettings, isCustomStoreId, storeDefFromSettings, storeName } from "../lib/stores";
import { isCardToken, makeCardToken, makeQrToken, verifyCardToken, verifyQrToken } from "../lib/geo";
import { punchVerdict, sanitizeGpsIssue, sanitizeGpsNote, validPoint } from "../lib/attendance";
import { coordsFromMapUrl } from "../lib/distance";
import { todayKst, addDays } from "../lib/finance";
import { normalizeSalesReceipt, type SalesReceiptRead } from "../lib/receiptSales";
import { bizCertProblems, expensePresetOf, formatBizNo, normalizeAccountType, normalizeBizCert, normalizeBizDate, settingsPatchFromFields, type BizCertCreateInput, type BizCertFields, type BizCertRead } from "../lib/bizcert";
import { BIZCERT_EMPTY_RESULT, bizCertOcrErrorMessage, parseBizCertDataUrl } from "../lib/bizcertOcr";
import { normalizePhotoIngredients, normalizePhotoReservations, normalizePhotoShifts, type PhotoKind } from "../lib/photoInput";
import { dedupKeyChunks } from "../lib/importer";
import { applyTxEdit, validateTxEdit, type TxEditInput } from "../lib/txEdit";
import { AUDIT_KIND, TX_DELETE_DENIED, canDeleteRecord, isChanged, summarizeRecord, toAuditRow, type AuditAction, type AuditEntry, type AuditLogItem } from "../lib/audit";
import { LEDGER_MSG, NEED_MSG, SYSTEM_KINDS, isLedgerKind, kindWriteError, needError, storeAccessError, visibleRecordsFor, type Need } from "../lib/tenant";
import type { BranchInvitePreview, BranchInviteRole, BranchInviteView } from "../lib/branchInvite";
import { acceptBranchInvite, createBranchInvite, listBranchInvites, previewBranchInvite, revokeBranchInvite } from "./branchInvite";
import { buildMorningReport } from "./jobs";
import { buildAlimtalkBriefing, buildAlimtalkMessage, normalizeAlimtalkSettings } from "../lib/alimtalk";
import { alimtalkConfigFromEnv, alimtalkMissingForLive, sendAlimtalkMessage } from "../lib/alimtalkAdapter";
import { fromRow, loadAll, loadKinds, toRow, type Row } from "./db";
import { checkPassword, clearSessionCookie, getMemberRow, hashPassword, memberIdOf, normEmail, setSessionCookie, toMember, who, type MemberData, type Who } from "./auth";
import { addNotice, listNotices, markNoticesRead, noticeForSave } from "./notice";
import { prefsOf, pushId, pushPublicKey, pushReady, pushRow, pushToEndpoint, pushToMasters, pushToStore, type PushData, type PushPrefs } from "./push";
import { issuePosKey, posKeyRow, revokePosKey } from "./pos";
import { cookies } from "next/headers";
import { SIGNUP_COOKIE, googleReady, readSignupToken } from "./google";

type Res<T = unknown> = { ok: true; data: T } | { ok: false; error: string; status?: number };
/** 권한 거절(403) — 장부는 대표(owner·master)만. 서버 액션 응답에 status:403 을 실어 보낸다. */
function forbidden(message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status: 403 });
}
const fail = (e: unknown): { ok: false; error: string; status?: number } => {
  const st = (e as { status?: number })?.status;
  return { ok: false, error: (e as { message?: string })?.message ?? String(e), ...(st ? { status: st } : {}) };
};

// 화면 저장 창구(thSave)로는 다룰 수 없는 기록 종류는 lib/tenant.ts 의 SYSTEM_KINDS 를 따른다.
// audit(수정·삭제 감사 로그)는 서버가 직접 남기기만 하고 화면 저장으로는 쓰지 못한다.
async function requireLive(need?: Need): Promise<Who> {
  const w = await who();
  if (w.mode !== "live") throw new Error("체험 모드에서는 저장되지 않습니다. 로그인 후 이용해 주세요.");
  const err = needError(w.role, need, w.ledger);
  // 장부(ledger)는 대표 또는 장부 권한을 받은 매니저만 — 403 Forbidden 상태를 붙여 돌려보낸다.
  if (err) throw need === "ledger" ? forbidden(err) : new Error(err);
  return w;
}
function needStore(w: Who, storeId: string) {
  const err = storeAccessError(w.stores, storeId);
  if (err) throw new Error(err);
}
/** 기록 종류별 쓰기 권한. 급여·근태 수정은 매니저 이상, 매장 설정은 대표 이상, 장부는 대표 또는 장부 권한을 받은 매니저. */
function needKind(w: Who, kind: string) {
  // 장부 기록(거래·고정비·가져오기 이력/양식·거래처·현금 시재·POS 매출 집계)은 대표 또는 장부 권한을 받은 매니저만 → 403 Forbidden.
  if (isLedgerKind(kind) && !canOf(w.role, w.ledger).ledger) throw forbidden(LEDGER_MSG);
  const err = kindWriteError(w.role, kind, w.ledger);
  if (err) throw new Error(err);
  // 아래 두 줄은 lib/tenant.ts kindWriteError 와 같은 규칙을 서버 경계에서 한 번 더 확인한다(기존 소스 감사 유지).
  const can = canOf(w.role);
  if ((kind === "staff" || kind === "shift") && !can.staff) throw new Error(NEED_MSG.staff);
  // 배달 정산(실입금·수수료)·메뉴 원가/마진·위생 서류는 민감한 재무·인사 정보라 직원(staff)은 읽지도 쓰지도 못한다(매니저 이상).
  if ((kind === "dlvsettle" || kind === "menucost" || kind === "compliance") && !can.staff) throw new Error(NEED_MSG.staff);
  // 아침 카톡 알림톡 브리핑 설정은 매니저 이상만 보고 바꾼다(직원·게스트 차단).
  if (kind === "alimtalk" && !can.staff) throw new Error(NEED_MSG.staff);
}


export interface Bootstrap { mode: Mode; role: Role; name: string; stores: StoreId[]; member: boolean; pending: number; ledger: boolean; records: AnyRecord[]; dbReady: boolean; ai: boolean; sms: boolean; error?: string }

export async function thBootstrap(): Promise<Bootstrap> {
  const w = await who();
  // ledger = 이 계정이 장부를 쓸 수 있는지(대표이거나, 대표가 장부 권한을 켜 준 매니저).
  const base = { mode: w.mode, role: w.role, name: w.name, stores: w.stores, member: !!w.memberId, pending: 0, ledger: canOf(w.role, w.ledger).ledger };
  if (w.mode === "demo") return { ...base, records: [], dbReady: true, ai: false, sms: false };
  let ai = false, sms = false;
  try { ai = !!(await getAnthropicKey()); } catch { /* 키 없음 */ }
  try { const c = await smsConfig(); sms = !!(c.key && c.secret && c.from); } catch { /* 설정 없음 */ }
  try {
    const canStaff = canOf(w.role).staff;
    // 직원·게스트에게는 직원 명부(급여·근로계약 조건·서명·급여명세서 교부 기록)·매니저 전용 기록을 내려 보내지 않는다(hiddenKindsFor).
    // 장부 기록은 대표 또는 장부 권한을 받은 매니저에게만 내려간다(hiddenKindsFor(role, ledgerGrant)).
    // 직원(staff) 역할에는 근태(attendance)도 본인 기록만 내려준다(타 직원·타 매장 조회 차단).
    const records = visibleRecordsFor({ role: w.role, stores: w.stores, name: w.name, memberId: w.memberId, ledger: w.ledger }, await loadAll(hiddenKindsFor(w.role, w.ledger)));
    let pending = 0;
    if (w.role === "master") {
      const { count } = await createSupabaseServiceClient().from("th_records").select("id", { count: "exact", head: true }).eq("kind", "member").eq("data->>status", "pending");
      pending = count ?? 0;
    }
    return { ...base, pending, records, dbReady: true, ai, sms };
  } catch (e) {
    const msg = (e as Error).message || "";
    return { ...base, records: [], dbReady: !/th_records|schema cache|does not exist/i.test(msg), ai, sms, error: msg };
  }
}

function checkRecord(r: AnyRecord, w: Who) {
  if (!r?.id || !r.kind) throw new Error("기록 형식이 올바르지 않습니다.");
  needStore(w, r.storeId);
  needKind(w, r.kind);
}
/** 같은 id의 기존 기록이 다른 종류·다른 매장이면 덮어쓰지 못하게 막고, 있던 기록을 돌려준다(수정 감사 로그용). */
async function guardExisting(records: AnyRecord[], w: Who): Promise<Map<string, AnyRecord>> {
  const svc = createSupabaseServiceClient();
  const kindOf = new Map(records.map((r) => [r.id, r.kind as string]));
  const ids = [...kindOf.keys()];
  const existing = new Map<string, AnyRecord>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error } = await svc.from("th_records").select("*").in("id", ids.slice(i, i + 300));
    if (error) throw new Error(error.message);
    for (const row of data ?? []) {
      if (row.kind !== kindOf.get(row.id)) throw new Error("이미 다른 종류로 저장된 기록입니다.");
      needStore(w, row.store_id);
      existing.set(row.id, fromRow(row as Row));
    }
  }
  return existing;
}

/** 수정·삭제 감사 로그(th_records kind=audit)를 남긴다. 실패해도 원래 저장·삭제를 막지 않게 호출부에서 삼킨다. */
async function writeAudit(entries: AuditEntry[]) {
  if (!entries.length) return;
  const rows = entries.map((e) => toAuditRow(`audit-${randomUUID()}`, e));
  const svc = createSupabaseServiceClient();
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await svc.from("th_records").insert(rows.slice(i, i + 500));
    if (error) throw new Error(error.message);
  }
}
/** 누가·언제·어느 매장·어느 기록을 수정/삭제했고, 그 전 내용과(수정이면) 바뀐 뒤 내용이 무엇인지. */
function auditEntryOf(w: Who, action: AuditAction, target: AnyRecord, next?: AnyRecord): AuditEntry {
  const nextSummary = action === "update" && next ? summarizeRecord(next) : undefined;
  return { who: w.name, whoId: w.memberId ?? null, whoRole: w.role, when: new Date().toISOString(), storeId: target.storeId, targetId: target.id, targetKind: target.kind, action, prevSummary: summarizeRecord(target), ...(nextSummary ? { nextSummary } : {}) };
}

/**
 * 알림함·기기 알림 같은 부가 작업이 저장 응답을 붙잡지 않게 시간을 제한한다.
 * (예: 푸시 구독 엔드포인트가 응답하지 않으면 web-push 가 오래 매달려 저장 버튼이 「반영 중…」에 갇혔다.)
 * 실패·지연은 무시하고 제한 시간이 지나면 저장은 성공으로 끝낸다.
 */
function settleWithin(p: Promise<unknown>, ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    p.catch(() => undefined).then(() => { clearTimeout(t); resolve(); });
  });
}

export async function thSave(records: AnyRecord[]): Promise<Res<number>> {
  try {
    const w = await requireLive();
    records.forEach((r) => checkRecord(r, w));
    const existing = await guardExisting(records, w);
    const svc = createSupabaseServiceClient();
    for (let i = 0; i < records.length; i += 500) {
      const { error } = await svc.from("th_records").upsert(records.slice(i, i + 500).map((r) => toRow(r, w.name)), { onConflict: "id" });
      if (error) throw new Error(error.message);
    }
    // 기존 기록을 실제로 바꾼 저장만 감사 로그에 남긴다(새 기록·내용이 같은 재저장은 남기지 않는다). 수정 전·후 요약을 함께 남긴다.
    const changed = records.filter((r) => { const prev = existing.get(r.id); return !!prev && isChanged(prev, r); });
    await writeAudit(changed.map((r) => auditEntryOf(w, "update", existing.get(r.id)!, r))).catch(() => undefined);
    // 저장은 이미 끝냈다. 알림함·푸시는 최대 4초만 기다리고, 실패하거나 늦어도 저장 성공을 뒤집지 않는다.
    if (w.role !== "master") await settleWithin(noticeForSave(records, w.name), 4000);
    return { ok: true, data: records.length };
  } catch (e) { return fail(e); }
}

export async function thRemove(ids: string[]): Promise<Res<number>> {
  try {
    const w = await requireLive();
    const svc = createSupabaseServiceClient();
    const { data: rows, error: readErr } = await svc.from("th_records").select("*").in("id", ids);
    if (readErr) throw new Error(readErr.message);
    for (const r of rows ?? []) {
      needStore(w, r.store_id);
      needKind(w, r.kind);
      // 일반 직원(staff)은 장부(tx) 삭제 불가 — 매니저·대표·마스터만 삭제할 수 있다.
      if (!canDeleteRecord(w.role, r.kind)) throw new Error(TX_DELETE_DENIED);
    }
    const prev = ((rows ?? []) as Row[]).map(fromRow);
    const { error } = await svc.from("th_records").delete().in("id", ids);
    if (error) throw new Error(error.message);
    await writeAudit(prev.map((r) => auditEntryOf(w, "delete", r))).catch(() => undefined);
    return { ok: true, data: ids.length };
  } catch (e) { return fail(e); }
}

/**
 * 장부(tx) 한 건 수정 — 장부 화면의 「수정」 모달에서 부른다.
 * 기존 권한 검사(매장 배정·needKind)는 그대로 두고, 직원(staff)도 금액 수정은 할 수 있다(삭제는 thRemove 가 막는다).
 * 바뀐 내용이 있을 때만 저장하고, 수정 전·후 요약을 감사 로그(th_records kind="audit")에 남긴다.
 */
export async function thUpdateTx(id: string, input: TxEditInput): Promise<Res<Tx>> {
  try {
    const w = await requireLive();
    if (!id) throw new Error("수정할 거래를 찾지 못했습니다.");
    const invalid = validateTxEdit(input);
    if (invalid) throw new Error(invalid);
    const svc = createSupabaseServiceClient();
    const { data: row, error: readErr } = await svc.from("th_records").select("*").eq("id", String(id)).maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!row || row.kind !== "tx") throw new Error("수정할 거래를 찾지 못했습니다. 이미 삭제된 기록일 수 있습니다.");
    needStore(w, row.store_id);
    needKind(w, "tx");
    const prev = fromRow(row as Row) as Tx;
    const next = applyTxEdit(prev, input);
    if (!isChanged(prev, next)) return { ok: true, data: prev };
    const r = toRow(next, w.name);
    const { error } = await svc.from("th_records").update({ data: r.data, rec_date: r.rec_date, updated_at: r.updated_at }).eq("id", next.id).eq("kind", "tx");
    if (error) throw new Error(error.message);
    await writeAudit([auditEntryOf(w, "update", prev, next)]).catch(() => undefined);
    return { ok: true, data: next };
  } catch (e) { return fail(e); }
}

/** 가져오기 저장. 이미 있는 중복 키는 건너뛰고, 실제 저장된 기록만 돌려준다. */
export async function thImport(batch: AnyRecord, records: AnyRecord[]): Promise<Res<{ saved: AnyRecord[]; skipped: number }>> {
  try {
    const w = await requireLive();
    records.forEach((r) => checkRecord(r, w));
    needStore(w, batch.storeId);
    if (batch.kind !== "batch") throw new Error("가져오기 이력 형식이 올바르지 않습니다.");
    await guardExisting([...records, batch], w);
    const svc = createSupabaseServiceClient();
    const keys = records.map((r) => r.dedupKey).filter((k): k is string => !!k);
    const have = new Set<string>();
    // 대량(1,000건+) 가져오기: 중복키 조회 URL이 길어지지 않게 100개씩 나눠 묻는다(키 300개면 인코딩 후 ~17KB).
    for (const chunk of dedupKeyChunks(keys)) {
      const { data, error } = await svc.from("th_records").select("dedup_key").eq("store_id", batch.storeId).in("dedup_key", chunk);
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
    if (w.role !== "master" && fresh.length) await addNotice(batch.storeId, "가져오기", `${w.name} 님이 파일에서 ${fresh.length}건을 가져왔습니다.`, w.name, "/tablehub/ledger", "entry");
    return { ok: true, data: { saved: [...fresh, b], skipped: records.length - fresh.length } };
  } catch (e) { return fail(e); }
}

/** 가져오기 되돌리기: 그 가져오기로 들어온 기록만 지운다. 되돌리기는 장부 삭제라 대표 권한만 할 수 있다(매니저·직원 403). */
export async function thUndoBatch(batchId: string): Promise<Res<number>> {
  try {
    const w = await requireLive();
    if (!canOf(w.role).ledger) throw forbidden(LEDGER_MSG);
    const svc = createSupabaseServiceClient();
    const { data: own } = await svc.from("th_records").select("*").eq("id", batchId).eq("kind", "batch").maybeSingle();
    if (!own) throw new Error("가져오기 이력을 찾지 못했습니다.");
    needStore(w, own.store_id);
    const { data, error } = await svc.from("th_records").delete().eq("store_id", own.store_id).eq("batch_id", batchId).neq("kind", "batch").select("*");
    if (error) throw new Error(error.message);
    const removed = (data ?? []) as Row[];
    if (removed.length) {
      const b = fromRow(own as Row) as AnyRecord & { fileName?: string };
      await writeAudit([{ who: w.name, whoId: w.memberId ?? null, whoRole: w.role, when: new Date().toISOString(), storeId: own.store_id, targetId: batchId, targetKind: "batch", action: "delete", prevSummary: `가져오기 되돌리기: 「${b.fileName ?? ""}」 ${removed.length}건 삭제` }]).catch(() => undefined);
    }
    const { data: b } = await svc.from("th_records").select("*").eq("id", batchId).maybeSingle();
    if (b) await svc.from("th_records").update({ data: { ...(b as Row).data, undone: true } }).eq("id", batchId);
    return { ok: true, data: removed.length };
  } catch (e) { return fail(e); }
}

/** 장부 수정·삭제 감사 로그(최근 순, 최대 300건). 대표 이상만 본다. */
export async function thAuditLog(limit = 100): Promise<Res<AuditLogItem[]>> {
  try {
    const w = await requireLive("settings");
    const { data, error } = await createSupabaseServiceClient().from("th_records").select("id,store_id,data,created_at").eq("kind", AUDIT_KIND).in("store_id", w.stores).order("created_at", { ascending: false }).limit(Math.min(300, Math.max(1, Math.floor(limit) || 100)));
    if (error) throw new Error(error.message);
    const items: AuditLogItem[] = ((data ?? []) as { id: string; store_id: string; data: Partial<AuditEntry>; created_at: string }[]).map((r) => ({
      id: r.id,
      at: r.created_at,
      who: r.data.who ?? "",
      whoId: r.data.whoId ?? null,
      whoRole: r.data.whoRole,
      when: r.data.when ?? r.created_at,
      storeId: r.store_id,
      targetId: r.data.targetId ?? "",
      targetKind: r.data.targetKind ?? "",
      action: r.data.action === "delete" ? "delete" : "update",
      prevSummary: r.data.prevSummary ?? "",
      ...(r.data.nextSummary ? { nextSummary: r.data.nextSummary } : {}),
    }));
    return { ok: true, data: items };
  } catch (e) { return fail(e); }
}

// ── 사진(증빙) ─ 본문 목록과 분리해 필요할 때만 읽는다 ──────────────
export async function thSavePhoto(storeId: StoreId, dataUrl: string): Promise<Res<string>> {
  try {
    const w = await requireLive();
    needStore(w, storeId);
    const pdf = /^data:application\/pdf;base64,/.test(dataUrl);
    if (!(pdf || /^data:image\/(jpeg|png|webp);base64,/.test(dataUrl)) || dataUrl.length > (pdf ? 4_000_000 : 600_000)) throw new Error("증빙 파일 형식 또는 크기가 맞지 않습니다(사진 또는 3MB 이하 PDF).");
    const id = `photo-${randomUUID()}`;
    const svc = createSupabaseServiceClient();
    const { error } = await svc.from("th_records").insert({ id, kind: "photo", store_id: storeId, data: { dataUrl }, created_by: w.name });
    if (error) throw new Error(error.message);
    return { ok: true, data: id };
  } catch (e) { return fail(e); }
}
export async function thGetPhoto(id: string): Promise<Res<string>> {
  try {
    const w = await requireLive();
    const svc = createSupabaseServiceClient();
    const { data } = await svc.from("th_records").select("data,store_id").eq("id", id).eq("kind", "photo").maybeSingle();
    if (data) needStore(w, data.store_id);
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
/** 영수증·거래명세서 사진을 읽는다(장부 입력용 — 대표 권한만). 확실하지 않은 칸은 unsure에 필드명을 담는다. */
export async function thReadReceipt(dataUrl: string): Promise<Res<ReceiptRead>> {
  try {
    await requireLive("ledger");
    const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,(.+)$/);
    if (!m) throw new Error("JPG·PNG 사진이나 PDF만 읽을 수 있습니다.");
    if (m[1] === "application/pdf" && m[2].length > 6_000_000) throw new Error("PDF가 너무 큽니다. 4MB 이하로 올려 주세요.");
    if (m[1] !== "application/pdf" && m[2].length > 8_000_000) throw new Error("사진이 너무 큽니다. 더 작은 사진으로 올려 주세요.");
    const file = m[1] === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: m[2] } }
      : { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } };
    const data = await askJson<ReceiptRead>(
      "한국 식당의 매입 영수증·거래명세서·세금계산서를 읽어 JSON만 출력한다. 여러 장이면 모든 장의 품목을 합친다. 보이지 않는 값은 지어내지 말고 빈 문자열이나 0으로 둔다.",
      [file,
       { type: "text", text: '형식: {"vendor":"거래처명","date":"YYYY-MM-DD","total":합계,"supply":공급가,"vat":세액,"items":[{"name":"품목","qty":수량,"unit":"단위","unitPrice":단가,"amount":금액}],"unsure":["흐리거나 추정한 필드명"]} 금액은 원 단위 정수.' }]);
    return { ok: true, data: { vendor: data.vendor || "", date: /^\d{4}-\d{2}-\d{2}$/.test(data.date || "") ? data.date : "", total: Number(data.total) || 0, supply: Number(data.supply) || 0, vat: Number(data.vat) || 0, items: Array.isArray(data.items) ? data.items.slice(0, 80) : [], unsure: Array.isArray(data.unsure) ? data.unsure : [] } };
  } catch (e) { const st = (e as { status?: number })?.status; return { ok: false, error: friendlyAiError(e), ...(st ? { status: st } : {}) }; }
}

// 매출 영수증 사진 프롬프트 — 대운목장&구도로통닭 포스 영수증(실물 사진·카톡 캡처)을 기준으로 적는다.
const SALES_RECEIPT_SYSTEM = [
  "한국 식당의 매출 영수증(포스 영수증)·일매출 정산서·마감표 사진을 읽어 JSON만 출력한다.",
  "대운목장&구도로통닭 포스 영수증은 이런 형식이다: [영수증]-고객용 / [매장명] 대운목장(주)주당의비결/715-87-03094 / [주소] 서울 강남구 논현로152길 7 (신사동) 1층 / [대표자] 최운호 [TEL] 02-6052-5424 / [매출일] 2026-09-28 20:39:30 / [영수증] 20260928-01-0011 / [테이블] 매장1-R12 / 상품명·단가·수량·금액 / 합계 금액 207,000 / 부가세 과세물품가액 188,181 / 부 가 세 18,819 / 받을 금액 207,000 / 받은 금액 207,000 / [현  금] 207,000 / *** 현금영수증(단순결제)[1] *** / 결제금액 : 207,000.",
  "규칙: 1) 사진 한 장에 영수증이 여러 장 찍혀 있으면 모든 영수증의 금액을 합산하고 count에 장수를 적는다. 2) total = 실제 받은 금액(받을 금액·결제금액, 할인 후 금액). 3) discount = 할인·쿠폰·에누리·D/C 합계, 없으면 0. 4) card = 카드·신용카드 결제 금액, cash = 현금 결제 금액([현금] 줄·현금영수증 발급 건), other = 계좌이체·간편결제·상품권·포인트 등 나머지. 5) 일매출 정산서·마감표면 카드·현금·할인 칸을 그대로 읽는다. 6) date = [매출일]·[결제일] 또는 정산서 날짜(YYYY-MM-DD). 연도가 없으면 unsure에 date를 적는다. 7) 상품명·메뉴·수량·단가는 쓰지 않는다. 보이지 않는 값은 지어내지 말고 0 또는 빈 문자열로 두며 unsure에 필드명을 적는다.",
].join(" ");
const SALES_RECEIPT_ASK = '형식: {"date":"YYYY-MM-DD","total":0,"card":0,"cash":0,"other":0,"discount":0,"count":1,"vendor":"","unsure":["흐리거나 추정한 필드명"]} 금액은 원 단위 정수.';

/** 매출 영수증·일매출 정산서 사진을 읽는다(장부 입력용 — 대표 권한만). 확실하지 않은 칸은 unsure에 필드명을 담는다. */
export async function thReadSalesReceipt(dataUrl: string): Promise<Res<SalesReceiptRead>> {
  try {
    await requireLive("ledger");
    const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,(.+)$/);
    if (!m) throw new Error("JPG·PNG 사진이나 PDF만 읽을 수 있습니다.");
    if (m[1] === "application/pdf" && m[2].length > 6_000_000) throw new Error("PDF가 너무 큽니다. 4MB 이하로 올려 주세요.");
    if (m[1] !== "application/pdf" && m[2].length > 8_000_000) throw new Error("사진이 너무 큽니다. 더 작은 사진으로 올려 주세요.");
    const file = m[1] === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: m[2] } }
      : { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } };
    const data = await askJson<unknown>(SALES_RECEIPT_SYSTEM, [file, { type: "text", text: SALES_RECEIPT_ASK }]);
    return { ok: true, data: normalizeSalesReceipt(data) };
  } catch (e) { const st = (e as { status?: number })?.status; return { ok: false, error: friendlyAiError(e), ...(st ? { status: st } : {}) }; }
}

// ── 사업자등록증으로 새 매장 등록 ─────────────────────────────────────
/** 사업자등록증 사진(data:image/...) 또는 PDF(data:application/pdf)에서 사업자 정보를 읽는다. 실패하면 수동 입력 폴백을 안내한다. */
export async function thReadBizCert(dataUrl: string): Promise<Res<BizCertRead>> {
  try {
    await requireLive("settings");
    const checked = parseBizCertDataUrl(dataUrl);
    if (!checked.ok) throw new Error(checked.error);
    const { mediaType, base64, isPdf } = checked.file;
    const file = isPdf
      ? { type: "document", source: { type: "base64", media_type: mediaType, data: base64 } }
      : { type: "image", source: { type: "base64", media_type: mediaType, data: base64 } };
    const data = await askJson<unknown>(
      "대한민국 사업자등록증(일반·간이과세자 포함) 사진·PDF에서 적힌 값을 그대로 읽어 JSON만 출력한다. 보이지 않거나 흐린 값은 지어내지 말고 빈 문자열로 두며, 흐리거나 짐작한 칸은 unsure에 필드명을 적는다.",
      [file, { type: "text", text: '형식: {"name":"상호명(법인명)","biz_no":"사업자등록번호","ceo":"대표자명","address":"사업장 주소","biz_type":"업태","biz_item":"종목","open_date":"개업일 YYYY-MM-DD","email":"전자세금계산서용 이메일(있으면)","unsure":["흐리거나 추정한 필드명"]}' }],
      1200,
    );
    const read = normalizeBizCert(data);
    if (!read.name && !read.bizNo) throw new Error(BIZCERT_EMPTY_RESULT);
    return { ok: true, data: read };
  } catch (e) {
    return { ok: false, error: bizCertOcrErrorMessage(e) };
  }
}

// ── 보건증·영업신고증·위생교육 수료증 사진 읽기(만료 관리) ──────────────
export interface ComplianceRead { docType: "보건증" | "영업신고증" | "위생교육" | ""; name: string; issuedDate: string; expiryDate: string; unsure: string[] }
/** 보건증·영업신고증·위생교육 수료증 사진·PDF에서 서류 종류와 발급일·만료일을 읽는다. 확실하지 않은 칸은 unsure에 담는다. */
export async function thReadComplianceDoc(dataUrl: string): Promise<Res<ComplianceRead>> {
  try {
    await requireLive("staff"); // 위생·보건 서류는 매니저 이상만 읽는다(직원·게스트 차단)
    const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,(.+)$/);
    if (!m) throw new Error("JPG·PNG 사진이나 PDF만 읽을 수 있습니다.");
    if (m[1] === "application/pdf" && m[2].length > 6_000_000) throw new Error("PDF가 너무 큽니다. 3MB 이하로 올려 주세요.");
    const file = m[1] === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: m[2] } }
      : { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } };
    const data = await askJson<Record<string, unknown>>(
      "대한민국 식당의 보건증(건강진단결과서)·영업신고증·식품위생교육 수료증 사진·PDF에서 적힌 값을 그대로 읽어 JSON만 출력한다. 보이지 않거나 흐린 값은 지어내지 말고 빈 문자열로 두며, 흐리거나 짐작한 칸은 unsure에 필드명을 적는다.",
      [file, { type: "text", text: '형식: {"docType":"보건증|영업신고증|위생교육","name":"성명 또는 상호","issuedDate":"발급일·수료일 YYYY-MM-DD","expiryDate":"만료일·유효기간 YYYY-MM-DD(서류에 적혀 있을 때만)","unsure":["흐리거나 추정한 필드명"]}' }],
      1000,
    );
    const pick = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : "");
    const rawType = String(data.docType ?? "");
    const docType = /보건|건강진단/.test(rawType) ? "보건증" : /영업\s*신고/.test(rawType) ? "영업신고증" : /위생\s*교육/.test(rawType) ? "위생교육" : "";
    return { ok: true, data: { docType, name: String(data.name ?? "").trim().slice(0, 40), issuedDate: pick(data.issuedDate), expiryDate: pick(data.expiryDate), unsure: Array.isArray(data.unsure) ? data.unsure.map(String) : [] } };
  } catch (e) {
    const msg = friendlyAiError(e);
    return { ok: false, error: /API 키가 설정되지|ANTHROPIC API 키/.test(msg) ? "AI 키가 없어 자동으로 읽지 못했습니다. 아래에서 직접 입력해 주세요." : msg };
  }
}

/** 사업자등록증 정보로 새 매장을 만든다. 만든 사람(대표 권한)의 계정 매장 목록에도 바로 붙는다. */
export async function thCreateStore(input: BizCertCreateInput): Promise<Res<{ storeId: StoreId; settings: StoreSettings; store: ReturnType<typeof storeDefFromSettings> }>> {
  try {
    const w = await requireLive("settings");
    const clean: BizCertFields = {
      name: String(input.name ?? "").trim().slice(0, 60),
      bizNo: formatBizNo(input.bizNo),
      ceo: String(input.ceo ?? "").trim().slice(0, 40),
      address: String(input.address ?? "").trim().slice(0, 200),
      bizType: String(input.bizType ?? "").trim().slice(0, 80),
      bizItem: String(input.bizItem ?? "").trim().slice(0, 80),
      openDate: normalizeBizDate(input.openDate),
    };
    const problems = bizCertProblems(clean);
    if (problems.length) throw new Error(problems.join(" "));
    const preset = expensePresetOf(clean.bizType, clean.bizItem);
    const categories = [...new Set((input.expenseCategories ?? []).map((x) => String(x).trim()).filter(Boolean))].slice(0, 20);
    if (!categories.length) categories.push(...preset.categories);
    const accountType = normalizeAccountType(input.accountType);
    const brandName = String(input.brandName ?? "").trim().slice(0, 60);
    const displayName = accountType === "franchise_hq" ? `${brandName || clean.name} 본사` : clean.name;

    const svc = createSupabaseServiceClient();
    const digits = clean.bizNo.replace(/\D/g, "");
    const { data: settingsRows } = await svc.from("th_records").select("store_id,data").eq("kind", "settings");
    const dup = ((settingsRows ?? []) as { store_id: string; data: Partial<StoreSettings> }[]).find((r) => typeof r.data?.bizNo === "string" && r.data.bizNo.replace(/\D/g, "") === digits);
    if (dup) throw new Error("이미 등록된 사업자등록번호입니다. 내 매장 목록에서 확인해 주세요.");

    const storeId = `store-${randomBytes(4).toString("hex")}` as StoreId;
    const settings: StoreSettings = {
      ...defaultSettings(storeId),
      ...settingsPatchFromFields(clean),
      id: `settings-${storeId}`, kind: "settings", storeId,
      storeName: displayName,
      accountType, brandName: brandName || (accountType === "franchise_hq" ? clean.name : undefined),
      expenseCategories: categories,
      categoryPreset: input.categoryPreset || preset.key,
      categoryPresetLabel: input.categoryPresetLabel || preset.label,
      customStore: true,
      onboardedAt: new Date().toISOString(),
    };
    const { error } = await svc.from("th_records").upsert(toRow(settings, w.name), { onConflict: "id" });
    if (error) throw new Error(error.message);
    // 매장 대표 계정은 새 매장을 자기 계정 배정에 바로 더한다(마스터는 설정 기록 기준으로 전체 매장을 본다).
    if (w.memberId && w.role !== "master") {
      const row = await getMemberRow(w.memberId);
      if (row) {
        const stores = [...new Set([...(row.data.stores ?? []), storeId])];
        await svc.from("th_records").update({ data: { ...row.data, stores }, updated_at: new Date().toISOString() }).eq("id", row.id);
      }
    }
    return { ok: true, data: { storeId, settings, store: storeDefFromSettings(settings) } };
  } catch (e) { return fail(e); }
}

// 사진·캡처 자동 입력 프롬프트 — 예약·고객 / 식자재·원가 / 근무 스케줄 3곳이 같은 인식 모듈(thReadPhoto)을 쓴다.
const PHOTO_SYSTEM: Record<PhotoKind, string> = {
  reservation: [
    "한국 식당의 예약 화면 사진·캡처(캐치테이블·네이버 예약·카카오톡·문자·메모장·달력)에서 예약을 모두 읽어 JSON만 출력한다.",
    "규칙: 1) 사진 한 장에 예약이 여러 건이면 전부 배열에 넣는다. 2) 각 예약은 date(YYYY-MM-DD), time(HH:mm 24시간), name(예약자), party(인원 숫자), phone(숫자만), channel(캐치테이블|네이버|카카오|전화|방문|기타), request(요청·메모), resvNo(예약번호)로 적는다.",
    "3) 화면에 보이는 예약만 읽고 버튼·메뉴·안내 문구는 예약이 아니다. 4) 연도가 없으면 함께 준 오늘 날짜의 연도를 쓰고 '오늘·내일'은 날짜로 바꾼다. 5) 흐리거나 짐작한 칸은 unsure에 필드명(date, time, name, party, phone)을 적는다. 6) 보이지 않는 값은 지어내지 말고 빈 문자열이나 0으로 둔다.",
  ].join(" "),
  ingredient: [
    "한국 식당의 식자재 거래명세서·발주서·납품서·세금계산서·메모장·화이트보드 사진에서 식자재 품목을 모두 읽어 JSON만 출력한다.",
    "규칙: 1) 품목마다 name(품목명), unit(단위: kg·g·개·박스·포·단·마리·L·ml 등), qty(수량 숫자), unitPrice(단가 원 정수), amount(금액 원 정수), vendor(거래처), expiry(소비기한 YYYY-MM-DD), category(육류|수산|채소|곡물|유제품|면류|소스·양념|주류|음료|소모품|기타)를 적는다.",
    "2) 합계·총액·공급가액·부가세·세액·전잔금 줄은 품목이 아니다. 3) 단가가 없고 금액과 수량이 있으면 unitPrice는 0으로 두고 amount만 적는다. 4) 같은 품목이 여러 줄이면 줄마다 적는다. 5) 소비기한·유통기한이 없으면 expiry는 빈 문자열. 6) 보이지 않는 값은 지어내지 말고 빈 문자열이나 0으로 두며, 흐리거나 짐작한 칸은 unsure에 필드명을 적는다.",
  ].join(" "),
  shift: [
    "한국 식당의 근무표 사진·캡처(달력·엑셀·표·메모장·카카오톡)에서 근무 일정을 모두 읽어 JSON만 출력한다.",
    "규칙: 1) 한 줄마다 date(YYYY-MM-DD), staffName(직원 이름), start(HH:mm 24시간), end(HH:mm 24시간), breakMin(휴게 분, 없으면 0)을 적는다.",
    "2) 표의 열이 날짜이고 칸에 직원 이름이 적혀 있으면 칸마다 직원-날짜 근무를 만든다. 3) '오전/오후'는 24시간으로 바꾼다. 4) 연도·월이 없으면 함께 준 오늘 날짜를 기준으로 채운다. 5) 직원 이름은 화면에 보이는 이름 그대로 적고, 표의 머리글·요일·버튼·메뉴 이름은 직원이 아니다. 6) 보이지 않는 값은 지어내지 말고 빈 문자열이나 0으로 두며, 흐리거나 짐작한 칸은 unsure에 필드명을 적는다.",
  ].join(" "),
};
const PHOTO_ASK: Record<PhotoKind, string> = {
  reservation: '형식: {"items":[{"date":"YYYY-MM-DD","time":"HH:mm","name":"","party":0,"phone":"","channel":"","request":"","resvNo":""}],"unsure":["흐리거나 추정한 필드명"]}',
  ingredient: '형식: {"items":[{"name":"","unit":"","qty":0,"unitPrice":0,"amount":0,"vendor":"","expiry":"","category":""}],"unsure":["흐리거나 추정한 필드명"]} 금액은 원 단위 정수.',
  shift: '형식: {"items":[{"date":"YYYY-MM-DD","staffName":"","start":"HH:mm","end":"HH:mm","breakMin":0}],"unsure":["흐리거나 추정한 필드명"]}',
};

export interface PhotoReadResult { kind: PhotoKind; items: unknown[]; unsure: string[] }

/** 예약·식자재·근무표 사진·캡처를 읽는다. 종류별 공용 정규화 모듈(photoInput)을 거쳐 화면이 바로 쓰는 형태로 돌려준다. */
export async function thReadPhoto(kind: PhotoKind, dataUrl: string): Promise<Res<PhotoReadResult>> {
  try {
    await requireLive();
    if (!(kind in PHOTO_SYSTEM)) throw new Error("사진 인식 종류가 올바르지 않습니다.");
    const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
    if (!m) throw new Error("JPG·PNG·WEBP 사진만 읽을 수 있습니다.");
    if (m[2].length > 8_000_000) throw new Error("사진이 너무 큽니다. 더 작은 사진으로 올려 주세요.");
    const today = todayKst();
    const year = Number(today.slice(0, 4));
    const file = { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } };
    const data = await askJson<unknown>(PHOTO_SYSTEM[kind], [file, { type: "text", text: `오늘 날짜: ${today} (연도 ${year}). ${PHOTO_ASK[kind]}` }], 3000);
    if (kind === "reservation") { const r = normalizePhotoReservations(data, { year, today }); return { ok: true, data: { kind, items: r.items, unsure: r.unsure } }; }
    if (kind === "ingredient") { const r = normalizePhotoIngredients(data, { year }); return { ok: true, data: { kind, items: r.items, unsure: r.unsure } }; }
    const r = normalizePhotoShifts(data, { year, today });
    return { ok: true, data: { kind, items: r.items, unsure: r.unsure } };
  } catch (e) { return { ok: false, error: friendlyAiError(e) }; }
}

export async function thAiText(task: "resv" | "tx" | "reply" | "content", input: string, ctx: string): Promise<Res<unknown>> {
  try {
    const w = await requireLive();
    if (!input.trim()) throw new Error("내용을 입력해 주세요.");
    if (input.length > 12000) throw new Error("내용이 너무 깁니다. 나눠서 넣어 주세요.");
    const year = todayKst().slice(0, 4);
    // 거래(장부) 문자 파싱은 대표 또는 장부 권한을 받은 매니저만 — 그 밖의 매니저·직원 403 Forbidden.
    if (task === "tx" && !canOf(w.role, w.ledger).ledger) throw forbidden(LEDGER_MSG);
    if (task === "resv") return { ok: true, data: await askJson("예약 알림 문구에서 예약을 추출해 JSON 배열만 출력한다. 문구에 없는 값은 빈 문자열로 둔다.", [{ type: "text", text: `연도가 없으면 ${year}년. 형식: [{"name":"","phone":"숫자만","date":"YYYY-MM-DD","time":"HH:mm","party":0,"channel":"캐치테이블|네이버|전화|기타","request":"","resvNo":""}]\n\n${input}` }]) };
    if (task === "tx") return { ok: true, data: await askJson("카드 승인·입출금·배달앱 알림 문구에서 거래를 추출해 JSON 배열만 출력한다. 문구에 없는 값은 지어내지 않는다.", [{ type: "text", text: `연도가 없으면 ${year}년. 형식: [{"date":"YYYY-MM-DD","time":"HH:mm","amount":0,"type":"매출|지출","vendor":"","pay":"카드|계좌|현금|기타","memo":""}]\n\n${input}` }]) };
    if (task === "reply") return { ok: true, data: await askJson("식당 리뷰에 사장님 답글 초안을 쓴다. 정중하고 담백하게, 3문장 이내. 사실로 확인되지 않은 보상·약속은 쓰지 않는다. JSON만 출력.", [{ type: "text", text: `매장: ${ctx}\n형식: {"reply":""}\n\n리뷰: ${input}` }], 600) };
    return { ok: true, data: await askJson("식당 SNS 게시글 초안을 쓴다. 과장된 효능·순위 표현과 확인되지 않은 사실은 쓰지 않는다. JSON만 출력.", [{ type: "text", text: `${ctx}\n형식: {"title":"","body":"","hashtags":""}\n\n소재: ${input}` }], 900) };
  } catch (e) { const st = (e as { status?: number })?.status; return { ok: false, error: friendlyAiError(e), ...(st ? { status: st } : {}) }; }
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
    const w = await requireLive();
    needStore(w, storeId);
    const now = Date.now();
    return { ok: true, data: { token: makeQrToken(qrSecret(), storeId, now), ttl: 30 - (Math.floor(now / 1000) % 30) } };
  } catch (e) { return fail(e); }
}

const qrCardId = (storeId: string) => `qrcard-${storeId}`;
/** 매장 고정 QR 카드 기록(서버 전용). 화면 싣기(loadAll)에서 빠지고 발급받은 매니저 이상에게만 토큰을 돌려준다. */
async function readQrCard(storeId: StoreId): Promise<QrCard | null> {
  const { data, error } = await createSupabaseServiceClient().from("th_records").select("*").eq("id", qrCardId(storeId)).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const r = fromRow(data as Row);
  return r.kind === "qrcard" && (r as QrCard).nonce ? (r as QrCard) : null;
}
async function saveQrCard(w: Who, storeId: StoreId, prev: QrCard | null): Promise<QrCard> {
  const rec: QrCard = { id: qrCardId(storeId), kind: "qrcard", storeId, nonce: randomBytes(12).toString("hex"), issuedAt: new Date().toISOString(), issuedBy: w.name, version: (prev?.version ?? 0) + 1 };
  const { error } = await createSupabaseServiceClient().from("th_records").upsert(toRow(rec, w.name), { onConflict: "id" });
  if (error) throw new Error(error.message);
  return rec;
}
type QrCardPayload = { token: string; path: string; issuedAt: string; version: number };
function qrCardPayload(storeId: StoreId, card: QrCard): QrCardPayload {
  const token = makeCardToken(qrSecret(), storeId, card.nonce);
  return { token, path: `/tablehub/attendance?store=${storeId}&qr=${encodeURIComponent(token)}`, issuedAt: card.issuedAt, version: card.version };
}

/** 매장별 고정 출퇴근 QR 카드(인쇄용) 토큰. 없으면 처음 발급한다. 매니저·대표·마스터만. */
export async function thQrCard(storeId: StoreId): Promise<Res<QrCardPayload>> {
  try {
    const w = await requireLive();
    needStore(w, storeId);
    if (!canOf(w.role).staff) throw new Error("매장 고정 QR 카드는 매니저 이상 권한에서만 발급·확인할 수 있습니다.");
    const card = (await readQrCard(storeId)) ?? (await saveQrCard(w, storeId, null));
    return { ok: true, data: qrCardPayload(storeId, card) };
  } catch (e) { return fail(e); }
}

/** 고정 QR 카드 재발급 — 새 토큰을 만들고 예전 카드는 무효로 만든다. 매니저·대표·마스터만. */
export async function thQrCardReissue(storeId: StoreId): Promise<Res<QrCardPayload>> {
  try {
    const w = await requireLive();
    needStore(w, storeId);
    if (!canOf(w.role).staff) throw new Error("매장 고정 QR 카드는 매니저 이상 권한에서만 재발급할 수 있습니다.");
    const card = await saveQrCard(w, storeId, await readQrCard(storeId));
    return { ok: true, data: qrCardPayload(storeId, card) };
  } catch (e) { return fail(e); }
}

export interface PunchInput { storeId: StoreId; action: "in" | "out"; lat?: number; lng?: number; accuracy?: number; qr?: string; gpsIssue?: GpsIssue; gpsNote?: string }
/**
 * 출퇴근 기록. 시간은 서버 시각.
 * QR은 30초마다 바뀌는 롤링 QR과 매장 고정 QR 카드 둘 다 받는다. GPS 반경·QR을 각각 판정해 검증 수준을 남긴다.
 * GPS 미확인 사유(gpsIssue·gpsNote)는 부분 검증일 때만 직원 선택 그대로 저장한다. 좌표 원본은 저장하지 않는다.
 */
export async function thPunch(i: PunchInput): Promise<Res<Attendance>> {
  try {
    const w = await requireLive();
    needStore(w, i.storeId);
    const svc = createSupabaseServiceClient();
    const recs = await loadKinds(["settings", "staff"]);
    const st = recs.find((r) => r.kind === "settings" && r.storeId === i.storeId) as StoreSettings | undefined;
    const staff = recs.find((r) => r.kind === "staff" && r.storeId === i.storeId && (r as Staff).name === w.name) as Staff | undefined;
    let qrKind: "rolling" | "card" | "none" = "none";
    if (i.qr) {
      if (verifyQrToken(qrSecret(), i.storeId, i.qr)) qrKind = "rolling";
      else if (isCardToken(i.qr)) {
        const card = await readQrCard(i.storeId).catch(() => null);
        if (card && verifyCardToken(qrSecret(), i.storeId, i.qr, card.nonce)) qrKind = "card";
      }
      if (qrKind === "none") throw new Error("QR이 만료됐거나 다른 매장·재발급 전 QR입니다. 매장 화면의 QR을 다시 찍어 주세요.");
    }
    const hasLocation = st?.lat != null && st?.lng != null;
    const pos = validPoint(i.lat, i.lng, i.accuracy);
    const v = punchVerdict({ qrRequired: !!st?.qrRequired, hasLocation, pos, store: st ?? {}, qrKind });
    if (!v.allowed) throw new Error(v.error);
    const verify = v.verify;
    const gpsIssue = v.gpsOk ? undefined : sanitizeGpsIssue(i.gpsIssue);
    const gpsNote = v.gpsOk ? undefined : sanitizeGpsNote(i.gpsNote);
    const date = todayKst();
    const staffId = staff?.id ?? `user-${w.memberId ?? w.name}`;
    const now = new Date().toISOString();
    // 퇴근은 오늘 또는 어제 출근 기록(자정 넘김)에 붙인다.
    const { data: open } = await svc.from("th_records").select("*").eq("kind", "attendance").eq("store_id", i.storeId).gte("rec_date", addDays(date, -1)).order("created_at", { ascending: false });
    const mine = ((open ?? []) as Row[]).map(fromRow).filter((r) => (r as Attendance).staffId === staffId) as Attendance[];
    if (i.action === "in") {
      if (mine.some((r) => r.date === date && !r.outAt)) throw new Error("이미 출근 기록이 있습니다.");
      const rec: Attendance = {
        id: `att-${randomUUID()}`, kind: "attendance", storeId: i.storeId, staffId, staffName: w.name, memberId: w.memberId, date, inAt: now,
        verify, gpsOk: v.gpsOk, qrOk: qrKind !== "none", distanceM: v.dist, qrKind,
        ...(gpsIssue ? { gpsIssue } : {}), ...(gpsNote ? { gpsNote } : {}),
      };
      const { error } = await svc.from("th_records").insert(toRow(rec, w.name));
      if (error) throw new Error(error.message);
      if (w.role !== "master") await addNotice(i.storeId, rec.outAt ? "퇴근" : "출근", `${w.name} 님이 ${rec.outAt ? "퇴근" : "출근"}을 기록했습니다.`, w.name, "/tablehub/attendance", "punch");
      return { ok: true, data: rec };
    }
    const target = mine.find((r) => !r.outAt);
    if (!target) throw new Error("출근 기록이 없습니다. 출근한 매장에서 퇴근해 주세요.");
    const rec: Attendance = { ...target, outAt: now, verify: target.verify === "검증됨" && verify === "검증됨" ? "검증됨" : "부분 검증" };
    const { error } = await svc.from("th_records").update(toRow(rec, w.name)).eq("id", rec.id);
    if (error) throw new Error(error.message);
    if (w.role !== "master") await addNotice(i.storeId, rec.outAt ? "퇴근" : "출근", `${w.name} 님이 ${rec.outAt ? "퇴근" : "출근"}을 기록했습니다.`, w.name, "/tablehub/attendance", "punch");
    return { ok: true, data: rec };
  } catch (e) { return fail(e); }
}

// ── 알림 ───────────────────────────────────────────────────
export async function thSendReportTest(): Promise<Res<string>> {
  try {
    await requireLive("members");
    const { phones, batches } = await buildMorningReport();
    if (!phones.length) throw new Error("설정에 아침 리포트 수신 번호를 먼저 입력해 주세요.");
    // 번호가 등록된 매장만 담은 문자를 묶음별로 보낸다(매일 08:00 발송과 같은 방식).
    let sent = 0; const errors: string[] = [];
    for (const b of batches) {
      const r = await sendSmsCore(b.phones, b.text);
      if (!r.ok) { errors.push(r.error ?? "발송 실패"); continue; }
      sent += r.sent ?? b.phones.length;
    }
    if (!sent && errors.length) throw new Error(errors.join(" / "));
    return { ok: true, data: `${sent}건 발송 접수${errors.length ? ` · 실패 ${errors.join(" / ")}` : ""}` };
  } catch (e) { return fail(e); }
}

// ── 아침 카톡 알림톡 브리핑 (dry-run 미리보기) ─────────────────────
/**
 * 알림톡 발송 페이로드 미리보기(dry-run). 매니저 이상·매장 배정을 확인한 뒤 저장된 설정과 실제 기록으로
 * 브리핑을 조립해 어댑터 payload JSON 만 돌려준다. dryRunForced 로 고정해 이 함수는 절대 외부로 보내지 않는다.
 */
export async function thAlimtalkDryRun(storeId: StoreId): Promise<Res<{ payload: Record<string, unknown>; text: string; variables: Record<string, string>; missing: string[] }>> {
  try {
    // 미리보기에 어제 매출·남은 돈(장부)이 들어가므로 대표 권한만.
    const w = await requireLive("ledger");
    needStore(w, storeId);
    const today = todayKst();
    const recs = await loadKinds(["alimtalk", "settings", "tx", "fixed", "staff", "attendance", "shift", "compliance", "posmonth"], addDays(today, -70));
    const saved = normalizeAlimtalkSettings(storeId, recs.find((r) => r.kind === "alimtalk" && r.storeId === storeId) as Partial<AlimtalkSettings> | undefined);
    const briefing = buildAlimtalkBriefing({
      today, stores: [{ storeId, items: saved.items }],
      txs: recs.filter((r) => r.kind === "tx") as Tx[],
      fixed: recs.filter((r) => r.kind === "fixed") as FixedCost[],
      staff: recs.filter((r) => r.kind === "staff") as Staff[],
      attendance: recs.filter((r) => r.kind === "attendance") as Attendance[],
      shifts: recs.filter((r) => r.kind === "shift") as Shift[],
      compliance: recs.filter((r) => r.kind === "compliance") as ComplianceRecord[],
      posMonths: recs.filter((r) => r.kind === "posmonth") as PosMonth[],
    });
    const cfg = alimtalkConfigFromEnv();
    const msg = buildAlimtalkMessage(briefing, { to: saved.phones[0]?.phone ?? "", templateCode: saved.templateCode });
    const sent = await sendAlimtalkMessage(msg, { ...cfg, dryRunForced: true });
    return { ok: true, data: { payload: sent.payload, text: briefing.text, variables: briefing.variables, missing: alimtalkMissingForLive(cfg) } };
  } catch (e) { return fail(e); }
}

// ── 예약 접수 문자 ─────────────────────────────────────────
const fill = (tpl: string, r: Reservation) => tpl.replace(/\{매장\}/g, storeName(r.storeId)).replace(/\{이름\}/g, r.name).replace(/\{날짜\}/g, `${Number(r.date.slice(5, 7))}/${Number(r.date.slice(8, 10))}`).replace(/\{시간\}/g, r.time).replace(/\{인원\}/g, String(r.party));
const phonesOf = (v?: string) => [...new Set((v ?? "").split(/[,\s]+/).map((p) => p.replace(/\D/g, "")).filter((p) => p.length >= 9))];

const maskTel = (p: string) => (p.length >= 8 ? `${p.slice(0, 3)}-****-${p.slice(-4)}` : "****");
/** 예약 한 건의 접수 문자를 고객과 대표에게 보내고 결과를 돌려준다. */
async function sendResvSms(r: Reservation, st: StoreSettings | undefined, by: string, smsOn: boolean): Promise<{ customer: number; owner: number; sms: NoticeSms }> {
  if (!smsOn) return { customer: 0, owner: 0, sms: { status: "off", error: "문자 발송 설정(발송 키·발신번호)이 없어 보내지 않았습니다.", resvId: r.id } };
  if (st?.resvSms === false) return { customer: 0, owner: 0, sms: { status: "off", error: "이 매장은 예약 접수 문자를 꺼 두었습니다.", resvId: r.id } };
  const phone = (r.phone ?? "").replace(/\D/g, "");
  const owners = phonesOf(st?.ownerPhones || st?.reportPhones);
  let customer = 0, owner = 0; const errors: string[] = []; const to: string[] = [];
  if (phone.length >= 9) {
    to.push(maskTel(phone));
    const res = await sendSmsCore([phone], fill(st?.resvTemplate || RESV_TEMPLATE, r));
    if (res.ok && !res.failed) customer++; else errors.push(`고객: ${res.error || "고객 문자 발송 실패"}`);
  }
  if (owners.length) {
    to.push(...owners.map(maskTel));
    const res = await sendSmsCore(owners, fill("[예약 접수] {매장} {날짜} {시간} {이름} {인원}명", r) + ` · ${r.channel}${phone ? ` · ${phone}` : ""}${r.request ? ` · 요청: ${r.request.slice(0, 40)}` : ""} (등록 ${by})`);
    if (res.ok) owner += res.sent ?? owners.length;
    if (!res.ok || res.failed) errors.push(`대표: ${res.error || "대표 문자 발송 실패"}`);
  }
  if (!to.length) return { customer, owner, sms: { status: "off", error: "받을 번호가 없습니다. 고객 연락처나 설정의 대표 번호를 넣어 주세요.", resvId: r.id } };
  return { customer, owner, sms: { status: errors.length ? "failed" : "sent", to: to.join(", "), error: errors.join(" / ").slice(0, 600) || undefined, resvId: r.id } };
}

/** 방금 등록한 예약의 접수 문자를 고객과 대표에게 보낸다. 내용은 DB에 저장된 값으로만 만든다(한 번에 20건까지, 예약당 1회). 결과는 알림함에 남긴다. */
export async function thResvNotify(ids: string[]): Promise<Res<{ customer: number; owner: number; note?: string }>> {
  try {
    const w = await requireLive();
    const svc = createSupabaseServiceClient();
    const { data, error } = await svc.from("th_records").select("*").eq("kind", "reservation").in("id", ids.slice(0, 20));
    if (error) throw new Error(error.message);
    const today = todayKst();
    const list = ((data ?? []) as Row[]).map(fromRow).filter((r) => w.stores.includes(r.storeId)) as Reservation[];
    const settings = (await loadKinds(["settings"])) as StoreSettings[];
    const c = await smsConfig().catch(() => null);
    const smsOn = !!(c?.key && c.secret && c.from);
    let customer = 0, owner = 0;
    for (const r of list) {
      if (r.notified || r.status !== "확정" || r.date < today) continue;
      await pushToStore(r.storeId, { title: `예약 접수 · ${storeName(r.storeId)}`, body: fill("{날짜} {시간} {이름} {인원}명", r) + ` (등록 ${w.name})`, link: "/tablehub/reservations" }, "resv", w.name);
      const res = await sendResvSms(r, settings.find((x) => x.storeId === r.storeId), w.name, smsOn);
      customer += res.customer; owner += res.owner;
      await addNotice(r.storeId, "예약 접수 문자", fill("{날짜} {시간} {이름} {인원}명", r) + ` 예약 (등록 ${w.name})`, w.name, "/tablehub/reservations", undefined, res.sms);
      await svc.from("th_records").update(toRow({ ...r, notified: true }, w.name)).eq("id", r.id);
    }
    return { ok: true, data: { customer, owner, note: smsOn ? undefined : "문자 발송 설정이 없어 접수 문자는 보내지 않았습니다." } };
  } catch (e) { return fail(e); }
}

/** 알림함에서 예약 접수 문자를 다시 보낸다(매니저 이상). 문자 비용이 든다. */
export async function thResvResend(noticeId: string): Promise<Res<NoticeSms>> {
  try {
    const w = await requireLive("staff");
    const svc = createSupabaseServiceClient();
    const { data: n } = await svc.from("th_records").select("id,store_id,data").eq("kind", "notice").eq("id", String(noticeId)).maybeSingle();
    const note = n as { id: string; store_id: StoreId; data: { sms?: NoticeSms } & Record<string, unknown> } | null;
    if (!note || !w.stores.includes(note.store_id) || !note.data.sms?.resvId) throw new Error("다시 보낼 수 있는 알림이 아닙니다.");
    const { data: row } = await svc.from("th_records").select("*").eq("kind", "reservation").eq("id", note.data.sms.resvId).maybeSingle();
    if (!row) throw new Error("예약이 삭제되어 다시 보낼 수 없습니다.");
    const r = fromRow(row as Row) as Reservation;
    // 알림이 속한 매장과 예약의 매장이 같아야 한다(다른 매장 예약을 이 매장 문자로 보내지 못하게).
    if (r.storeId !== note.store_id) throw new Error("다시 보낼 수 있는 알림이 아닙니다.");
    if (r.status !== "확정") throw new Error(`예약 상태가 「${r.status}」라 보내지 않았습니다.`);
    const settings = (await loadKinds(["settings"])) as StoreSettings[];
    const c = await smsConfig().catch(() => null);
    const res = await sendResvSms(r, settings.find((x) => x.storeId === r.storeId), w.name, !!(c?.key && c.secret && c.from));
    const sms: NoticeSms = { ...res.sms, resentAt: new Date().toISOString() };
    await svc.from("th_records").update({ data: { ...note.data, sms } }).eq("id", note.id).eq("kind", "notice");
    return { ok: true, data: sms };
  } catch (e) { return fail(e); }
}

// ── 알림함 ─────────────────────────────────────────────────
/** 알림함(최근 100건). 직원 입력 내역이라 매니저 이상만 본다. */
export async function thNotices(): Promise<Res<Notice[]>> {
  try { const w = await requireLive("staff"); return { ok: true, data: await listNotices(w.stores) }; } catch (e) { return fail(e); }
}
/** 알림을 읽음으로 바꾼다. ids가 없으면 내 매장의 미확인 전부. */
export async function thNoticeRead(ids?: string[]): Promise<Res<number>> {
  try { const w = await requireLive("staff"); return { ok: true, data: await markNoticesRead(w.stores, ids) }; } catch (e) { return fail(e); }
}

// ── 기기 알림(웹푸시) ──────────────────────────────────────
export interface PushSub { endpoint: string; p256dh: string; auth: string }

/** 이 서버가 기기 알림을 보낼 수 있는지와 구독에 쓸 공개 키. */
export async function thPushInfo(): Promise<Res<{ key: string | null }>> {
  return { ok: true, data: { key: pushReady() ? pushPublicKey() : null } };
}
/** 이 기기를 알림 대상으로 등록한다. 맡은 매장의 예약 접수 등을 받는다. */
export async function thPushSubscribe(sub: PushSub): Promise<Res<string>> {
  try {
    const w = await requireLive();
    if (!pushReady()) throw new Error("알림 발송 키가 아직 설정되지 않았습니다.");
    if (!/^https:\/\//.test(sub?.endpoint ?? "") || sub.endpoint.length > 1000 || !sub.p256dh || !sub.auth || sub.p256dh.length > 300 || sub.auth.length > 100) throw new Error("알림 등록 정보가 올바르지 않습니다.");
    const prev = await pushRow(sub.endpoint);
    const data: PushData = { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth, stores: w.stores, role: w.role, name: w.name, prefs: prev?.data.prefs };
    const { error } = await createSupabaseServiceClient().from("th_records").upsert({ id: pushId(sub.endpoint), kind: "push", store_id: w.stores[0], data, created_by: w.name, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
    await pushToEndpoint(sub.endpoint, { title: "테이블허브 알림이 켜졌습니다", body: "예약 접수 등 매장 소식을 이 기기로 알려 드립니다." });
    return { ok: true, data: "이 기기의 알림을 켰습니다." };
  } catch (e) { return fail(e); }
}
/** 이 기기가 받을 알림 종류. 등록돼 있지 않으면 null. */
export async function thPushPrefs(endpoint: string, set?: PushPrefs): Promise<Res<Required<PushPrefs> | null>> {
  try {
    const w = await requireLive();
    const row = await pushRow(String(endpoint));
    if (!row) return { ok: true, data: null };
    if (!(row.data.stores ?? []).some((s) => w.stores.includes(s))) throw new Error("권한이 없는 기기입니다.");
    if (!set) return { ok: true, data: prefsOf(row.data) };
    const prefs = { ...prefsOf(row.data), ...Object.fromEntries((["resv", "entry", "punch"] as const).filter((k) => typeof set[k] === "boolean").map((k) => [k, set[k]])) };
    const { error } = await createSupabaseServiceClient().from("th_records").update({ data: { ...row.data, stores: w.stores, role: w.role, name: w.name, prefs }, updated_at: new Date().toISOString() }).eq("id", row.id).eq("kind", "push");
    if (error) throw new Error(error.message);
    return { ok: true, data: prefs };
  } catch (e) { return fail(e); }
}
/** 이 기기의 알림 등록을 지운다. */
export async function thPushUnsubscribe(endpoint: string): Promise<Res<string>> {
  try {
    const w = await requireLive();
    const row = await pushRow(String(endpoint));
    if (row && !(row.data.stores ?? []).some((s) => w.stores.includes(s))) throw new Error("권한이 없는 기기입니다.");
    const { error } = await createSupabaseServiceClient().from("th_records").delete().eq("id", pushId(String(endpoint))).eq("kind", "push");
    if (error) throw new Error(error.message);
    return { ok: true, data: "이 기기의 알림을 껐습니다." };
  } catch (e) { return fail(e); }
}

// ── 매장 위치 검색 ─────────────────────────────────────────
export interface Place { name: string; address: string; lat: number; lng: number }
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** 상호·주소로 장소를 찾는다. 구글 지도 키(GOOGLE_MAPS_API_KEY)가 있으면 구글 장소 검색, 없으면 공개 지도 검색으로 대신한다. */
export async function thPlaceSearch(query: string): Promise<Res<{ places: Place[]; source: "google" | "osm" }>> {
  try {
    await requireLive("settings");
    const q = query.trim().slice(0, 120);
    if (q.length < 2) throw new Error("상호나 주소를 두 글자 이상 입력해 주세요.");
    const key = process.env.GOOGLE_MAPS_API_KEY;
    if (key) {
      const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
        method: "POST", signal: AbortSignal.timeout(8000),
        headers: { "content-type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": "places.displayName,places.formattedAddress,places.location" },
        body: JSON.stringify({ textQuery: q, languageCode: "ko", regionCode: "KR", pageSize: 6 }),
      });
      if (!res.ok) throw new Error(`구글 장소 검색 오류(${res.status}). 지도 키의 Places API 사용 설정을 확인해 주세요.`);
      const j = (await res.json()) as { places?: { displayName?: { text?: string }; formattedAddress?: string; location?: { latitude: number; longitude: number } }[] };
      return { ok: true, data: { source: "google", places: (j.places ?? []).filter((p) => p.location).map((p) => ({ name: p.displayName?.text ?? "", address: p.formattedAddress ?? "", lat: round6(p.location!.latitude), lng: round6(p.location!.longitude) })) } };
    }
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=kr&accept-language=ko&q=${encodeURIComponent(q)}`, { headers: { "user-agent": "tablehub-store-locator" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`장소 검색 오류(${res.status}). 잠시 후 다시 시도해 주세요.`);
    const j = (await res.json()) as { name?: string; display_name?: string; lat: string; lon: string }[];
    return { ok: true, data: { source: "osm", places: j.map((p) => ({ name: p.name || (p.display_name ?? "").split(",")[0], address: p.display_name ?? "", lat: round6(Number(p.lat)), lng: round6(Number(p.lon)) })) } };
  } catch (e) { return fail(e); }
}

const MAP_HOSTS = /^(maps\.app\.goo\.gl|goo\.gl|g\.co|(www\.|maps\.)?google\.(com|co\.kr))$/;
/** 구글맵 공유 링크에서 좌표를 읽는다. 짧은 링크는 구글 주소로만 따라가 본다. */
export async function thPlaceFromLink(link: string): Promise<Res<{ lat: number; lng: number }>> {
  try {
    await requireLive("settings");
    let url = (link.match(/https?:\/\/\S+/)?.[0] ?? "").trim();
    if (!url) throw new Error("구글맵 링크를 붙여 넣어 주세요.");
    for (let hop = 0; hop < 4; hop++) {
      const hit = coordsFromMapUrl(decodeURIComponent(url));
      if (hit) return { ok: true, data: hit };
      const u = new URL(url);
      if (u.protocol !== "https:" || !MAP_HOSTS.test(u.hostname)) throw new Error("구글맵 링크만 사용할 수 있습니다.");
      const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(8000) });
      const next = res.headers.get("location");
      if (!next) {
        const body = (await res.text()).slice(0, 400000);
        const inBody = coordsFromMapUrl(body);
        if (inBody) return { ok: true, data: inBody };
        break;
      }
      url = new URL(next, url).toString();
    }
    throw new Error("링크에서 좌표를 찾지 못했습니다. 구글맵에서 매장을 연 뒤 주소창의 긴 주소를 붙여 넣어 주세요.");
  } catch (e) { return fail(e); }
}

// ── 가입·승인 ──────────────────────────────────────────────
const ROLES: MemberRole[] = ["staff", "manager", "owner"];
export interface SignupInput { email: string; password: string; name: string; phone?: string; stores: StoreId[]; role: MemberRole; google?: boolean }

/** 로그인 화면 선택지: 구글 로그인 설정 여부와, 구글 인증을 마치고 가입 신청 중인 이메일. */
export async function thAuthOptions(): Promise<{ google: boolean; signup?: { email: string; name: string } }> {
  let signup: { email: string; name: string } | undefined;
  try { signup = readSignupToken(cookies().get(SIGNUP_COOKIE)?.value) ?? undefined; } catch { signup = undefined; }
  return { google: googleReady(), signup };
}

/** 가입 신청. 누구나 낼 수 있지만 마스터가 승인하기 전에는 로그인되지 않는다. */
export async function thSignup(i: SignupInput): Promise<Res<string>> {
  try {
    // 구글로 인증한 신청은 서명된 쿠키의 이메일만 쓰고 비밀번호를 받지 않는다.
    const g = i.google ? readSignupToken(cookies().get(SIGNUP_COOKIE)?.value) : null;
    if (i.google && !g) throw new Error("구글 인증이 만료되었습니다. 「Google로 로그인」을 다시 눌러 주세요.");
    const email = g ? g.email : normEmail(i.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) throw new Error("이메일 주소를 확인해 주세요.");
    const typo = emailTypo(email);
    if (typo) throw new Error(`이메일 도메인을 확인해 주세요. ${typo}`);
    if (!g && (typeof i.password !== "string" || i.password.length < 8 || i.password.length > 72)) throw new Error("비밀번호는 8자 이상으로 정해 주세요.");
    const name = String(i.name || "").trim().slice(0, 30);
    if (name.length < 2) throw new Error("이름을 입력해 주세요.");
    const stores = [...new Set(i.stores ?? [])].filter((s) => STORE_IDS.includes(s));
    if (!stores.length) throw new Error("근무 매장을 한 곳 이상 선택해 주세요.");
    const role = ROLES.includes(i.role) ? i.role : "staff";
    const svc = createSupabaseServiceClient();
    const { count } = await svc.from("th_records").select("id", { count: "exact", head: true }).eq("kind", "member").eq("data->>status", "pending");
    if ((count ?? 0) >= 200) throw new Error("승인 대기 중인 신청이 너무 많습니다. 대표에게 문의해 주세요.");
    const id = memberIdOf(email);
    const prev = await getMemberRow(id);
    if (prev && prev.data.status !== "rejected") throw new Error(prev.data.status === "pending" ? "이미 신청된 이메일입니다. 대표 승인을 기다려 주세요." : "이미 가입된 이메일입니다. 로그인해 주세요.");
    const data: MemberData = { email, name, phone: String(i.phone || "").replace(/\D/g, "").slice(0, 11) || undefined, stores, reqRole: role, role, status: "pending", ...(g ? { salt: "", hash: "", google: true } : hashPassword(i.password)) };
    const { error } = await svc.from("th_records").upsert({ id, kind: "member", store_id: stores[0], data, dedup_key: email, created_by: name, updated_at: new Date().toISOString() }, { onConflict: "id" });
    if (error) throw new Error(/th_records|does not exist|schema cache/i.test(error.message) ? "저장소가 아직 준비되지 않았습니다. 대표에게 문의해 주세요." : error.message);
    await addNotice(stores[0], "가입 신청", `${name} 님이 가입을 신청했습니다. 가입 승인·권한 메뉴에서 승인해 주세요.`, name, "/tablehub/members");
    await notifySignup(name, stores, role).catch(() => undefined); // 알림 실패가 가입 접수를 막지 않게 한다
    if (g) cookies().delete(SIGNUP_COOKIE);
    return { ok: true, data: "가입 신청을 접수했습니다. 대표가 승인하면 로그인할 수 있습니다." };
  } catch (e) { return fail(e); }
}

const ROLE_KO: Record<MemberRole, string> = { staff: "직원", manager: "매니저", owner: "대표" };
/** 가입 신청을 대표 번호로 알린다. 누구나 신청할 수 있으므로 최근 1시간 신청이 5건을 넘으면 문자를 멈춘다(승인 화면 배지는 계속 표시). */
async function notifySignup(name: string, stores: StoreId[], role: MemberRole) {
  const svc = createSupabaseServiceClient();
  const since = new Date(Date.now() - 3600000).toISOString();
  const { count } = await svc.from("th_records").select("id", { count: "exact", head: true }).eq("kind", "member").gte("updated_at", since);
  if ((count ?? 0) > 5) return;
  await pushToMasters({ title: "가입 신청", body: `${name} (${ROLE_KO[role]} · ${stores.map(storeName).join(", ")})`, link: "/tablehub/members" });
  const settings = (await loadKinds(["settings"])) as StoreSettings[];
  // 그 매장의 대표 번호로만 알린다(다른 매장 대표 번호에 타 매장명이 섞여 가면 안 된다).
  const phones = [...new Set(settings.filter((s) => stores.includes(s.storeId)).flatMap((s) => phonesOf(s.ownerPhones || s.reportPhones)))];
  if (!phones.length) return;
  const c = await smsConfig().catch(() => null);
  if (!c?.key || !c.secret || !c.from) return;
  await sendSmsCore(phones, `[테이블허브] 가입 신청: ${name} (${ROLE_KO[role]} · ${stores.map(storeName).join(", ")}). 가입 승인·권한 메뉴에서 승인해 주세요.`);
}

/** 로그인한 직원이 자기 비밀번호를 바꾼다. 현재 비밀번호를 다시 확인한다. */
export async function thChangePassword(current: string, next: string): Promise<Res<string>> {
  try {
    const w = await requireLive();
    if (!w.memberId) throw new Error("가입 계정으로 로그인했을 때만 바꿀 수 있습니다. 대표 계정은 운영 플랫폼에서 바꿉니다.");
    if (typeof next !== "string" || next.length < 8 || next.length > 72) throw new Error("새 비밀번호는 8자 이상으로 정해 주세요.");
    const row = await getMemberRow(w.memberId);
    if (!row) throw new Error("계정을 찾지 못했습니다.");
    const d = row.data;
    if ((d.lockUntil ?? 0) > Date.now()) throw new Error("시도가 많아 잠시 잠겼습니다. 10분 뒤 다시 시도해 주세요.");
    if (!d.hash) throw new Error("구글로 가입한 계정이라 비밀번호가 없습니다. 비밀번호가 필요하면 대표에게 재설정을 요청해 주세요.");
    const svc = createSupabaseServiceClient();
    if (typeof current !== "string" || current.length > 72 || !checkPassword(current, d.salt, d.hash)) {
      const fails = (d.fails ?? 0) + 1;
      await svc.from("th_records").update({ data: { ...d, fails: fails >= 5 ? 0 : fails, lockUntil: fails >= 5 ? Date.now() + 10 * 60000 : d.lockUntil } }).eq("id", row.id);
      throw new Error("현재 비밀번호가 올바르지 않습니다.");
    }
    if (current === next) throw new Error("현재 비밀번호와 다른 비밀번호로 정해 주세요.");
    const { error } = await svc.from("th_records").update({ data: { ...d, ...hashPassword(next), fails: 0, lockUntil: undefined }, updated_at: new Date().toISOString() }).eq("id", row.id);
    if (error) throw new Error(error.message);
    return { ok: true, data: "비밀번호를 바꿨습니다." };
  } catch (e) { return fail(e); }
}

export async function thLogin(emailRaw: string, password: string): Promise<Res<string>> {
  const bad = "이메일 또는 비밀번호가 올바르지 않습니다.";
  try {
    const row = await getMemberRow(memberIdOf(emailRaw));
    if (!row || typeof password !== "string" || password.length > 72) throw new Error(bad);
    const d = row.data;
    if ((d.lockUntil ?? 0) > Date.now()) throw new Error("로그인 시도가 많아 잠시 잠겼습니다. 10분 뒤 다시 시도해 주세요.");
    if (!d.hash) throw new Error("구글로 가입한 계정입니다. 「Google로 로그인」을 눌러 주세요.");
    const svc = createSupabaseServiceClient();
    if (!checkPassword(password, d.salt, d.hash)) {
      const fails = (d.fails ?? 0) + 1;
      await svc.from("th_records").update({ data: { ...d, fails: fails >= 5 ? 0 : fails, lockUntil: fails >= 5 ? Date.now() + 10 * 60000 : d.lockUntil } }).eq("id", row.id);
      throw new Error(bad);
    }
    if (d.status === "pending") throw new Error("대표 승인을 기다리는 중입니다. 승인되면 로그인할 수 있습니다.");
    if (d.status !== "approved") throw new Error("승인되지 않은 계정입니다. 대표에게 문의해 주세요.");
    if (d.fails || d.lockUntil) await svc.from("th_records").update({ data: { ...d, fails: 0, lockUntil: undefined } }).eq("id", row.id);
    setSessionCookie(row.id);
    return { ok: true, data: d.name };
  } catch (e) { return fail(e); }
}

export async function thLogout(): Promise<Res<null>> {
  clearSessionCookie();
  return { ok: true, data: null };
}

export async function thMembers(): Promise<Res<Member[]>> {
  try {
    await requireLive("members");
    const { data, error } = await createSupabaseServiceClient().from("th_records").select("id,data,created_at").eq("kind", "member").order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return { ok: true, data: (data ?? []).map((r) => toMember(r.id, r.data as MemberData, r.created_at)) };
  } catch (e) { return fail(e); }
}

export interface MemberPatch { status?: "approved" | "rejected" | "pending"; role?: MemberRole; stores?: StoreId[]; password?: string; remove?: boolean; /** 매니저 전용 장부 권한(장부 열람·작성·수정·지출 입력). 매니저가 아니면 저장하지 않는다. */ ledger?: boolean }
/** 가입 승인·반려, 권한·매장 변경, 비밀번호 재설정, 계정 삭제. 마스터만 한다. */
export async function thMemberUpdate(id: string, p: MemberPatch): Promise<Res<Member | null>> {
  try {
    await requireLive("members");
    const row = await getMemberRow(id);
    if (!row) throw new Error("계정을 찾지 못했습니다.");
    const svc = createSupabaseServiceClient();
    if (p.remove) {
      const { error } = await svc.from("th_records").delete().eq("id", id).eq("kind", "member");
      if (error) throw new Error(error.message);
      return { ok: true, data: null };
    }
    const d: MemberData = { ...row.data };
    if (p.role) { if (!ROLES.includes(p.role)) throw new Error("권한을 선택해 주세요."); d.role = p.role; }
    if (p.ledger != null) d.ledger = !!p.ledger;
    // 장부 권한은 매니저 전용 — 매니저가 아니게 되면 함께 끈다.
    if (d.role !== "manager" || !d.ledger) delete d.ledger;
    if (p.stores) { const st = [...new Set(p.stores)].filter((s) => STORE_IDS.includes(s) || isCustomStoreId(s)); if (!st.length) throw new Error("매장을 한 곳 이상 선택해 주세요."); d.stores = st; }
    if (p.status) { d.status = p.status; d.decidedAt = new Date().toISOString(); }
    if (p.password != null) { if (p.password.length < 8 || p.password.length > 72) throw new Error("비밀번호는 8자 이상으로 정해 주세요."); Object.assign(d, hashPassword(p.password), { fails: 0, lockUntil: undefined }); }
    const { error } = await svc.from("th_records").update({ data: d, store_id: d.stores[0], updated_at: new Date().toISOString() }).eq("id", id);
    if (error) throw new Error(error.message);
    return { ok: true, data: toMember(id, d, row.created_at) };
  } catch (e) { return fail(e); }
}

// ── 포스(POS) 연동 키 ─────────────────────────────────────
export interface PosInfo { storeId: StoreId; issued: boolean; hint?: string; issuedAt?: string; lastAt?: string; lastCount?: number; total?: number; vendor?: string; lastFormat?: string; lastErrors?: string[] }

/** 매장별 포스 연동 상태(대표 권한). 키 원문은 돌려주지 않는다. */
export async function thPosInfo(): Promise<Res<PosInfo[]>> {
  try {
    const w = await requireLive("settings");
    const out: PosInfo[] = [];
    for (const storeId of w.stores) {
      const k = await posKeyRow(storeId);
      out.push(k ? { storeId, issued: true, hint: k.hint, issuedAt: k.issuedAt, lastAt: k.lastAt, lastCount: k.lastCount, total: k.total, vendor: k.vendor, lastFormat: k.lastFormat, lastErrors: k.lastErrors } : { storeId, issued: false });
    }
    return { ok: true, data: out };
  } catch (e) { return fail(e); }
}

/** 연동 키 발급·재발급. 원문은 이 응답에서 한 번만 보여 준다. 기존 키는 즉시 무효가 된다. */
export async function thPosIssue(storeId: StoreId): Promise<Res<string>> {
  try {
    const w = await requireLive("settings");
    needStore(w, storeId);
    return { ok: true, data: await issuePosKey(storeId, w.name) };
  } catch (e) { return fail(e); }
}

export async function thPosRevoke(storeId: StoreId): Promise<Res<true>> {
  try {
    const w = await requireLive("settings");
    needStore(w, storeId);
    await revokePosKey(storeId);
    return { ok: true, data: true };
  } catch (e) { return fail(e); }
}

// ── 프랜차이즈 본사 지점 초대 링크 ───────────────────────────────
export interface BranchInviteCreateInput { hqStoreId: StoreId; branchName: string; role: BranchInviteRole; expiresInDays?: number }
export interface BranchInviteCreateResult { id: string; token: string; path: string; branchName: string; role: BranchInviteRole; expiresAt: string; maxUses: number }

/** 지점 초대 링크 만들기(대표·마스터, 프랜차이즈 본사 매장만). 토큰 원문은 이 응답에서 한 번만 보여 준다. */
export async function thInviteCreate(input: BranchInviteCreateInput): Promise<Res<BranchInviteCreateResult>> {
  try {
    const w = await requireLive("settings");
    return { ok: true, data: await createBranchInvite(w, { hqStoreId: input.hqStoreId, branchName: input.branchName, role: input.role, expiresInDays: input.expiresInDays }) };
  } catch (e) { return fail(e); }
}

/** 본사 매장이 만든 초대 링크 목록(대표·마스터). 토큰 원문은 내보내지 않는다. */
export async function thInviteList(hqStoreId: StoreId): Promise<Res<BranchInviteView[]>> {
  try {
    const w = await requireLive("settings");
    return { ok: true, data: await listBranchInvites(w, hqStoreId) };
  } catch (e) { return fail(e); }
}

/** 초대 링크 취소(대표·마스터). 이미 사용된 링크는 취소할 수 없다. */
export async function thInviteRevoke(id: string): Promise<Res<BranchInviteView>> {
  try {
    const w = await requireLive("settings");
    return { ok: true, data: await revokeBranchInvite(w, id) };
  } catch (e) { return fail(e); }
}

/** 초대 링크 미리보기(로그인 전). 쓸 수 있는 링크면 지점명·권한·만료일만 돌려준다. */
export async function thInvitePreview(token: string): Promise<BranchInvitePreview> {
  try {
    return await previewBranchInvite(String(token ?? ""));
  } catch {
    return { state: "invalid", message: "초대 링크를 확인하지 못했습니다. 잠시 후 다시 확인해 주세요." };
  }
}

export interface InviteAcceptResult { branchStoreId: StoreId; branchName: string; role: BranchInviteRole }

/** 초대 수락: 1회용 링크를 확인해 그 지점 하나에만 배정된 계정을 만들고 바로 로그인시킨다. */
export async function thInviteAccept(token: string, input: { name: string; email: string; password: string; phone?: string }): Promise<Res<InviteAcceptResult>> {
  try {
    const r = await acceptBranchInvite(String(token ?? ""), { name: input.name, email: input.email, password: input.password, phone: input.phone });
    setSessionCookie(r.memberId);
    return { ok: true, data: { branchStoreId: r.branchStoreId, branchName: r.branchName, role: r.role } };
  } catch (e) { return fail(e); }
}
