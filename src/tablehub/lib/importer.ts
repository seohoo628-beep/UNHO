// 통합 가져오기 엔진(순수 함수). 엑셀·CSV 표 → 열 매핑 → 정규화 → 중복 판정.
import type { Channel, FieldKey, StoreId, Template } from "./types";
import { suggestExpenseCategory } from "./bankExpense";

export type Grid = (string | number | null | undefined)[][];
export type ImportTarget = Template["target"];

// 필드별 머리글 동의어. 앞에 있을수록 우선한다.
export const SYNONYMS: Record<FieldKey, string[]> = {
  date: ["거래일시", "결제일시", "주문일시", "승인일시", "매출일시", "판매일시", "거래일자", "판매일자", "판매일", "입고일", "납품일", "매입일", "거래일", "결제일", "주문일", "승인일", "매출일", "영업일", "일자", "날짜", "예약일시", "예약일", "방문일", "작성일", "date"],
  time: ["거래시간", "결제시간", "주문시간", "승인시간", "판매시간", "주문시각", "결제시각", "예약시간", "시간", "시각", "time"],
  amount: ["실결제금액", "결제금액", "주문금액", "합계(부가세포함)", "공급대가", "승인금액", "매출금액", "실매출", "총매출", "합계금액", "판매금액", "거래금액", "출금액", "출금", "금액", "합계", "매출", "amount"],
  pay: ["결제수단", "결제방법", "결제구분", "카드사", "매입사", "지불수단"],
  channel: ["채널", "주문채널", "판매채널", "주문경로", "유입경로", "예약경로", "플랫폼"],
  orderNo: ["주문번호", "승인번호", "거래번호", "영수증번호", "영수번호", "판매번호", "예약번호", "전표번호", "명세서번호", "거래명세서번호"],
  fee: ["수수료합계", "총수수료", "수수료", "중개이용료", "차감금액"],
  settle: ["정산예정금액", "정산예정액", "입금예정금액", "정산금액", "입금금액", "지급액"],
  // 은행 출금 전용 가져오기: 입금금액 열은 금액으로 쓰지 않고, "입금 거래(지출 아님)"를 가려내는 데만 쓴다.
  deposit: ["입금금액", "입금액", "입금"],
  settleDate: ["정산예정일", "입금예정일", "정산일", "지급일"],
  menu: ["메뉴명", "상품명", "품목명", "메뉴", "상품", "품목"],
  qty: ["판매수량", "주문수량", "수량", "qty"],
  memo: ["적요", "내용", "비고", "메모", "거래내용", "기재내용"],
  vendor: ["거래처", "가맹점명", "상호", "받는분", "보낸분", "거래처명"],
  category: ["분류", "계정과목", "카테고리", "구분"],
  name: ["예약자명", "예약자", "고객명", "주문자", "작성자", "닉네임", "이름", "성명"],
  phone: ["연락처", "전화번호", "휴대폰", "핸드폰", "휴대전화"],
  party: ["인원수", "인원", "예약인원", "방문인원"],
  request: ["요청사항", "요청", "고객요청", "특이사항"],
  rating: ["별점", "평점", "점수"],
  body: ["리뷰내용", "리뷰", "후기", "본문"],
  item: ["품목명", "품명", "자재명", "상품명", "품목", "상품", "식자재", "item"],
  unit: ["단위", "규격", "unit"],
  unitPrice: ["단가", "매입단가", "공급단가", "unitprice"],
};

export const TARGET_FIELDS: Record<ImportTarget, { required: FieldKey[]; optional: FieldKey[] }> = {
  "tx-sales": { required: ["date", "amount"], optional: ["time", "pay", "channel", "orderNo", "fee", "settle", "settleDate", "menu", "qty", "memo"] },
  "tx-expense": { required: ["date", "amount"], optional: ["time", "vendor", "category", "memo", "orderNo", "pay", "deposit"] },
  // 품목형 매입: 한 줄이 품목 하나. 같은 날·같은 거래처(·같은 명세서 번호) 줄을 매입 한 건으로 묶는다.
  "tx-purchase": { required: ["date", "vendor", "item"], optional: ["qty", "unit", "unitPrice", "amount", "orderNo", "category", "memo"] },
  menusale: { required: ["date", "menu", "qty"], optional: ["amount"] },
  reservation: { required: ["date", "name"], optional: ["time", "phone", "party", "channel", "request", "orderNo"] },
  review: { required: ["body"], optional: ["date", "rating", "channel", "name"] },
};

export const FIELD_LABEL: Record<FieldKey, string> = {
  date: "일자", time: "시각", amount: "금액", pay: "결제수단", channel: "채널", orderNo: "주문·승인번호", fee: "수수료",
  settle: "정산예정액", settleDate: "정산예정일", deposit: "입금액(출금 전용)", menu: "메뉴명", qty: "수량", memo: "메모", vendor: "거래처", category: "분류",
  name: "이름", phone: "연락처", party: "인원", request: "요청사항", rating: "별점", body: "리뷰 본문",
  item: "품목", unit: "단위", unitPrice: "단가",
};

/** 품목형 매입 양식(머리글 + 예시 2줄). 엑셀에서 그대로 열린다. */
export const PURCHASE_TEMPLATE: (string | number)[][] = [
  ["일자", "거래처", "품목", "수량", "단위", "단가", "금액", "분류", "명세서번호", "메모"],
  ["2026-12-24", "예시상회", "삼겹살", 10, "kg", 18000, 180000, "식자재", "A-001", ""],
  ["2026-12-24", "예시상회", "목살", 5, "kg", 16000, 80000, "식자재", "A-001", ""],
];

const norm = (v: unknown) => String(v ?? "").replace(/\s+/g, "").replace(/[()\[\]·_\-/:]/g, "").toLowerCase();

/** 머리글 행을 찾는다: 앞 15행 중 알려진 머리글이 가장 많이 걸리는 행. */
export function findHeaderRow(grid: Grid): number {
  const all = new Set(Object.values(SYNONYMS).flat().map(norm));
  let best = 0, bestScore = -1;
  for (let i = 0; i < Math.min(grid.length, 15); i++) {
    const row = grid[i] ?? [];
    const score = row.filter((c) => { const n = norm(c); return n && (all.has(n) || [...all].some((a) => a.length >= 2 && n.includes(a))); }).length;
    if (score > bestScore) { best = i; bestScore = score; }
  }
  return best;
}

export function headersOf(grid: Grid, headerRow: number): string[] {
  return (grid[headerRow] ?? []).map((c) => String(c ?? "").trim());
}

export function signatureOf(headers: string[]): string {
  return headers.map(norm).filter(Boolean).join("|");
}

/** 머리글에서 필드 매핑을 추정한다. 정확히 같은 이름 → 포함하는 이름 순. */
export function guessMapping(headers: string[], target: ImportTarget): Partial<Record<FieldKey, string>> {
  const { required, optional } = TARGET_FIELDS[target];
  const used = new Set<string>();
  const out: Partial<Record<FieldKey, string>> = {};
  const hs = headers.filter(Boolean);
  for (const pass of ["exact", "contains"] as const) {
    for (const f of [...required, ...optional]) {
      if (out[f]) continue;
      for (const syn of SYNONYMS[f]) {
        const s = norm(syn);
        const hit = hs.find((h) => !used.has(h) && (pass === "exact" ? norm(h) === s : norm(h).includes(s)));
        if (hit) { out[f] = hit; used.add(hit); break; }
      }
    }
  }
  return out;
}

export function parseAmount(v: unknown): number {
  if (typeof v === "number") return Math.round(v);
  const s = String(v ?? "").trim();
  if (!s) return 0;
  const neg = /^\(.*\)$/.test(s) || /^[-−▲△]/.test(s);
  const n = Number(s.replace(/[^\d.]/g, ""));
  if (!Number.isFinite(n)) return 0;
  return Math.round(neg ? -n : n);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 다양한 날짜 표기 → { date: YYYY-MM-DD, time: HH:mm }. 못 읽으면 null. */
export function parseDateTime(v: unknown, baseYear = new Date().getFullYear()): { date: string; time: string } | null {
  if (v == null || v === "") return null;
  if (v instanceof Date && !isNaN(v.getTime())) {
    return { date: `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`, time: `${pad(v.getHours())}:${pad(v.getMinutes())}` };
  }
  if (typeof v === "number" && v > 20000 && v < 80000) {
    // 엑셀 일련번호(1900 기준)
    const ms = Math.round((v - 25569) * 86400 * 1000);
    const d = new Date(ms);
    return { date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`, time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` };
  }
  const s = String(v).trim();
  let y = 0, m = 0, d = 0, rest = "";
  let mt = s.match(/^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*일?(.*)$/);
  if (mt) { y = +mt[1]; m = +mt[2]; d = +mt[3]; rest = mt[4]; }
  else if ((mt = s.match(/^(\d{4})(\d{2})(\d{2})(.*)$/))) { y = +mt[1]; m = +mt[2]; d = +mt[3]; rest = mt[4]; }
  else if ((mt = s.match(/^(\d{2})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})(.*)$/))) { y = 2000 + +mt[1]; m = +mt[2]; d = +mt[3]; rest = mt[4]; }
  else if ((mt = s.match(/^(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*일?(.*)$/))) { y = baseYear; m = +mt[1]; d = +mt[2]; rest = mt[3]; }
  else return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { date: `${y}-${pad(m)}-${pad(d)}`, time: parseTime(rest) };
}

export function parseTime(v: unknown): string {
  if (typeof v === "number" && v >= 0 && v < 1) {
    const mins = Math.round(v * 1440);
    return `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`;
  }
  const s = String(v ?? "");
  const m = s.match(/(오전|오후|AM|PM|am|pm)?\s*(\d{1,2})\s*[:시]\s*(\d{1,2})?/);
  if (!m) return "";
  let h = +m[2];
  const mi = m[3] ? +m[3] : 0;
  const ap = (m[1] || "").toLowerCase();
  if ((ap === "오후" || ap === "pm") && h < 12) h += 12;
  if ((ap === "오전" || ap === "am") && h === 12) h = 0;
  if (h > 23 || mi > 59) return "";
  return `${pad(h)}:${pad(mi)}`;
}

export function normalizeChannel(v: unknown, fallback: Channel = "홀"): Channel {
  const s = norm(v);
  if (!s) return fallback;
  if (s.includes("배민") || s.includes("배달의민족") || s.includes("baemin")) return "배민";
  if (s.includes("쿠팡")) return "쿠팡이츠";
  if (s.includes("요기요")) return "요기요";
  if (s.includes("땡겨요")) return "땡겨요";
  if (s.includes("포장") || s.includes("테이크") || s.includes("takeout")) return "포장";
  if (s.includes("홀") || s.includes("매장") || s.includes("테이블")) return "홀";
  return fallback;
}

export interface NormRow {
  ok: boolean;
  error?: string;
  date: string; time: string; amount: number;
  deposit: number;
  pay: string; channel: Channel; orderNo: string; fee: number; settle: number; settleDate: string;
  menu: string; qty: number; memo: string; vendor: string; category: string;
  item: string; unit: string; unitPrice: number;
  name: string; phone: string; party: number; request: string; rating: number; body: string;
  rawChannel: string;
  dedupKey: string;
  duplicate?: boolean;
}

export interface NormalizeOpts {
  target: ImportTarget;
  storeId: StoreId;
  mapping: Partial<Record<FieldKey, string>>;
  defaultChannel?: Channel;
  baseYear?: number;
}

/** 표 → 정규화 행. 합계·소계 행과 빈 행은 버린다. */
export function normalizeRows(grid: Grid, headerRow: number, o: NormalizeOpts): NormRow[] {
  const headers = headersOf(grid, headerRow);
  const idx = (f: FieldKey) => { const h = o.mapping[f]; return h ? headers.indexOf(h) : -1; };
  const col = Object.fromEntries((Object.keys(SYNONYMS) as FieldKey[]).map((f) => [f, idx(f)])) as Record<FieldKey, number>;
  const get = (row: Grid[number], f: FieldKey) => (col[f] >= 0 ? row[col[f]] : undefined);
  const str = (v: unknown) => String(v ?? "").trim();
  const out: NormRow[] = [];
  const seen = new Map<string, number>();
  for (let i = headerRow + 1; i < grid.length; i++) {
    const row = grid[i] ?? [];
    if (!row.some((c) => str(c))) continue;
    const first = str(row.find((c) => str(c)));
    if (/^(합계|총계|소계|총합계|total)/i.test(first)) continue;
    const dt = parseDateTime(get(row, "date"), o.baseYear);
    const time = parseTime(get(row, "time")) || dt?.time || "";
    const amount = parseAmount(get(row, "amount"));
    const deposit = parseAmount(get(row, "deposit"));
    const r: NormRow = {
      ok: true, date: dt?.date ?? "", time, amount, deposit,
      pay: str(get(row, "pay")), rawChannel: str(get(row, "channel")),
      channel: normalizeChannel(get(row, "channel"), o.defaultChannel ?? "홀"),
      orderNo: str(get(row, "orderNo")), fee: Math.abs(parseAmount(get(row, "fee"))), settle: parseAmount(get(row, "settle")),
      settleDate: parseDateTime(get(row, "settleDate"), o.baseYear)?.date ?? "",
      menu: str(get(row, "menu")), qty: parseAmount(get(row, "qty")), memo: str(get(row, "memo")),
      vendor: str(get(row, "vendor")), category: str(get(row, "category")),
      item: str(get(row, "item")), unit: str(get(row, "unit")), unitPrice: parseAmount(get(row, "unitPrice")),
      name: str(get(row, "name")), phone: str(get(row, "phone")).replace(/[^\d]/g, ""), party: parseAmount(get(row, "party")),
      request: str(get(row, "request")), rating: Number(String(get(row, "rating") ?? "").replace(/[^\d.]/g, "")) || 0, body: str(get(row, "body")),
      dedupKey: "",
    };
    if (o.target === "tx-purchase") {
      if (!r.qty && r.amount && r.unitPrice) r.qty = Math.round((r.amount / r.unitPrice) * 1000) / 1000;
      if (!r.qty) r.qty = 1;
      if (!r.amount && r.unitPrice) r.amount = Math.round(r.qty * r.unitPrice);
      if (!r.unitPrice && r.amount) r.unitPrice = Math.round(r.amount / r.qty);
    }
    // 은행 출금 파일에 분류 열이 없으면 거래처·메모 키워드로 분류를 제안한다(사람이 미리보기에서 확인).
    if (o.target === "tx-expense" && !r.category && r.amount > 0) r.category = suggestExpenseCategory(r.vendor, r.memo);
    const need = TARGET_FIELDS[o.target].required;
    if (need.includes("date") && !r.date) { r.ok = false; r.error = "일자를 읽지 못했습니다"; }
    else if (o.target === "tx-expense" && r.amount === 0 && r.deposit > 0) { r.ok = false; r.error = "입금 거래(지출 아님)"; }
    else if (o.target.startsWith("tx") && r.amount === 0) { r.ok = false; r.error = "금액이 0원입니다"; }
    else if (need.includes("menu") && !r.menu) { r.ok = false; r.error = "메뉴명이 없습니다"; }
    else if (need.includes("vendor") && !r.vendor) { r.ok = false; r.error = "거래처가 없습니다"; }
    else if (need.includes("item") && !r.item) { r.ok = false; r.error = "품목이 없습니다"; }
    else if (need.includes("name") && !r.name) { r.ok = false; r.error = "이름이 없습니다"; }
    else if (need.includes("body") && !r.body) { r.ok = false; r.error = "본문이 없습니다"; }
    if (o.target === "tx-expense" || o.target === "tx-purchase") r.amount = Math.abs(r.amount);
    let key = dedupKeyOf(o.target, o.storeId, r);
    // 같은 파일 안에서 완전히 같은 행(번호 없는 동일 금액 결제)은 순번을 붙여 구분한다.
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n > 1) key = `${key}#${n}`;
    r.dedupKey = key;
    out.push(r);
  }
  return out;
}

export function dedupKeyOf(target: ImportTarget, storeId: string, r: Pick<NormRow, "date" | "time" | "amount" | "channel" | "orderNo" | "menu" | "qty" | "name" | "phone" | "body" | "vendor" | "memo"> & Partial<Pick<NormRow, "item">>): string {
  const head = `${target}:${storeId}`;
  if (target === "tx-purchase") return `${head}:${r.date}:${norm(r.vendor)}:${norm(r.orderNo)}:${norm(r.item)}:${r.qty}:${r.amount}`;
  if (target === "tx-sales") return r.orderNo ? `${head}:${r.channel}:${r.orderNo}:${r.menu}` : `${head}:${r.date}:${r.time}:${r.amount}:${r.channel}:${r.menu}`;
  if (target === "tx-expense") return r.orderNo ? `${head}:${r.orderNo}` : `${head}:${r.date}:${r.time}:${r.amount}:${norm(r.vendor || r.memo)}`;
  if (target === "menusale") return `${head}:${r.date}:${norm(r.menu)}`;
  if (target === "reservation") return r.orderNo ? `${head}:${r.orderNo}` : `${head}:${r.date}:${r.time}:${norm(r.name)}:${r.phone.slice(-4)}`;
  return `${head}:${r.date}:${norm(r.body).slice(0, 40)}`;
}

/** 대량 가져오기에서 중복키 조회(.in) 한 번에 보내는 키 수. 키 1개(~50자) 기준 URL 길이를 안전하게 묶는다. */
export const DEDUP_KEY_CHUNK = 100;

/** 중복키 목록을 조회용 청크로 나눈다(서버 thImport·테스트 공용). */
export function dedupKeyChunks(keys: string[], size = DEDUP_KEY_CHUNK): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < keys.length; i += size) out.push(keys.slice(i, i + size));
  return out;
}

export function markDuplicates(rows: NormRow[], existingKeys: Set<string>): NormRow[] {
  return rows.map((r) => ({ ...r, duplicate: r.ok && existingKeys.has(r.dedupKey) }));
}

/** 저장된 양식 중 머리글 서명이 같은 것을 찾는다. */
export function matchTemplate(templates: Template[], headers: string[]): Template | null {
  const sig = signatureOf(headers);
  return templates.find((t) => t.signature === sig) ?? null;
}

/** 수수료 열이 없을 때 채널 기본 수수료율로 추정. */
export function estimateFee(amount: number, ratePct: number | undefined): number {
  if (!ratePct || amount <= 0) return 0;
  return Math.round((amount * ratePct) / 100);
}

export function toCsv(rows: (string | number)[][]): string {
  const esc = (v: string | number) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return "﻿" + rows.map((r) => r.map(esc).join(",")).join("\n");
}

/** 품목형 매입 줄을 매입 장부 한 건씩으로 묶는다: 같은 날 + 같은 거래처 + 같은 명세서 번호(없으면 번호 없이). */
export function groupPurchases(rows: NormRow[]): { date: string; vendor: string; orderNo: string; category: string; memo: string; lines: NormRow[]; total: number }[] {
  const m = new Map<string, { date: string; vendor: string; orderNo: string; category: string; memo: string; lines: NormRow[]; total: number }>();
  for (const r of rows) {
    const k = `${r.date}|${norm(r.vendor)}|${norm(r.orderNo)}`;
    const g = m.get(k) ?? { date: r.date, vendor: r.vendor, orderNo: r.orderNo, category: r.category, memo: r.memo, lines: [], total: 0 };
    g.lines.push(r); g.total += r.amount;
    if (!g.category && r.category) g.category = r.category;
    m.set(k, g);
  }
  return [...m.values()];
}

/** 묶은 매입 한 건의 중복 키: 줄 키 목록의 해시(FNV-1a 두 번). 같은 줄 구성은 같은 키가 된다. */
export function purchaseGroupKey(storeId: string, lineKeys: string[]): string {
  const text = [...lineKeys].sort().join("|");
  let a = 0x811c9dc5, b = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995); }
  return `tx-purchase:${storeId}:grp:${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}:${lineKeys.length}`;
}
