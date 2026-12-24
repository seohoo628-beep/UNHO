// 포스(POS) 매출 수신: 외부에서 보낸 판매 내역을 장부 기록으로 바꾼다(순수 함수, 서버·테스트 공용).
import { createHash } from "crypto";
import { findHeaderRow, guessMapping, normalizeChannel, normalizeRows, parseAmount, type Grid } from "./importer";
import type { MenuSale, StoreId, Tx } from "./types";

export const POS_MAX = 500; // 한 번에 받는 판매 건수 상한

export interface PosItemIn { menu?: unknown; name?: unknown; qty?: unknown; amount?: unknown }
export interface PosSaleIn {
  receiptNo?: unknown; // 영수증·주문 번호(매장 안에서 유일). 같은 번호를 다시 보내면 덮어쓴다.
  date?: unknown; // YYYY-MM-DD
  time?: unknown; // HH:mm
  amount?: unknown; // 결제 금액(부가세 포함, 원)
  channel?: unknown; // 홀·포장·배민 등. 없으면 홀
  pay?: unknown; // 카드·현금 등
  canceled?: unknown; // true 면 해당 영수증을 취소(삭제)한다
  items?: unknown; // [{ menu, qty, amount }]
}
export interface PosNormalized { txs: Tx[]; menus: MenuSale[]; cancelIds: string[]; menuPrefixes: string[]; errors: string[] }

const short = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 20);
export const posTxId = (storeId: StoreId, receiptNo: string) => `pos-${storeId}-${short(receiptNo)}`;
export const posMenuPrefix = (storeId: StoreId, receiptNo: string) => `posm-${storeId}-${short(receiptNo)}-`;

/** 요청 본문에서 판매 목록을 꺼낸다. { sales: [...] }, 배열, 단건 객체를 모두 받는다. */
export function posSalesOf(body: unknown): PosSaleIn[] {
  if (Array.isArray(body)) return body as PosSaleIn[];
  if (body && typeof body === "object") {
    const s = (body as { sales?: unknown }).sales;
    if (Array.isArray(s)) return s as PosSaleIn[];
    if ("receiptNo" in (body as object)) return [body as PosSaleIn];
  }
  return [];
}

export function normalizePosSales(storeId: StoreId, sales: PosSaleIn[]): PosNormalized {
  const out: PosNormalized = { txs: [], menus: [], cancelIds: [], menuPrefixes: [], errors: [] };
  sales.forEach((s, i) => {
    const no = String(s?.receiptNo ?? "").trim();
    const at = `${i + 1}번째`;
    if (!no || no.length > 80) return void out.errors.push(`${at}: receiptNo(영수증 번호)가 없거나 너무 깁니다.`);
    const id = posTxId(storeId, no);
    const prefix = posMenuPrefix(storeId, no);
    out.menuPrefixes.push(prefix); // 다시 보낸 영수증은 메뉴 줄을 지우고 새로 쓴다
    if (s.canceled === true || s.canceled === "true") return void out.cancelIds.push(id);
    const date = String(s.date ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return void out.errors.push(`${at}(${no}): date 는 YYYY-MM-DD 형식이어야 합니다.`);
    const amount = parseAmount(s.amount);
    if (!(amount > 0) || amount > 1_000_000_000) return void out.errors.push(`${at}(${no}): amount(결제 금액)는 0보다 큰 원 단위 숫자여야 합니다.`);
    const time = /^\d{1,2}:\d{2}/.test(String(s.time ?? "")) ? String(s.time).slice(0, 5).padStart(5, "0") : undefined;
    const pay = String(s.pay ?? "").trim().slice(0, 20) || undefined;
    out.txs.push({ id, kind: "tx", storeId, dedupKey: `pos:${storeId}:${no}`, date, time, type: "매출", channel: normalizeChannel(s.channel, "홀"), pay, category: "매장 매출", amount, orderNo: no, memo: "포스 연동" } as Tx);
    if (Array.isArray(s.items)) {
      (s.items as PosItemIn[]).slice(0, 100).forEach((it, k) => {
        const menu = String(it?.menu ?? it?.name ?? "").trim().slice(0, 80);
        const qty = Number(it?.qty ?? 1);
        if (!menu || !Number.isFinite(qty) || qty <= 0) return;
        out.menus.push({ id: `${prefix}${k}`, kind: "menusale", storeId, date, menu, qty, amount: Math.max(0, parseAmount(it?.amount)) });
      });
    }
  });
  return out;
}

export { POS_VENDORS, POS_VENDOR_LABEL, posVendorOf, type PosVendor } from "./posVendors";

/** 아주 작은 CSV 해석기(따옴표·쉼표·줄바꿈 처리). 포스 백오피스 CSV를 그대로 받는다. */
export function parseCsv(text: string): Grid {
  const out: string[][] = []; let row: string[] = []; let cell = ""; let q = false;
  const t = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(cell); out.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out;
}

/** 포스 매출 표(일마감·영수증별·메뉴별 줄) → 수신 형식. 같은 영수증 번호의 줄은 한 건으로 합치고 메뉴는 items 로 붙인다.
 *  영수증 번호 열이 없으면 일자·시각·금액·채널로 번호를 만든다(같은 파일을 다시 보내도 덮어써 중복이 생기지 않는다). */
export function posSalesFromGrid(grid: Grid, storeId: StoreId, baseYear?: number): { sales: PosSaleIn[]; skipped: number } {
  const headerRow = findHeaderRow(grid);
  const headers = (grid[headerRow] ?? []).map((h) => String(h ?? "").trim());
  const mapping = guessMapping(headers, "tx-sales");
  const rows = normalizeRows(grid, headerRow, { target: "tx-sales", storeId, mapping, defaultChannel: "홀", baseYear });
  const by = new Map<string, PosSaleIn & { items: { menu: string; qty: number; amount: number }[] }>();
  let skipped = 0;
  for (const r of rows) {
    if (!r.ok) { skipped++; continue; }
    const no = r.orderNo || `auto-${r.date}-${r.time}-${r.amount}-${r.channel}-${r.menu}`;
    const cur = by.get(no) ?? { receiptNo: no, date: r.date, time: r.time || undefined, amount: 0, channel: r.channel, pay: r.pay || undefined, items: [] };
    cur.amount = (Number(cur.amount) || 0) + r.amount;
    if (r.menu) cur.items.push({ menu: r.menu, qty: r.qty || 1, amount: r.amount });
    by.set(no, cur);
  }
  // 금액이 0 이하인 영수증(전액 취소 등)은 취소로 보낸다.
  const sales = [...by.values()].map((s) => (Number(s.amount) > 0 ? s : { receiptNo: s.receiptNo, canceled: true }));
  return { sales, skipped };
}
