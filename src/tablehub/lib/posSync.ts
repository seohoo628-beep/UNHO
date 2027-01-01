// POS 자동 동기화(FirstPOS 등) — 일별(daily)·월별(monthly)·메뉴별(menu)·시간대별(hourly) 수신 본문을 장부 기록으로 바꿈(순수 함수).
// 같은 날·같은 달·같은 메뉴·같은 날짜·시간대를 다시 보내도 매번 같은 id 로 업서트되어 중복이 생기지 않는다.
import { createHash } from "crypto";
import { normalizeChannel, parseAmount } from "./importer";
import { normalizePosMonths, won } from "./posMonth";
import { resolveStoreParam } from "./stores";
import type { Channel, MenuSale, PosHourly, PosMonth, StoreId, Tx } from "./types";

export const POS_SYNC_MODES = ["daily", "monthly", "menu", "hourly"] as const;
export type PosSyncMode = (typeof POS_SYNC_MODES)[number];
/** 한 번에 받는 기록 수 상한(모드별). */
export const POS_SYNC_MAX: Record<PosSyncMode, number> = { daily: 500, monthly: 36, menu: 3000, hourly: 2000 };
export const POS_SYNC_SOURCE = "firstpos" as const;
export const POS_SYNC_MEMO = "FirstPOS 자동 연동(일별)";

const pad = (n: number) => String(n).padStart(2, "0");
const shortHash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 12);
const ko = (n: number) => Math.round(n).toLocaleString("ko-KR");

/** 실제 달력에 있는 YYYY-MM-DD 인지(2026-02-31 같은 날짜를 막는다). */
export function isYmd(v: unknown): v is string {
  const s = String(v ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// ── 요청 본문 해석 ──────────────────────────────────────────

export interface PosSyncRequest {
  mode: PosSyncMode | null;
  store: string | null; // 본문에 적힌 매장(선택). 토큰 매장과 다르면 거절한다.
  list: unknown[];
  dates: string[]; // menu 전용(선택): 이 날짜들의 기존 메뉴 기록을 먼저 지우고 새로 쓴다(매출 0인 날 정리용)
  errors: string[];
}

const LIST_KEYS: Record<PosSyncMode, string[]> = {
  daily: ["records", "daily", "rows", "items"],
  monthly: ["records", "monthly", "rows", "items"],
  menu: ["records", "menu", "items", "rows"],
  hourly: ["records", "hourly", "rows", "items"],
};

function looksLikeRecord(mode: PosSyncMode, b: Record<string, unknown>): boolean {
  if (mode === "daily") return b.date != null && (b.netSales != null || b.net != null || b.sales != null);
  if (mode === "monthly") return (b.month != null || b.year != null) && (b.netSales != null || b.net != null);
  if (mode === "hourly") return b.hour != null && (b.netSales != null || b.net != null || b.sales != null);
  return b.date != null && (b.menuName != null || b.menu != null);
}

/**
 * 수신 본문을 읽는다.
 *   { "mode": "daily",   "records": [ { "date", "netSales", ... } ] }
 *   { "mode": "monthly", "records": [ { "year", "month", "netSales", ... } ] }
 *   { "mode": "menu",    "records": [ { "date", "menuName", "qty", "sales" } ], "dates"?: ["YYYY-MM-DD"] }
 *   { "mode": "hourly",  "records": [ { "date", "hour", "netSales", "count" } ] }
 * records 대신 daily·monthly·menu·hourly·rows·items 배열도 받고, 배열 없이 mode 와 기록 필드만 있는 단건 객체도 받는다.
 * menu 의 dates(선택)는 records 에 없는(매출 0인) 날짜까지 그 날의 옛 메뉴 기록을 지우게 한다.
 */
export function posSyncRequestOf(body: unknown): PosSyncRequest {
  const out: PosSyncRequest = { mode: null, store: null, list: [], dates: [], errors: [] };
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    out.errors.push('본문은 JSON 객체여야 합니다. 예: { "mode": "daily", "records": [ ... ] }');
    return out;
  }
  const b = body as Record<string, unknown>;
  const m = String(b.mode ?? "").trim().toLowerCase();
  if (!POS_SYNC_MODES.includes(m as PosSyncMode)) {
    out.errors.push(`mode 는 ${POS_SYNC_MODES.join(" · ")} 중 하나여야 합니다.`);
    return out;
  }
  out.mode = m as PosSyncMode;
  if (b.store != null && String(b.store).trim() !== "") out.store = String(b.store).trim();
  if (out.mode === "menu" && Array.isArray(b.dates)) {
    const dates = (b.dates as unknown[]).map((d) => String(d ?? "").trim()).filter(isYmd);
    out.dates = [...new Set(dates)].sort().slice(0, POS_SYNC_MENU_MAX_DATES);
  }
  for (const k of LIST_KEYS[out.mode]) {
    if (Array.isArray(b[k])) { out.list = b[k] as unknown[]; break; }
  }
  if (!out.list.length && looksLikeRecord(out.mode, b)) out.list = [b];
  if (!out.list.length) out.errors.push('보낼 기록이 없습니다. "records": [ ... ] 배열로 보내 주세요.');
  return out;
}

/** 본문의 store(선택)가 토큰의 매장과 같은지. 비어 있으면 통과. */
export function posSyncStoreOf(store: unknown): string | null {
  const s = String(store ?? "").trim();
  if (!s) return null;
  return resolveStoreParam(s) ?? s.toLowerCase();
}

/** 본문의 store(선택)가 토큰 매장과 같으면 true. 비어 있으면 true. */
export function posSyncStoreAllowed(store: unknown, storeId: StoreId): boolean {
  const s = posSyncStoreOf(store);
  return !s || s === storeId;
}

// ── 일별 매출 (mode: "daily") ───────────────────────────────
// 일자별 합계 한 줄 → tx 1건. id·dedupKey 가 날짜마다 고정이라 다시 보내면 덮어쓴다.

/** 일별 tx id(매장 포함). */
export const posSyncDailyId = (storeId: StoreId, date: string) => `firstpos-daily-${storeId}-${date}`;
/** 일별 중복 방지 키 — brief 기준 `firstpos-daily-YYYY-MM-DD`. */
export const posSyncDailyDedupKey = (date: string) => `firstpos-daily-${date}`;

export interface PosSyncChannelAmounts { hall: number; takeout: number; delivery: number }
export interface PosSyncDailyNormalized { txs: Tx[]; errors: string[]; warnings: string[] }

/** 채널 표기(문자열 또는 { hall, takeout, delivery }) → 매출 tx 의 채널과 금액별 내역. */
function channelOf(raw: unknown): { channel: Channel; breakdown?: PosSyncChannelAmounts } | null {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const o = raw as Record<string, unknown>;
    const b: PosSyncChannelAmounts = {
      hall: won(o.hall ?? o.dineIn ?? o["일반"]),
      takeout: won(o.takeout ?? o.pack ?? o["포장"]),
      delivery: won(o.delivery ?? o["배달"]),
    };
    if (!b.hall && !b.takeout && !b.delivery) return null;
    const channel: Channel = b.hall >= b.takeout && b.hall >= b.delivery ? "홀" : b.takeout >= b.delivery ? "포장" : "기타";
    return { channel, breakdown: b };
  }
  const s = String(raw ?? "").trim();
  if (!s) return null;
  // FirstPOS '배달'은 배민·쿠팡이츠 같은 앱 구분이 없으므로 '기타'로 둔다(normalizeChannel 은 '배달'을 홀 fallback 으로 읽는다).
  if (s.includes("배달") && !/배민|쿠팡|요기요|땡겨요/.test(s)) return { channel: "기타" };
  return { channel: normalizeChannel(s, "홀") };
}

/**
 * 일별 매출 검사·변환. 각 줄: { date, netSales, grossSales?, discount?, receipts?, card?, cash?, other?, channel? }
 * - date 필수(YYYY-MM-DD) · netSales 필수(0보다 큰 원)
 * - grossSales 를 빼면 netSales + discount 로 채운다
 * - card·cash·other 합이 netSales 와 다르면 경고만 남기고 저장한다(POS 결제 분류 공백은 원본 그대로 둔다)
 */
export function normalizePosSyncDaily(storeId: StoreId, list: unknown[]): PosSyncDailyNormalized {
  const out: PosSyncDailyNormalized = { txs: [], errors: [], warnings: [] };
  const seen = new Set<string>();
  list.slice(0, POS_SYNC_MAX.daily).forEach((raw, i) => {
    const at = `${i + 1}번째`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) { out.errors.push(`${at}: 일별 매출 형식이 아닙니다.`); return; }
    const r = raw as Record<string, unknown>;
    const date = String(r.date ?? r.day ?? "").trim();
    if (!isYmd(date)) { out.errors.push(`${at}: date 는 YYYY-MM-DD 형식의 실제 날짜여야 합니다.`); return; }
    if (seen.has(date)) { out.errors.push(`${at}(${date}): 같은 날짜가 두 번 있습니다.`); return; }
    seen.add(date);
    const net = parseAmount(r.netSales ?? r.net ?? r.sales);
    if (!(net > 0) || net > 100_000_000_000) { out.errors.push(`${at}(${date}): netSales(실매출)는 0보다 큰 원 단위 숫자여야 합니다.`); return; }
    const discount = parseAmount(r.discount ?? r.totalDiscount);
    if (discount < 0) { out.errors.push(`${at}(${date}): discount(할인)는 0 이상이어야 합니다.`); return; }
    const gross = r.grossSales != null || r.gross != null ? parseAmount(r.grossSales ?? r.gross) : net + discount;
    if (gross - discount !== net) out.warnings.push(`${date}: 총매출 ${ko(gross)}원 − 할인 ${ko(discount)}원이 실매출 ${ko(net)}원과 다릅니다.`);
    const receipts = parseAmount(r.receipts ?? r.count);
    if (receipts < 0) { out.errors.push(`${at}(${date}): receipts(영수건수)는 0 이상이어야 합니다.`); return; }
    const card = parseAmount(r.card ?? r.payCard);
    const cash = parseAmount(r.cash ?? r.payCash);
    const other = parseAmount(r.other ?? r.payOther);
    if (card < 0 || cash < 0 || other < 0) { out.errors.push(`${at}(${date}): card·cash·other 는 0 이상이어야 합니다.`); return; }
    const paid = card + cash + other;
    if (paid > 0 && paid !== net) out.warnings.push(`${date}: 결제수단 합계 ${ko(paid)}원이 실매출 ${ko(net)}원과 ${ko(Math.abs(net - paid))}원 다릅니다.`);
    const ch = channelOf(r.channel ?? r.channels);
    // 매출 tx.pay 는 결제수단 카드의 대표값으로 두고, 정확한 내역은 payBreakdown 에 남긴다.
    const pay = paid > 0 ? (card >= cash + other ? "카드" : cash >= other ? "현금" : "기타") : undefined;
    out.txs.push({
      id: posSyncDailyId(storeId, date), kind: "tx", storeId, dedupKey: posSyncDailyDedupKey(date),
      date, type: "매출", channel: ch?.channel ?? "홀", pay, category: "매장 매출", amount: net,
      discount: discount || undefined, grossSales: gross, receipts,
      payBreakdown: paid > 0 ? { card, cash, other } : undefined,
      channelBreakdown: ch?.breakdown,
      orderNo: `firstpos-daily-${date}`, memo: POS_SYNC_MEMO, posSource: POS_SYNC_SOURCE,
    } as Tx);
  });
  out.txs.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

// ── 월별 종합 (mode: "monthly") ─────────────────────────────
// { year: 2026, month: 12, netSales, grossSales, discount, receipts, ... } → posmonth 기록(id: posmonth-<매장>-YYYY-MM).

const blankTo = (v: unknown, fallback: unknown) => (v == null ? fallback : v);

/** 동기화용 월별 한 줄을 normalizePosMonths 가 읽는 모양(month: YYYY-MM + payment/channel 객체)으로 맞춘다. */
export function posMonthSyncRow(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const r = raw as Record<string, unknown>;
  const out: Record<string, unknown> = { ...r };
  const y = r.year != null && String(r.year).trim() !== "" ? Number(r.year) : null;
  const mRaw = r.month ?? r.mon;
  if (y && (mRaw == null || /^\d{1,2}$/.test(String(mRaw).trim()))) {
    const mo = Number(mRaw);
    out.month = Number.isInteger(y) && mo >= 1 && mo <= 12 ? `${y}-${pad(mo)}` : "";
  } else if (mRaw != null) {
    out.month = mRaw;
  }
  if (r.netSales != null && r.net == null) out.net = r.netSales;
  if (r.grossSales != null && r.gross == null) out.gross = r.grossSales;
  if (r.receipts != null && r.count == null) out.count = r.receipts;
  if (r.days != null && r.businessDays == null) out.businessDays = r.days;
  if (out.payment == null) {
    const flat = [r.card, r.cash, r.cashReceipt, r.other, r.payTotal, r.paymentTotal];
    if (flat.some((v) => v != null)) {
      out.payment = { total: blankTo(r.payTotal, blankTo(r.paymentTotal, 0)), card: r.card, cash: r.cash ?? r.cashSales, cashReceipt: r.cashReceipt ?? r.cashReceiptSales, other: r.other };
    }
  }
  if (out.channel == null) {
    const flat = [r.hall, r.takeout, r.delivery];
    if (flat.some((v) => v != null)) out.channel = { hall: r.hall, takeout: r.takeout, delivery: r.delivery };
  }
  return out;
}

export function adaptPosMonthSyncList(list: unknown[]): unknown[] {
  return list.slice(0, POS_SYNC_MAX.monthly).map(posMonthSyncRow);
}

/** 동기화용 월별 기록 검사·변환. 달·매장마다 id 가 고정이라 다시 보내면 그 달을 덮어쓴다. */
export function normalizePosSyncMonthly(storeId: StoreId, list: unknown[]): { records: PosMonth[]; errors: string[] } {
  return normalizePosMonths(storeId, adaptPosMonthSyncList(list));
}

// ── 메뉴별 판매 (mode: "menu") ──────────────────────────────
// { date, menuName, qty, sales } → menusale 기록. 날짜·메뉴마다 id 가 고정이라 다시 보내면 덮어쓴다(식자재 소요·원가 분석용).

export const posSyncMenuId = (storeId: StoreId, date: string, menu: string) => `firstpos-menu-${storeId}-${date}-${shortHash(menu.trim())}`;
export const posSyncMenuPrefix = (storeId: StoreId, date: string) => `firstpos-menu-${storeId}-${date}-`;
export const posSyncMenuDedupKey = (storeId: StoreId, date: string, menu: string) => `firstpos-menu:${storeId}:${date}:${menu.trim()}`;
/** menu 요청 본문의 dates(지울 날짜) 상한. */
export const POS_SYNC_MENU_MAX_DATES = 400;

/**
 * menu 동기화에서 새로 쓰기 전에 지울 날짜 목록 = records 에 담긴 날짜 + 요청의 dates(선택).
 * dates 덕분에 그날 매출이 0이어(records 에 줄이 없어) 옛 기록이 남는 날도 지워진다.
 */
export function posSyncMenuClearDates(datesFromRecords: readonly string[], extraDates: readonly string[] = []): string[] {
  return [...new Set([...datesFromRecords, ...extraDates].filter(isYmd))].sort();
}

export interface PosSyncMenuNormalized { menus: MenuSale[]; dates: string[]; errors: string[] }

/**
 * 메뉴별 판매 검사·변환. 각 줄: { date, menuName, qty, sales? }
 * 같은 날짜·메뉴가 두 번 오면 수량·매출을 합친다(같은 파일을 다시 보내도 결과가 같다).
 */
export function normalizePosSyncMenu(storeId: StoreId, list: unknown[]): PosSyncMenuNormalized {
  const errors: string[] = [];
  const by = new Map<string, MenuSale>();
  const dates = new Set<string>();
  list.slice(0, POS_SYNC_MAX.menu).forEach((raw, i) => {
    const at = `${i + 1}번째`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) { errors.push(`${at}: 메뉴별 판매 형식이 아닙니다.`); return; }
    const r = raw as Record<string, unknown>;
    const date = String(r.date ?? r.day ?? "").trim();
    if (!isYmd(date)) { errors.push(`${at}: date 는 YYYY-MM-DD 형식의 실제 날짜여야 합니다.`); return; }
    const menu = String(r.menuName ?? r.menu ?? r.name ?? "").trim().slice(0, 80);
    if (!menu) { errors.push(`${at}(${date}): menuName(메뉴명)이 없습니다.`); return; }
    const qty = parseAmount(r.qty ?? r.quantity ?? r.count);
    if (!(qty > 0) || qty > 1_000_000) { errors.push(`${at}(${date}/${menu}): qty(수량)는 0보다 큰 숫자여야 합니다.`); return; }
    const sales = parseAmount(r.sales ?? r.amount ?? r.salesAmount);
    if (sales < 0) { errors.push(`${at}(${date}/${menu}): sales(매출)는 0 이상이어야 합니다.`); return; }
    dates.add(date);
    const id = posSyncMenuId(storeId, date, menu);
    const prev = by.get(id);
    if (prev) { prev.qty += qty; prev.amount += sales; return; }
    by.set(id, {
      id, kind: "menusale", storeId, dedupKey: posSyncMenuDedupKey(storeId, date, menu),
      date, menu, qty, amount: sales, posSource: POS_SYNC_SOURCE,
    } as MenuSale);
  });
  const menus = [...by.values()].sort((a, b) => a.date.localeCompare(b.date) || a.menu.localeCompare(b.menu));
  return { menus, dates: [...dates].sort(), errors };
}

// ── 시간대별 매출 (mode: "hourly") ─────────────────────────────
// { date, hour(0~23), netSales, count } → poshourly 기록. 날짜·시간마다 id 가 고정이라 다시 보내면 덮어쓴다.
// FirstPOS 당일매출상세현황(000183)의 영수증별 시각을 합쳐 보내거나, 시간대별 매출 표(모바일 mob_sale_time010.do)를 그대로 보낸다.

export const posSyncHourlyId = (storeId: StoreId, date: string, hour: number) => `firstpos-hourly-${storeId}-${date}-${pad(hour)}`;
export const posSyncHourlyDedupKey = (storeId: StoreId, date: string, hour: number) => `firstpos-hourly:${storeId}:${date}:${pad(hour)}`;

/**
 * 시간대 표기 → 0~23 정수. '18' · '18시' · '18:30' · '18시~19시' · '1830' · '오후 6시' 를 읽는다. 못 읽으면 null.
 */
export function parseSyncHour(v: unknown): number | null {
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return null;
    const h = Math.trunc(v);
    return h >= 0 && h <= 23 ? h : null;
  }
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (/^\d{3,4}$/.test(s)) {
    const h = Math.floor(Number(s) / 100);
    return h >= 0 && h <= 23 ? h : null;
  }
  const m = /^(오전|오후)?\s*(\d{1,2})\s*(?:[:시]|$)/.exec(s);
  if (!m) return null;
  let h = Number(m[2]);
  if (m[1] === "오후" && h < 12) h += 12;
  if (m[1] === "오전" && h === 12) h = 0;
  return h >= 0 && h <= 23 ? h : null;
}

export interface PosSyncHourlyNormalized { rows: PosHourly[]; dates: string[]; errors: string[] }

/**
 * 시간대별 매출 검사·변환. 각 줄: { date, hour, netSales, count? }
 * - date 필수(YYYY-MM-DD) · hour 필수(0~23) · netSales 는 0 이상의 원
 * - netSales 와 count 가 둘 다 0 인 줄은 쓰지 않는다(보고서의 빈 시간대)
 * - 같은 날짜·시간이 두 번 오면 오류로 거른다(합치지 않는다 — 이중 합산 방지)
 */
export function normalizePosSyncHourly(storeId: StoreId, list: unknown[]): PosSyncHourlyNormalized {
  const rows: PosHourly[] = [];
  const errors: string[] = [];
  const dates = new Set<string>();
  const seen = new Set<string>();
  list.slice(0, POS_SYNC_MAX.hourly).forEach((raw, i) => {
    const at = `${i + 1}번째`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) { errors.push(`${at}: 시간대별 매출 형식이 아닙니다.`); return; }
    const r = raw as Record<string, unknown>;
    const date = String(r.date ?? r.day ?? "").trim();
    if (!isYmd(date)) { errors.push(`${at}: date 는 YYYY-MM-DD 형식의 실제 날짜여야 합니다.`); return; }
    const hour = parseSyncHour(r.hour ?? r.time ?? r.hourOfDay ?? r.hh);
    if (hour == null) { errors.push(`${at}(${date}): hour(시간대)는 0~23시여야 합니다.`); return; }
    const key = `${date}#${hour}`;
    if (seen.has(key)) { errors.push(`${at}(${date} ${pad(hour)}시): 같은 날짜·시간대가 두 번 있습니다.`); return; }
    seen.add(key);
    const net = parseAmount(r.netSales ?? r.net ?? r.sales ?? r.amount);
    if (!(net >= 0) || net > 100_000_000_000) { errors.push(`${at}(${date} ${pad(hour)}시): netSales(시간대 실매출)는 0 이상의 원 단위 숫자여야 합니다.`); return; }
    const count = parseAmount(r.count ?? r.receipts ?? r.cnt);
    if (!(count >= 0)) { errors.push(`${at}(${date} ${pad(hour)}시): count(영수건수)는 0 이상이어야 합니다.`); return; }
    const discount = parseAmount(r.discount ?? r.totalDiscount);
    if (discount < 0) { errors.push(`${at}(${date} ${pad(hour)}시): discount(할인)는 0 이상이어야 합니다.`); return; }
    const grossRaw = r.grossSales ?? r.gross;
    const gross = grossRaw != null && String(grossRaw).trim() !== "" ? parseAmount(grossRaw) : net + discount;
    if (gross < 0) { errors.push(`${at}(${date} ${pad(hour)}시): grossSales(총매출)는 0 이상이어야 합니다.`); return; }
    const card = parseAmount(r.card);
    const cash = parseAmount(r.cash);
    const other = parseAmount(r.other);
    if (card < 0 || cash < 0 || other < 0) { errors.push(`${at}(${date} ${pad(hour)}시): card·cash·other 는 0 이상이어야 합니다.`); return; }
    if (net === 0 && count === 0) return; // 보고서의 빈 시간대는 저장하지 않는다
    dates.add(date);
    const rec: PosHourly = {
      id: posSyncHourlyId(storeId, date, hour), kind: "poshourly", storeId,
      dedupKey: posSyncHourlyDedupKey(storeId, date, hour),
      date, hour, net, count, gross, discount: discount || undefined,
      card: r.card != null ? card : undefined, cash: r.cash != null ? cash : undefined, other: r.other != null ? other : undefined,
      posSource: POS_SYNC_SOURCE, source: "firstpos",
    };
    rows.push(rec);
  });
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.hour - b.hour);
  return { rows, dates: [...dates].sort(), errors };
}
