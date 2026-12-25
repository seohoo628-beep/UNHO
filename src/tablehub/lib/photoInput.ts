// 사진·캡처 자동 입력(예약·고객 / 식자재·원가 / 근무 스케줄) 공용 모듈.
// AI(서버 액션 thReadPhoto)가 사진에서 읽어 준 JSON을 화면에서 쓸 형태로 다듬고,
// 기존 기록과 견줘 중복 의심을 표시한 뒤 저장할 기록을 만든다(순수 함수).
import type { Ingredient, Reservation, Shift, Staff, StoreId } from "./types";
import { addDays } from "./finance";
import { parseDateTime, parseTime } from "./importer";
import { wonOf } from "./receiptSales";

export type PhotoKind = "reservation" | "ingredient" | "shift";

/** 예약 한 건 — 사진·캡처에서 읽은 값. */
export interface PhotoReservation { date: string; time: string; name: string; party: number; phone: string; channel: string; request: string; resvNo: string }
/** 식자재 한 품목 — 거래명세서·발주서·메모장·화이트보드에서 읽은 값. */
export interface PhotoIngredient { name: string; unit: string; qty: number; unitPrice: number; vendor: string; expiry: string; category: string }
/** 근무 한 줄 — 달력·엑셀·메모장·카톡 근무표에서 읽은 값. */
export interface PhotoShiftRow { date: string; staffName: string; start: string; end: string; breakMin: number }

export interface PhotoRead<T> { items: T[]; unsure: string[] }

export const PHOTO_CHANNELS = ["캐치테이블", "네이버", "카카오", "전화", "방문", "테이블링", "인스타그램", "기타"] as const;
export const ING_CATEGORIES = ["육류", "수산", "채소", "곡물", "유제품", "면류", "소스·양념", "주류", "음료", "소모품", "기타"] as const;

export const normKey = (s: unknown) => String(s ?? "").replace(/\s+/g, "").toLowerCase();
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const str = (v: unknown, max = 80) => (v == null ? "" : String(v)).replace(/\s+/g, " ").trim().slice(0, max);

/** "1.5", "1,500원", "2박스" 같은 수량 표기 → 숫자(소수 셋째 자리까지). */
export function decimalOf(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? Math.max(0, round3(v)) : 0;
  const m = String(v ?? "").replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  if (!m) return 0;
  const n = Number(m[0]);
  return Number.isFinite(n) ? Math.max(0, round3(n)) : 0;
}

function itemsOf(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    for (const k of ["items", "reservations", "ingredients", "shifts", "list", "rows"]) if (Array.isArray(o[k])) return o[k] as unknown[];
  }
  return [];
}

/** AI가 unsure 배열에 적어 준 "흐리거나 추정한 필드" 목록. */
export function readUnsure(raw: unknown): string[] {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return Array.isArray(o.unsure) ? (o.unsure as unknown[]).filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim()).slice(0, 12) : [];
}

/** "오늘/내일/모레" 또는 다양한 날짜 표기 → YYYY-MM-DD. 못 읽으면 "". */
export function resolvePhotoDate(v: unknown, year: number, today?: string): string {
  const s = String(v ?? "").trim();
  if (!s) return "";
  if (today) {
    if (/^오늘/.test(s)) return today;
    if (/^내일|^명일/.test(s)) return addDays(today, 1);
    if (/^모레/.test(s)) return addDays(today, 2);
    if (/^어제/.test(s)) return addDays(today, -1);
  }
  return parseDateTime(s, year)?.date ?? "";
}

/** 예약 유입 채널을 앱에서 쓰는 이름으로 맞춘다. */
export function normalizePhotoChannel(v: unknown): string {
  const s = str(v, 30);
  if (!s) return "기타";
  if (/캐치/.test(s)) return "캐치테이블";
  if (/네이버|naver/i.test(s)) return "네이버";
  if (/카카오|톡|kakao/i.test(s)) return "카카오";
  if (/테이블링/.test(s)) return "테이블링";
  if (/인스타|instagram/i.test(s)) return "인스타그램";
  if (/전화|tel/i.test(s)) return "전화";
  if (/방문|현장|walk/i.test(s)) return "방문";
  return "기타";
}

/** 직원 이름 정리: "김지은(홀)" → "김지은", "김지은 님" → "김지은". */
export function cleanStaffName(v: string): string {
  return String(v ?? "").replace(/\(.*?\)|\[.*?\]/g, " ").replace(/\s*(님|씨)$/g, "").replace(/\s+/g, " ").trim().slice(0, 30);
}

const CATEGORY_WORDS: [string, string[]][] = [
  ["육류", ["한우", "소고기", "쇠고기", "등심", "안심", "채끝", "삼겹", "목살", "앞다리", "우삼겹", "돼지", "생닭", "닭", "계육", "정육", "사골", "베이컨", "소시지", "햄", "양갈비", "갈비"]],
  ["수산", ["생선", "고등어", "오징어", "새우", "조개", "해물", "연어", "참치", "광어", "우럭", "굴", "낙지", "문어", "멸치", "꽃게", "전복"]],
  ["채소", ["대파", "쪽파", "양파", "마늘", "배추", "고추", "당근", "감자", "양배추", "상추", "깻잎", "버섯", "오이", "토마토", "생강", "브로콜리", "시금치", "콩나물", "깐마늘", "청양", "애호박", "호박"]],
  ["곡물", ["쌀", "밀가루", "보리", "현미", "찹쌀", "곡물", "전분", "떡"]],
  ["유제품", ["우유", "치즈", "버터", "생크림", "요거트", "요구르트", "크림"]],
  ["면류", ["파스타", "우동", "소면", "라면", "당면", "국수", "스파게티", "면"]],
  ["소스·양념", ["소스", "간장", "된장", "고추장", "식초", "기름", "소금", "설탕", "후추", "마요", "케첩", "양념", "카레", "고춧가루", "조미료", "물엿", "액젓", "다시다"]],
  ["주류", ["소주", "맥주", "와인", "막걸리", "위스키", "청하", "하이볼", "전통주"]],
  ["음료", ["콜라", "사이다", "주스", "탄산", "생수", "커피", "코코넛워터", "음료", "워터", "티"]],
  ["소모품", ["봉투", "용기", "컵", "냅킨", "빨대", "장갑", "세제", "행주", "수세미", "호일", "랩", "키친타올", "위생", "마스크"]],
];

/** 품목 이름만 보고 분류를 짐작한다. */
export function guessCategory(name: string): string {
  const s = String(name ?? "");
  for (const [cat, words] of CATEGORY_WORDS) if (words.some((w) => s.includes(w))) return cat;
  return "기타";
}

/** 예약 사진 인식 결과를 다듬는다. */
export function normalizePhotoReservations(raw: unknown, opts: { year?: number; today?: string } = {}): PhotoRead<PhotoReservation> {
  const year = opts.year ?? new Date().getFullYear();
  const items: PhotoReservation[] = [];
  for (const v of itemsOf(raw)) {
    const x = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    const dt = parseDateTime(String(x.date ?? ""), year);
    const date = resolvePhotoDate(x.date, year, opts.today) || dt?.date || "";
    const time = parseTime(x.time) || dt?.time || "";
    const name = str(x.name ?? x.예약자 ?? x.예약자명 ?? x.customer, 30).replace(/님$/, "").trim();
    const party = Math.max(0, Math.min(99, Math.round(decimalOf(x.party ?? x.인원 ?? x.count))));
    const phoneRaw = String(x.phone ?? x.연락처 ?? x.tel ?? "").replace(/\D/g, "");
    const request = str(x.request ?? x.요청 ?? x.memo ?? x.메모 ?? x.note, 80);
    const resvNo = str(x.resvNo ?? x.예약번호 ?? x.no, 24).replace(/\s/g, "");
    if (!name && !date) continue;
    // 문자를 받을 휴대폰 번호만 남긴다(지역번호·내선 등은 버림).
    const phone = /^01[016789]\d{7,8}$/.test(phoneRaw) ? phoneRaw : "";
    items.push({ date, time, name, party, phone, channel: normalizePhotoChannel(x.channel ?? x.채널), request, resvNo });
  }
  return { items, unsure: readUnsure(raw) };
}

/** 식자재 사진 인식 결과를 다듬는다. 단가가 없으면 금액÷수량으로 계산한다. */
export function normalizePhotoIngredients(raw: unknown, opts: { year?: number } = {}): PhotoRead<PhotoIngredient> {
  const year = opts.year ?? new Date().getFullYear();
  const items: PhotoIngredient[] = [];
  for (const v of itemsOf(raw)) {
    const x = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    const name = str(x.name ?? x.품목 ?? x.item ?? x.품명, 40);
    if (!name) continue;
    const unit = str(x.unit ?? x.단위, 8).replace(/\s+/g, "");
    let qty = decimalOf(x.qty ?? x.수량);
    let unitPrice = wonOf(x.unitPrice ?? x.단가);
    const amount = wonOf(x.amount ?? x.금액);
    if (!unitPrice && amount > 0 && qty > 0) unitPrice = Math.round(amount / qty);
    if (!qty && amount > 0 && unitPrice > 0) qty = round3(amount / unitPrice);
    const vendor = str(x.vendor ?? x.거래처 ?? x.상호, 30);
    const expiry = resolvePhotoDate(x.expiry ?? x.소비기한 ?? x.유통기한 ?? x.until, year);
    const catRaw = str(x.category ?? x.분류, 12);
    const category = (ING_CATEGORIES as readonly string[]).includes(catRaw) ? catRaw : guessCategory(name);
    items.push({ name, unit, qty, unitPrice, vendor, expiry, category });
  }
  return { items, unsure: readUnsure(raw) };
}

/** 근무표 사진 인식 결과를 다듬는다. "10:00~18:00"처럼 한 칸에 적혀도 나눈다. */
export function normalizePhotoShifts(raw: unknown, opts: { year?: number; today?: string } = {}): PhotoRead<PhotoShiftRow> {
  const year = opts.year ?? new Date().getFullYear();
  const items: PhotoShiftRow[] = [];
  for (const v of itemsOf(raw)) {
    const x = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    const date = resolvePhotoDate(x.date ?? x.날짜 ?? x.day, year, opts.today);
    const staffName = cleanStaffName(str(x.staffName ?? x.staff ?? x.name ?? x.이름 ?? x.직원 ?? x.직원명, 30));
    let start = parseTime(x.start ?? x.시작 ?? x.from);
    let end = parseTime(x.end ?? x.종료 ?? x.to);
    const range = String(x.time ?? x.시간 ?? "").split(/[~\-–—]/).map((s) => s.trim()).filter(Boolean);
    if ((!start || !end) && range.length >= 2) { start = start || parseTime(range[0]); end = end || parseTime(range[1]); }
    const breakMin = Math.max(0, Math.min(240, Math.round(decimalOf(x.breakMin ?? x.휴게 ?? x.break))));
    if (!date && !staffName) continue;
    items.push({ date, staffName, start, end, breakMin });
  }
  return { items, unsure: readUnsure(raw) };
}

/** 이름으로 직원을 찾는다. 공백을 무시한 완전 일치 → 하나만 걸리는 부분 일치. */
export function matchStaff<T extends Pick<Staff, "id" | "name">>(staff: T[], raw: string): T | undefined {
  const q = normKey(cleanStaffName(raw));
  if (!q) return undefined;
  const exact = staff.find((s) => normKey(s.name) === q);
  if (exact) return exact;
  const hits = staff.filter((s) => { const n = normKey(s.name); return n.includes(q) || q.includes(n); });
  return hits.length === 1 ? hits[0] : undefined;
}

/** 이름으로 기존 식자재를 찾는다. 공백을 무시한 완전 일치 → 하나만 걸리는 부분 일치. */
export function matchIngredient<T extends Pick<Ingredient, "id" | "name">>(ings: T[], raw: string): T | undefined {
  const q = normKey(raw);
  if (!q) return undefined;
  const exact = ings.find((i) => normKey(i.name) === q);
  if (exact) return exact;
  const hits = ings.filter((i) => { const n = normKey(i.name); return n.includes(q) || q.includes(n); });
  return hits.length === 1 ? hits[0] : undefined;
}

/** 예약 중복 의심 키: 같은 매장·날짜·시간·이름. */
export function reservationDupKey(storeId: string, r: Pick<PhotoReservation, "date" | "time" | "name">): string {
  if (!r.date || !r.name.trim()) return "";
  return `${storeId}|${r.date}|${r.time}|${normKey(r.name)}`;
}

/** 이미 있는 예약 또는 같은 사진 안의 앞줄과 겹치면 true(중복 의심). */
export function reservationDupFlags(rows: Pick<PhotoReservation, "date" | "time" | "name">[], existing: Pick<Reservation, "storeId" | "date" | "time" | "name">[], storeId: string): boolean[] {
  const seen = new Set(existing.map((r) => reservationDupKey(r.storeId, r)).filter(Boolean));
  return rows.map((r) => {
    const k = reservationDupKey(storeId, r);
    if (!k) return false;
    const dup = seen.has(k);
    seen.add(k);
    return dup;
  });
}

/** 같은 사진 안에서 같은 이름이 두 번째로 나오면 true. */
export function ingredientDupFlags(rows: Pick<PhotoIngredient, "name">[]): boolean[] {
  const seen = new Set<string>();
  return rows.map((r) => {
    const k = normKey(r.name);
    if (!k) return false;
    const dup = seen.has(k);
    seen.add(k);
    return dup;
  });
}

export interface ShiftDupFlag { existing: boolean; dup: boolean }
/** 기존 근무가 있는 날(덮어쓰기)과 사진 안에서 같은 직원·날짜가 두 번 나온 경우를 표시한다. */
export function shiftDupFlags(rows: Pick<PhotoShiftRow, "date">[], staffIds: (string | undefined)[], existing: Pick<Shift, "staffId" | "date">[]): ShiftDupFlag[] {
  const have = new Set(existing.map((s) => `${s.staffId}|${s.date}`));
  const seen = new Set<string>();
  return rows.map((r, i) => {
    const sid = staffIds[i];
    if (!sid || !r.date) return { existing: false, dup: false };
    const k = `${sid}|${r.date}`;
    const ex = have.has(k), dup = seen.has(k);
    seen.add(k);
    return { existing: ex, dup };
  });
}

/** 미리보기에서 체크한 예약을 저장할 기록으로 바꾼다. 이미 있는 dedupKey 는 dup 으로 센다. */
export function buildPhotoReservations(storeId: StoreId, rows: (PhotoReservation & { on: boolean })[], existing: Pick<Reservation, "id" | "dedupKey">[], newId: () => string): { fresh: Reservation[]; dup: number } {
  const have = new Set(existing.map((r) => r.dedupKey).filter((k): k is string => !!k));
  const fresh: Reservation[] = [];
  let dup = 0;
  for (const r of rows) {
    if (!r.on || !r.name.trim() || !r.date) continue;
    const phone = r.phone.replace(/\D/g, "");
    const dedupKey = r.resvNo ? `reservation:${storeId}:${r.resvNo}` : `reservation:${storeId}:${r.date}:${r.time}:${r.name}:${phone.slice(-4)}`;
    if (have.has(dedupKey)) { dup++; continue; }
    have.add(dedupKey);
    fresh.push({
      id: newId(), kind: "reservation", storeId, date: r.date, time: r.time, name: r.name.trim(),
      phone: phone || undefined, party: r.party || 1, channel: r.channel || "기타", request: r.request || undefined,
      status: "확정", resvNo: r.resvNo || undefined, dedupKey,
    });
  }
  return { fresh, dup };
}

export interface IngredientDraft extends Pick<PhotoIngredient, "name" | "unit" | "qty" | "unitPrice" | "vendor" | "expiry" | "category"> { matchId?: string }

/**
 * 체크한 식자재를 재고에 반영한다.
 * matchId 가 있으면 기존 품목의 재고를 더하고(단가가 바뀌면 직전 단가를 prevPrice 로 남김) 거래처·소비기한을 채운다.
 * 없으면 새 품목을 만든다. 같은 품목이 여러 줄이면 차례로 더한다.
 */
export function applyPhotoIngredients(ings: Ingredient[], storeId: StoreId, rows: IngredientDraft[], newId: () => string): Ingredient[] {
  const work = new Map(ings.filter((i) => i.storeId === storeId).map((i) => [i.id, { ...i }]));
  const out: Ingredient[] = [];
  const seen = new Set<string>();
  const createdByName = new Map<string, Ingredient>();
  for (const r of rows) {
    const name = r.name.trim();
    if (!name) continue;
    // 기존 품목으로 고른 줄은 그 품목, 아니면 이 사진에서 먼저 만든 같은 이름의 새 품목에 더한다.
    let cur = r.matchId ? work.get(r.matchId) : createdByName.get(normKey(name));
    if (cur) {
      cur.stock = round3(cur.stock + (r.qty || 0));
      if (r.unitPrice > 0 && r.unitPrice !== cur.unitPrice) { cur.prevPrice = cur.unitPrice; cur.unitPrice = r.unitPrice; }
      if (r.vendor && !cur.vendor) cur.vendor = r.vendor;
      if (r.expiry) cur.expiry = r.expiry;
      if (r.unit) cur.unit = r.unit;
      if (r.category) cur.category = r.category;
      cur.name = name;
      if (!seen.has(cur.id)) { seen.add(cur.id); out.push(cur); }
    } else {
      const next: Ingredient = {
        id: newId(), kind: "ingredient", storeId, name, category: r.category || guessCategory(name), unit: r.unit || "개",
        stock: r.qty || 0, safety: 0, unitPrice: r.unitPrice || 0, vendor: r.vendor || undefined, expiry: r.expiry || undefined,
      };
      work.set(next.id, next);
      createdByName.set(normKey(name), next);
      seen.add(next.id);
      out.push(next);
    }
  }
  return out;
}

/** 체크한 근무를 저장할 기록으로 바꾼다. 같은 직원·날짜의 기존 근무가 있으면 덮어쓴다. */
export function buildPhotoShifts(rows: (PhotoShiftRow & { staffId: string })[], staff: Pick<Staff, "id" | "storeId">[], existing: Shift[], newId: () => string): { save: Shift[]; overwrite: number } {
  const byId = new Map(staff.map((s) => [s.id, s]));
  const have = new Map(existing.map((s) => [`${s.staffId}|${s.date}`, s]));
  const out = new Map<string, Shift>();
  for (const r of rows) {
    const st = byId.get(r.staffId);
    if (!st || !r.date || !/^\d{2}:\d{2}$/.test(r.start) || !/^\d{2}:\d{2}$/.test(r.end)) continue;
    const key = `${r.staffId}|${r.date}`;
    const cur = have.get(key) ?? out.get(key);
    const breakMin = r.breakMin > 0 ? Math.round(r.breakMin) : undefined;
    const rec: Shift = cur
      ? { ...cur, start: r.start, end: r.end, breakMin }
      : { id: newId(), kind: "shift", storeId: st.storeId, staffId: r.staffId, date: r.date, start: r.start, end: r.end, ...(breakMin ? { breakMin } : {}) };
    out.set(key, rec);
  }
  let overwrite = 0;
  for (const key of out.keys()) if (have.has(key)) overwrite++;
  return { save: [...out.values()], overwrite };
}

// ── 체험 화면 예시 결과(자동 인식을 하지 않을 때 흐름을 보여 준다) ──────────────
export function samplePhotoReservations(today: string): PhotoReservation[] {
  return [
    { date: addDays(today, 1), time: "18:30", name: "김하늘", party: 4, phone: "", channel: "캐치테이블", request: "창가 자리 부탁드립니다", resvNo: "" },
    { date: addDays(today, 1), time: "19:00", name: "박준서", party: 2, phone: "", channel: "네이버", request: "기념일 케이크 준비", resvNo: "" },
    { date: addDays(today, 2), time: "20:00", name: "이서윤", party: 6, phone: "01000000000", channel: "전화", request: "유아 의자 1개", resvNo: "" },
    { date: today, time: "19:00", name: "박예시", party: 6, phone: "01000004444", channel: "네이버", request: "이미 같은 예약이 있는 경우(중복 의심)", resvNo: "" },
  ];
}

export function samplePhotoIngredients(today: string): PhotoIngredient[] {
  return [
    { name: "한우 등심", unit: "kg", qty: 10, unitPrice: 78000, vendor: "예시 축산", expiry: "", category: "육류" },
    { name: "생닭", unit: "마리", qty: 20, unitPrice: 4800, vendor: "예시 계육", expiry: "", category: "육류" },
    { name: "대파", unit: "단", qty: 5, unitPrice: 3000, vendor: "예시 식자재", expiry: addDays(today, 5), category: "채소" },
    { name: "대파", unit: "단", qty: 3, unitPrice: 3000, vendor: "예시 식자재", expiry: "", category: "채소" },
  ];
}

export function samplePhotoShifts(today: string): PhotoShiftRow[] {
  return [
    { date: addDays(today, 1), staffName: "예시 직원 A", start: "17:00", end: "23:00", breakMin: 0 },
    { date: addDays(today, 1), staffName: "예시 매니저 B", start: "11:00", end: "20:00", breakMin: 30 },
    { date: addDays(today, 2), staffName: "예시 직원 A", start: "17:00", end: "23:00", breakMin: 0 },
    { date: addDays(today, 3), staffName: "김신규", start: "10:00", end: "15:00", breakMin: 0 },
  ];
}

/** 화면에서 "흐리거나 추정한 칸" 안내에 쓰는 필드 이름. */
export const PHOTO_UNSURE_LABEL: Record<string, string> = {
  date: "날짜", time: "시간", name: "이름", party: "인원", phone: "연락처", channel: "채널", request: "요청",
  unit: "단위", qty: "수량", unitPrice: "단가", vendor: "거래처", expiry: "소비기한", category: "분류",
  staffName: "직원 이름", start: "시작", end: "종료", breakMin: "휴게", items: "품목",
};
