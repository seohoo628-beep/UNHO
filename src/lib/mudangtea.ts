// 무당티 유통 관리 — 계산 규칙(순수 함수). 화면·테스트 공용.
// 매출 = 수량 × 판매가(VAT 별도) / 원가 = 수량 × 공급가(VAT 포함 ÷ (1+부가세율))
// 판매 배송비 = 올림(수량 ÷ 1건당 박스 수) × 건당 배송비 / 이익 = 매출 − 원가 − 배송비

export const MDT_STAGES = ["발굴", "제안", "샘플", "협상", "입점", "판매중", "보류", "종료"] as const;
export const MDT_OPEN_STAGES = ["발굴", "제안", "샘플", "협상"];
export const MDT_LIVE_STAGES = ["입점", "판매중"];
export const MDT_CHANNELS = ["공구", "편의점", "올리브영", "약국", "면세점", "백화점·몰", "라이브커머스", "프랜차이즈", "태국 수출", "몽골 수출", "중국(왕홍)", "온라인", "기타"];
/**
 * 영업현황 구분. 기본 구분 뒤에 직접 추가한 구분(app_settings 'mdt_lines')이 붙고 '기타'는 맨 뒤에 둔다.
 * 가격 설정은 구분마다 mdt_settings 한 줄(id)로 둔다. 기존 자료는 모두 무당티.
 */
export const MDT_LINES = ["주비", "무당티", "코코보틀", "김치", "야채 및 청과류", "기타"] as const;
export type MdtLine = string;
export const MDT_DEFAULT_LINE: MdtLine = "무당티";
export const MDT_LAST_LINE: MdtLine = "기타";
export const MDT_LINES_KEY = "mdt_lines";
const SETTINGS_ID: Record<string, string> = { "주비": "jubi", "무당티": "main", "기타": "etc" };
export const settingsIdOf = (line: MdtLine) => SETTINGS_ID[line] ?? line;
export const MDT_LINE_DESC: Record<string, string> = { "주비": "주당의비결", "무당티": "무(無)당티 젤리스틱", "코코보틀": "코코넛워터·코코넛음료", "김치": "100% 국내산 김치", "야채 및 청과류": "야채·과일 유통", "기타": "그 밖의 유통 상품" };
/** 저장된 구분 값 정리. 비었으면 무당티, 예전 이름 '기타 유통'은 '기타'. */
export const toLine = (v: unknown): MdtLine => {
  const t = typeof v === "string" ? v.trim().slice(0, 20) : "";
  return !t ? MDT_DEFAULT_LINE : t === "기타 유통" ? MDT_LAST_LINE : t;
};
/** 직접 추가한 구분 목록(JSON 문자열)을 읽는다. 기본 구분과 겹치는 이름은 뺀다. */
export function parseCustomLines(raw: string | null | undefined): MdtLine[] {
  try {
    const arr = JSON.parse(raw || "[]");
    if (!Array.isArray(arr)) return [];
    const base = new Set<string>(MDT_LINES);
    return [...new Set(arr.map((x) => (typeof x === "string" ? x.trim().slice(0, 20) : "")).filter((x) => x && x !== "기타 유통" && !base.has(x)))];
  } catch {
    return [];
  }
}
/** 구분별 수량 단위. 저장값(app_settings 'mdt_units')이 없으면 김치·청과는 kg, 나머지는 박스. */
export const MDT_UNITS_KEY = "mdt_units";
const DEFAULT_UNITS: Record<string, string> = { "김치": "kg", "야채 및 청과류": "kg" };
export function parseUnits(raw: string | null | undefined): Record<string, string> {
  try {
    const o = JSON.parse(raw || "{}");
    if (!o || typeof o !== "object" || Array.isArray(o)) return {};
    return Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === "string" && (v as string).trim()).map(([k, v]) => [k, (v as string).trim().slice(0, 6)]));
  } catch {
    return {};
  }
}
export const unitOf = (line: MdtLine, saved: Record<string, string> = {}) => saved[line] ?? DEFAULT_UNITS[line] ?? "박스";

/** 화면에 보일 구분 순서: 기본(기타 제외) → 직접 추가 → 자료에만 있는 구분 → 기타. */
export function allLines(custom: MdtLine[], used: MdtLine[] = []): MdtLine[] {
  const head = MDT_LINES.filter((l) => l !== MDT_LAST_LINE);
  return [...new Set([...head, ...custom, ...used.filter((l) => l !== MDT_LAST_LINE)]), MDT_LAST_LINE];
}

export const MDT_SHIP_KINDS = ["샘플", "반품", "재발송", "기타"] as const;

export interface MdtSettings {
  supplyPriceIncl: number | null;
  vatRate: number;
  retailPrice: number | null;
  shipPerCarton: number | null;
  boxesPerCarton: number | null;
  /** 품목별 공급가(VAT 별도). 판매 기록에 품목이 적혀 있으면 이 값으로 원가를 잡는다. */
  productCosts?: Record<string, number>;
}
export interface MdtAccount {
  id: string; name: string; channel: string; stage: string; dealType: string; salePrice: number | null;
  contact: string; nextAction: string; nextDate: string; note: string; line?: MdtLine;
}
export interface MdtLot { id: string; lotNo: string; receivedDate: string; expiry: string; qtyIn: number; note: string; line?: MdtLine }
export interface MdtSale {
  id: string; saleDate: string; accountId: string; lotId: string; qty: number; unitPrice: number; shipCost: number | null; note: string; product?: string;
}
export interface MdtShipment { id: string; shipDate: string; kind: string; accountId: string; cost: number; note: string; line?: MdtLine }

/** 원가 계산용 공급가(박스당, VAT 별도). 설정이 없으면 null. */
export function supplyExVat(s: MdtSettings | null): number | null {
  if (!s || s.supplyPriceIncl == null) return null;
  return s.supplyPriceIncl / (1 + (s.vatRate || 0));
}

/** 판매 1건의 기본 배송비: 올림(수량 ÷ 1건당 박스 수) × 건당 배송비. */
export function autoShipCost(qty: number, s: MdtSettings | null): number | null {
  if (!s || !s.shipPerCarton || !s.boxesPerCarton || !(qty > 0)) return null;
  return Math.ceil(qty / s.boxesPerCarton) * s.shipPerCarton;
}
export function cartons(qty: number, s: MdtSettings | null): number | null {
  if (!s || !s.boxesPerCarton || !(qty > 0)) return null;
  return Math.ceil(qty / s.boxesPerCarton);
}

export function saleCalc(sale: Pick<MdtSale, "qty" | "unitPrice" | "shipCost"> & { product?: string }, s: MdtSettings | null) {
  const revenue = (sale.qty || 0) * (sale.unitPrice || 0);
  const unitCost = (sale.product ? s?.productCosts?.[sale.product] : undefined) ?? supplyExVat(s) ?? 0;
  const cost = Math.round((sale.qty || 0) * unitCost); // 판매 1건 단위로 원 미만 반올림
  const ship = sale.shipCost || 0;
  return { revenue, cost, ship, profit: revenue - cost - ship };
}

export function totals(sales: MdtSale[], s: MdtSettings | null) {
  let revenue = 0, cost = 0, ship = 0, boxes = 0;
  for (const x of sales) {
    const c = saleCalc(x, s);
    revenue += c.revenue; cost += c.cost; ship += c.ship; boxes += x.qty || 0;
  }
  return { revenue, cost, ship, boxes, profit: revenue - cost - ship };
}

export function lotSold(lot: MdtLot, sales: MdtSale[]) {
  return sales.filter((x) => x.lotId === lot.id).reduce((a, x) => a + (x.qty || 0), 0);
}
export function lotStock(lot: MdtLot, sales: MdtSale[]) {
  return (lot.qtyIn || 0) - lotSold(lot, sales);
}

/** 오늘(YYYY-MM-DD)부터 날짜까지 남은 일수. 날짜가 없으면 null. */
export function daysUntil(date: string, today: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "") || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return null;
  return Math.round((Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) - Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10))) / 86400000);
}

export type ExpiryLevel = "none" | "past" | "urgent" | "watch" | "ok";
/** 유통기한 등급: 지남 / 90일 이내 임박 / 180일 이내 주의 / 정상. */
export function expiryLevel(d: number | null): ExpiryLevel {
  if (d === null) return "none";
  if (d < 0) return "past";
  if (d <= 90) return "urgent";
  if (d <= 180) return "watch";
  return "ok";
}

/** 최근 n개월 키(YYYY-MM), 오래된 달부터. */
export function lastMonths(today: string, n: number): string[] {
  const y = +today.slice(0, 4), m = +today.slice(5, 7) - 1;
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

/* ---------------- 품목·판매 구성(구분별, app_settings 'mdt_catalog') ---------------- */
export const MDT_CATALOG_KEY = "mdt_catalog";
/** 품목: 이름과 공급가(1개당, VAT 별도). */
export interface MdtProduct { name: string; cost: number }
/** 판매 구성: 어떤 품목 몇 개를 얼마에 파는지. 공급가는 판매처에 넘기는 값(VAT 포함). */
export interface MdtBundle { name: string; product: string; qty: number; retail: number | null; price: number; supplyIncl: number }
export interface MdtCatalog { products: MdtProduct[]; bundles: MdtBundle[]; freeShipOver: number | null }
export const EMPTY_CATALOG: MdtCatalog = { products: [], bundles: [], freeShipOver: null };

const pos = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n) : null; };
export function parseCatalogs(raw: string | null | undefined): Record<string, MdtCatalog> {
  let o: unknown;
  try { o = JSON.parse(raw || "{}"); } catch { return {}; }
  if (!o || typeof o !== "object" || Array.isArray(o)) return {};
  const out: Record<string, MdtCatalog> = {};
  for (const [line, v] of Object.entries(o as Record<string, Record<string, unknown>>)) {
    if (!v || typeof v !== "object") continue;
    const products = (Array.isArray(v.products) ? v.products : [])
      .map((p: Record<string, unknown>) => ({ name: String(p?.name ?? "").trim().slice(0, 30), cost: pos(p?.cost) }))
      .filter((p): p is MdtProduct => !!p.name && p.cost !== null);
    const bundles = (Array.isArray(v.bundles) ? v.bundles : [])
      .map((b: Record<string, unknown>) => ({ name: String(b?.name ?? "").trim().slice(0, 40), product: String(b?.product ?? "").trim(), qty: pos(b?.qty) || 1, retail: pos(b?.retail), price: pos(b?.price), supplyIncl: pos(b?.supplyIncl) }))
      .filter((b): b is MdtBundle => !!b.name && b.price !== null && b.supplyIncl !== null);
    out[line] = { products, bundles, freeShipOver: pos(v.freeShipOver) };
  }
  return out;
}
export const productCosts = (c: MdtCatalog | undefined): Record<string, number> => Object.fromEntries((c?.products ?? []).map((p) => [p.name, p.cost]));

/**
 * 판매 구성 1건의 손익(VAT 별도). 공급가 ÷ (1+부가세율) − 품목 공급가 × 수량 − 본사 부담 배송비.
 * 배송비는 판매가가 무료배송 기준 이상일 때만 본사가 낸다(그 아래는 고객 부담).
 */
export function bundleCalc(b: MdtBundle, c: MdtCatalog, shipPerOrder: number | null, vatRate = 0.1) {
  const supplyEx = Math.round(b.supplyIncl / (1 + vatRate));
  const unit = c.products.find((p) => p.name === b.product)?.cost ?? null;
  const cost = unit === null ? null : unit * b.qty;
  const ship = c.freeShipOver !== null && b.price >= c.freeShipOver ? shipPerOrder ?? 0 : 0;
  const margin = cost === null ? null : supplyEx - cost - ship;
  return {
    supplyEx, cost, ship, margin,
    marginRate: margin === null || !supplyEx ? null : margin / supplyEx,
    discount: b.retail ? 1 - b.price / b.retail : null,
    supplyRate: b.price ? supplyEx / b.price : null,
  };
}
