// 배달앱(배민·쿠팡이츠·요기요…) 실정산 분리 분석(순수 함수).
// 정산표 한 줄(플랫폼·정산월)마다 주문매출 → 차감(중개수수료·배달비·광고/프로모션·카드/결제수수료)
// → 실입금액을 나눠 남기고, 실수수료율(%)·괴리율(%)·월별 비교를 계산한다.
// · 이 기록(dlvsettle)은 손익·매출 합계(tx)와 더하지 않는다(이중 합산 금지).
// · SAMPLE_DELIVERY_SETTLEMENTS 는 화면 예시용 샘플이다 — 실제 정산표가 아니며 운영 DB에 저장하지 않는다.
import type { DeliveryPlatform, DeliverySettlement, StoreId } from "./types";

export const DELIVERY_PLATFORMS: readonly DeliveryPlatform[] = ["배민", "쿠팡이츠", "요기요", "땡겨요", "기타"];

export function platformKey(p: DeliveryPlatform): string {
  return p === "배민" ? "baemin" : p === "쿠팡이츠" ? "coupang" : p === "요기요" ? "yogiyo" : p === "땡겨요" ? "ddangyo" : "etc";
}

/** 플랫폼 표기 정리 — '배달의민족'·'쿠팡' 같은 표기도 받는다. */
export function normalizePlatform(v: unknown): DeliveryPlatform {
  const s = String(v ?? "").replace(/\s+/g, "");
  if (/배민|배달의민족/.test(s)) return "배민";
  if (/쿠팡/.test(s)) return "쿠팡이츠";
  if (/요기요/.test(s)) return "요기요";
  if (/땡겨요/.test(s)) return "땡겨요";
  return "기타";
}

/** '2026-12' · '2026.12' · '202612' · '2026년 12월' → 'YYYY-MM'. 알아보지 못하면 빈 문자열. */
export function normalizeMonth(v: unknown): string {
  const s = String(v ?? "").trim();
  let m = s.match(/^(\d{4})[-./](\d{1,2})/);
  if (!m) m = s.match(/^(\d{4})년\s*(\d{1,2})월/);
  if (!m) m = s.match(/^(\d{4})(\d{2})$/);
  if (!m) return "";
  const y = Number(m[1]), mo = Number(m[2]);
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12) return "";
  return `${y}-${String(mo).padStart(2, "0")}`;
}

export function monthLabel(month: string): string {
  const m = normalizeMonth(month);
  return m ? `${m.slice(0, 4)}년 ${Number(m.slice(5, 7))}월` : month;
}

/** 같은 매장·플랫폼·정산월은 1건으로 덮어쓴다. */
export function deliveryRecordId(storeId: string, platform: DeliveryPlatform, month: string): string {
  return `dlv-${storeId}-${platformKey(platform)}-${normalizeMonth(month) || month}`;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const pct = (a: number, b: number) => (b > 0 ? round1((a / b) * 100) : 0);
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export type DeliveryStatus = "입금 확인 전" | "일치" | "확인 필요";

export interface DeliveryCalc {
  orderRevenue: number;
  storeDiscount: number;
  netSales: number; // 주문매출 − 사장님 부담 할인
  commission: number;
  deliveryFee: number;
  adPromo: number;
  paymentFee: number;
  otherDeduction: number;
  totalDeduction: number; // 차감 합계
  effectiveFeeRate: number; // 실수수료율 = 차감 합계 ÷ 주문매출 × 100 (소수 1자리)
  commissionRate: number; // 중개수수료 ÷ 주문매출
  adShare: number; // 광고·프로모션 ÷ 차감 합계
  expectedDeposit: number; // 정산 예정 = 정산 기준 매출 − 차감 합계
  actualDeposit: number | null;
  depositDiff: number | null; // 실입금 − 정산 예정
  depositGapRate: number | null; // 괴리율 = (주문매출 − 실입금) ÷ 주문매출 × 100 (매출 중 통장에 안 꽂힌 비율)
  depositRate: number | null; // 실입금률 = 실입금 ÷ 주문매출 × 100
  status: DeliveryStatus;
}

type CalcInput = Pick<DeliverySettlement, "orderRevenue" | "storeDiscount" | "commission" | "deliveryFee" | "adPromo" | "paymentFee" | "otherDeduction" | "actualDeposit">;

/** 정산 1건의 차감·실수수료율·괴리율을 계산한다. */
export function calcDeliverySettlement(r: CalcInput): DeliveryCalc {
  const orderRevenue = Math.max(0, num(r.orderRevenue));
  const storeDiscount = Math.max(0, num(r.storeDiscount));
  const commission = Math.max(0, num(r.commission));
  const deliveryFee = Math.max(0, num(r.deliveryFee));
  const adPromo = Math.max(0, num(r.adPromo));
  const paymentFee = Math.max(0, num(r.paymentFee));
  const otherDeduction = Math.max(0, num(r.otherDeduction));
  const netSales = orderRevenue - storeDiscount;
  const totalDeduction = commission + deliveryFee + adPromo + paymentFee + otherDeduction;
  const expectedDeposit = netSales - totalDeduction;
  const actualDeposit = r.actualDeposit == null ? null : Math.max(0, num(r.actualDeposit));
  const depositDiff = actualDeposit == null ? null : actualDeposit - expectedDeposit;
  const status: DeliveryStatus = actualDeposit == null ? "입금 확인 전" : Math.abs(depositDiff ?? 0) <= 1 ? "일치" : "확인 필요";
  const depositGapRate = actualDeposit == null ? null : round1(((orderRevenue - actualDeposit) / (orderRevenue || 1)) * 100);
  const depositRate = actualDeposit == null ? null : pct(actualDeposit, orderRevenue);
  return {
    orderRevenue, storeDiscount, netSales, commission, deliveryFee, adPromo, paymentFee, otherDeduction, totalDeduction,
    effectiveFeeRate: pct(totalDeduction, orderRevenue), commissionRate: pct(commission, orderRevenue),
    adShare: pct(adPromo, totalDeduction), expectedDeposit, actualDeposit, depositDiff,
    depositGapRate, depositRate, status,
  };
}

export interface DeliveryPlatformRow {
  platform: DeliveryPlatform;
  count: number;
  orderRevenue: number;
  totalDeduction: number;
  commission: number;
  deliveryFee: number;
  adPromo: number;
  paymentFee: number;
  otherDeduction: number;
  effectiveFeeRate: number;
  expectedDeposit: number;
  actualDeposit: number; // 확인된 입금액 합
  pendingCount: number; // 입금 확인 전 건수
  depositGapRate: number | null; // 입금 확인된 건들의 주문매출 기준
  depositDiff: number; // 실입금 − 정산 예정 합(확인된 건)
  status: DeliveryStatus;
}

export interface DeliveryMonthSummary {
  month: string;
  count: number;
  orderRevenue: number;
  storeDiscount: number;
  totalDeduction: number;
  commission: number;
  deliveryFee: number;
  adPromo: number;
  paymentFee: number;
  otherDeduction: number;
  effectiveFeeRate: number;
  expectedDeposit: number;
  actualDeposit: number;
  pendingCount: number;
  depositGapRate: number | null;
  depositDiff: number;
  status: DeliveryStatus;
  byPlatform: DeliveryPlatformRow[];
}

function statusOf(count: number, pending: number, diffCount: number): DeliveryStatus {
  if (count === 0) return "입금 확인 전";
  if (pending === count) return "입금 확인 전";
  if (diffCount > 0) return "확인 필요";
  return "일치";
}

/** 한 달(month)의 플랫폼별·전체 정산 요약. storeIds 를 주면 그 매장만. */
export function summarizeDeliverySettlements(
  records: readonly DeliverySettlement[],
  o: { month: string; storeIds?: readonly StoreId[] },
): DeliveryMonthSummary {
  const list = records.filter((r) => r.month === o.month && (!o.storeIds || o.storeIds.includes(r.storeId)));
  const totals = { count: 0, orderRevenue: 0, storeDiscount: 0, commission: 0, deliveryFee: 0, adPromo: 0, paymentFee: 0, otherDeduction: 0, actualDeposit: 0, pendingCount: 0, diffCount: 0, actualOrderRevenue: 0, depositDiff: 0 };
  const by = new Map<DeliveryPlatform, { row: DeliveryPlatformRow; actualOrderRevenue: number; diffCount: number }>();
  for (const r of list) {
    const c = calcDeliverySettlement(r);
    totals.count++;
    totals.orderRevenue += c.orderRevenue;
    totals.storeDiscount += c.storeDiscount;
    totals.commission += c.commission;
    totals.deliveryFee += c.deliveryFee;
    totals.adPromo += c.adPromo;
    totals.paymentFee += c.paymentFee;
    totals.otherDeduction += c.otherDeduction;
    if (c.actualDeposit == null) totals.pendingCount++;
    else {
      totals.actualDeposit += c.actualDeposit;
      totals.depositDiff += c.depositDiff ?? 0;
      totals.actualOrderRevenue += c.orderRevenue;
      if (c.status === "확인 필요") totals.diffCount++;
    }
    const cur = by.get(r.platform) ?? {
      row: { platform: r.platform, count: 0, orderRevenue: 0, totalDeduction: 0, commission: 0, deliveryFee: 0, adPromo: 0, paymentFee: 0, otherDeduction: 0, effectiveFeeRate: 0, expectedDeposit: 0, actualDeposit: 0, pendingCount: 0, depositGapRate: null, depositDiff: 0, status: "입금 확인 전" as DeliveryStatus },
      actualOrderRevenue: 0, diffCount: 0,
    };
    cur.row.count++;
    cur.row.orderRevenue += c.orderRevenue;
    cur.row.totalDeduction += c.totalDeduction;
    cur.row.commission += c.commission;
    cur.row.deliveryFee += c.deliveryFee;
    cur.row.adPromo += c.adPromo;
    cur.row.paymentFee += c.paymentFee;
    cur.row.otherDeduction += c.otherDeduction;
    cur.row.expectedDeposit += c.expectedDeposit;
    if (c.actualDeposit == null) cur.row.pendingCount++;
    else {
      cur.row.actualDeposit += c.actualDeposit;
      cur.row.depositDiff += c.depositDiff ?? 0;
      cur.actualOrderRevenue += c.orderRevenue;
      if (c.status === "확인 필요") cur.diffCount++;
    }
    by.set(r.platform, cur);
  }
  const byPlatform: DeliveryPlatformRow[] = DELIVERY_PLATFORMS.filter((p) => by.has(p)).map((p) => {
    const { row, actualOrderRevenue, diffCount } = by.get(p)!;
    row.effectiveFeeRate = pct(row.totalDeduction, row.orderRevenue);
    row.depositGapRate = actualOrderRevenue > 0 ? round1(((actualOrderRevenue - row.actualDeposit) / actualOrderRevenue) * 100) : null;
    row.status = statusOf(row.count, row.pendingCount, diffCount);
    return row;
  });
  const totalDeduction = totals.commission + totals.deliveryFee + totals.adPromo + totals.paymentFee + totals.otherDeduction;
  return {
    month: o.month, count: totals.count, orderRevenue: totals.orderRevenue, storeDiscount: totals.storeDiscount, totalDeduction,
    commission: totals.commission, deliveryFee: totals.deliveryFee, adPromo: totals.adPromo, paymentFee: totals.paymentFee, otherDeduction: totals.otherDeduction,
    effectiveFeeRate: pct(totalDeduction, totals.orderRevenue),
    expectedDeposit: totals.orderRevenue - totals.storeDiscount - totalDeduction,
    actualDeposit: totals.actualDeposit, pendingCount: totals.pendingCount,
    depositGapRate: totals.actualOrderRevenue > 0 ? round1(((totals.actualOrderRevenue - totals.actualDeposit) / totals.actualOrderRevenue) * 100) : null,
    depositDiff: totals.depositDiff,
    status: statusOf(totals.count, totals.pendingCount, totals.diffCount),
    byPlatform,
  };
}

/** 기록에 있는 정산월 목록(최신 달이 먼저). */
export function deliveryMonths(records: readonly DeliverySettlement[], storeIds?: readonly StoreId[]): string[] {
  const set = new Set<string>();
  for (const r of records) if ((!storeIds || storeIds.includes(r.storeId)) && normalizeMonth(r.month)) set.add(r.month);
  return [...set].sort((a, b) => b.localeCompare(a));
}

export interface DeliveryMonthCompareRow {
  month: string;
  orderRevenue: number;
  totalDeduction: number;
  effectiveFeeRate: number;
  actualDeposit: number;
  depositGapRate: number | null;
  feeRateDelta: number | null; // 직전 달 대비 실수수료율 (%p)
  revenueDelta: number | null; // 직전 달 대비 주문매출 (%)
}

/** 월별 비교(오래된 달 → 최신 달). 최근 limit 개월만. */
export function deliveryMonthlyComparison(
  records: readonly DeliverySettlement[],
  o: { storeIds?: readonly StoreId[]; limit?: number } = {},
): DeliveryMonthCompareRow[] {
  const months = deliveryMonths(records, o.storeIds).slice(0, o.limit ?? 6).sort((a, b) => a.localeCompare(b));
  const rows: DeliveryMonthCompareRow[] = [];
  for (const month of months) {
    const s = summarizeDeliverySettlements(records, { month, storeIds: o.storeIds });
    const prev = rows[rows.length - 1];
    rows.push({
      month, orderRevenue: s.orderRevenue, totalDeduction: s.totalDeduction, effectiveFeeRate: s.effectiveFeeRate,
      actualDeposit: s.actualDeposit, depositGapRate: s.depositGapRate,
      feeRateDelta: prev ? round1(s.effectiveFeeRate - prev.effectiveFeeRate) : null,
      revenueDelta: prev && prev.orderRevenue > 0 ? round1(((s.orderRevenue - prev.orderRevenue) / prev.orderRevenue) * 100) : null,
    });
  }
  return rows;
}

// ── CSV·엑셀 붙여넣기 파서 ────────────────────────────────────────────────

export interface DeliveryPasteRow {
  line: number; // 원본 줄 번호(1부터)
  platform: DeliveryPlatform;
  month: string;
  orderRevenue: number;
  storeDiscount: number;
  commission: number;
  deliveryFee: number;
  adPromo: number;
  paymentFee: number;
  otherDeduction: number;
  actualDeposit: number | null;
  memo?: string;
}

const parseAmount = (v: unknown): number | null => {
  const s = String(v ?? "").replace(/[₩원,\s]/g, "");
  if (!s || s === "-") return null;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n) : null;
};

// 머리글 칸 이름 → 필드. 위에서부터 먼저 맞는 규칙을 쓴다(‘카드 수수료’가 ‘수수료’로 새지 않게 구체적인 것부터).
const HEADER_RULES: [Exclude<keyof DeliveryPasteRow, "line"> | "skip", RegExp][] = [
  ["platform", /플랫폼|배달앱|앱|구분/],
  ["month", /정산\s*월|귀속|월/],
  ["storeDiscount", /할인|쿠폰|사장님\s*부담|점주/],
  ["adPromo", /광고|프로모션|이벤트/],
  ["deliveryFee", /배달비|배달팁|배달\s*수수료/],
  ["paymentFee", /카드|결제\s*수수료|결제대행/],
  ["commission", /중개|이용료|수수료/],
  ["actualDeposit", /실입금|실\s*입금|입금액|정산\s*금액|정산\s*예정|지급액|입금/],
  ["orderRevenue", /주문\s*매출|주문\s*금액|총\s*매출|결제\s*금액|상품\s*금액|매출|금액/],
  ["memo", /메모|비고/],
];

function mapHeader(cells: string[]): Partial<Record<keyof DeliveryPasteRow, number>> {
  const out: Partial<Record<keyof DeliveryPasteRow, number>> = {};
  cells.forEach((cell, i) => {
    const name = cell.replace(/\s+/g, " ").trim();
    if (!name) return;
    for (const [key, re] of HEADER_RULES) {
      if (key === "skip") continue;
      if (re.test(name) && out[key] === undefined) { out[key] = i; break; }
    }
  });
  return out;
}

function splitLine(line: string): string[] {
  const delim = line.includes("\t") ? "\t" : ",";
  const out: string[] = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

const DEFAULT_COLS: Record<keyof DeliveryPasteRow, number | undefined> = {
  line: undefined, platform: 0, month: 1, orderRevenue: 2, storeDiscount: 3, commission: 4, deliveryFee: 5, adPromo: 6, paymentFee: 7, actualDeposit: 8, otherDeduction: undefined, memo: 9,
};

/**
 * 배달 정산표를 붙여넣은 글을 한 줄 = 정산 1건으로 읽는다.
 * · 탭(엑셀 붙여넣기) 또는 쉼표(CSV) 구분.
 * · 첫 줄에 머리글(플랫폼·정산월·주문매출·할인·중개수수료·배달비·광고/프로모션·카드수수료·실입금)이 있으면 이름으로 맞추고,
 *   없으면 플랫폼·정산월·주문매출·할인·중개수수료·배달비·광고/프로모션·카드/결제수수료·실입금 순서로 본다.
 * · 주문매출이 0 이하인 줄이나 알아볼 수 없는 줄은 errors 에 남기고 건너뛴다.
 */
export function parseDeliveryPaste(
  text: string,
  o: { defaultMonth?: string; defaultPlatform?: DeliveryPlatform } = {},
): { rows: DeliveryPasteRow[]; errors: string[] } {
  const lines = String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return { rows: [], errors: [] };
  let cols: Partial<Record<keyof DeliveryPasteRow, number>> = DEFAULT_COLS;
  let start = 0;
  const firstCells = splitLine(lines[0]);
  const looksHeader = firstCells.some((c) => /[가-힣a-zA-Z]/.test(c)) && (parseAmount(firstCells.find((c) => /\d/.test(c))) == null || /플랫폼|매출|수수료|실입금|정산|월|할인/.test(lines[0]));
  if (looksHeader) {
    const mapped = mapHeader(firstCells);
    if (mapped.orderRevenue !== undefined || mapped.platform !== undefined || mapped.month !== undefined) { cols = mapped; start = 1; }
  }
  const rows: DeliveryPasteRow[] = [];
  const errors: string[] = [];
  for (let i = start; i < lines.length; i++) {
    const cells = splitLine(lines[i]);
    const at = (k: keyof DeliveryPasteRow) => { const idx = cols[k]; return idx === undefined ? "" : (cells[idx] ?? ""); };
    const rawPlatform = at("platform") || o.defaultPlatform || "";
    const platform = normalizePlatform(rawPlatform);
    const month = normalizeMonth(at("month")) || normalizeMonth(o.defaultMonth) || "";
    const orderRevenue = parseAmount(at("orderRevenue")) ?? 0;
    if (!orderRevenue || orderRevenue <= 0) { errors.push(`${i + 1}번째 줄: 주문매출을 읽지 못했습니다.`); continue; }
    if (!month) { errors.push(`${i + 1}번째 줄: 정산월(YYYY-MM)을 읽지 못했습니다.`); continue; }
    const actualRaw = at("actualDeposit");
    const actual = parseAmount(actualRaw);
    rows.push({
      line: i + 1, platform, month, orderRevenue,
      storeDiscount: Math.max(0, parseAmount(at("storeDiscount")) ?? 0),
      commission: Math.max(0, parseAmount(at("commission")) ?? 0),
      deliveryFee: Math.max(0, parseAmount(at("deliveryFee")) ?? 0),
      adPromo: Math.max(0, parseAmount(at("adPromo")) ?? 0),
      paymentFee: Math.max(0, parseAmount(at("paymentFee")) ?? 0),
      otherDeduction: Math.max(0, parseAmount(at("otherDeduction")) ?? 0),
      actualDeposit: actual == null ? null : Math.max(0, actual),
      memo: at("memo") || undefined,
    });
  }
  return { rows, errors };
}

/** 붙여넣기·입력으로 읽은 한 줄을 저장용 기록으로 바꾼다. platform·month 로 id 가 정해져 같은 정산월은 덮어쓴다. */
export function deliveryRecordFromRow(row: DeliveryPasteRow, storeId: StoreId, source: DeliverySettlement["source"] = "paste"): DeliverySettlement {
  return {
    id: deliveryRecordId(storeId, row.platform, row.month),
    kind: "dlvsettle", storeId, platform: row.platform, month: row.month, date: `${row.month}-01`,
    orderRevenue: row.orderRevenue, storeDiscount: row.storeDiscount, commission: row.commission, deliveryFee: row.deliveryFee,
    adPromo: row.adPromo, paymentFee: row.paymentFee, ...(row.otherDeduction ? { otherDeduction: row.otherDeduction } : {}),
    actualDeposit: row.actualDeposit, ...(row.memo ? { memo: row.memo } : {}), source,
  };
}

// ── 예시(샘플) 데이터 — 실제 정산표 아님. 화면 예시·체험 모드에만 쓰고 운영 DB에 저장하지 않는다 ──
const sample = (o: Omit<DeliverySettlement, "id" | "kind" | "storeId" | "date" | "source" | "sample">): DeliverySettlement => ({
  ...o,
  id: deliveryRecordId("daewoon", o.platform, o.month),
  kind: "dlvsettle", storeId: "daewoon", date: `${o.month}-01`, source: "sample", sample: true,
});

export const SAMPLE_DELIVERY_SETTLEMENTS: readonly DeliverySettlement[] = [
  sample({ platform: "배민", month: "2026-11", orderRevenue: 17_200_000, storeDiscount: 520_000, commission: 2_064_000, deliveryFee: 352_000, adPromo: 455_000, paymentFee: 43_000, actualDeposit: 13_766_000, settleDate: "2026-12-03", memo: "예시 정산표 — 실제 숫자 아님" }),
  sample({ platform: "쿠팡이츠", month: "2026-11", orderRevenue: 8_900_000, storeDiscount: 260_000, commission: 1_185_000, deliveryFee: 250_000, adPromo: 305_000, paymentFee: 0, actualDeposit: 6_900_000, settleDate: "2026-12-05", memo: "예시 정산표 — 실제 숫자 아님" }),
  sample({ platform: "요기요", month: "2026-11", orderRevenue: 3_700_000, storeDiscount: 90_000, commission: 455_000, deliveryFee: 120_000, adPromo: 65_000, paymentFee: 0, actualDeposit: 2_970_000, settleDate: "2026-12-06", memo: "예시 정산표 — 실제 숫자 아님" }),
  sample({ platform: "배민", month: "2026-12", orderRevenue: 18_600_000, storeDiscount: 640_000, commission: 2_245_000, deliveryFee: 384_000, adPromo: 312_000, paymentFee: 46_000, actualDeposit: 14_973_000, settleDate: "2027-01-03", memo: "예시 정산표 — 실제 숫자 아님" }),
  sample({ platform: "쿠팡이츠", month: "2026-12", orderRevenue: 9_400_000, storeDiscount: 300_000, commission: 1_277_000, deliveryFee: 268_000, adPromo: 240_000, paymentFee: 0, actualDeposit: 7_303_000, settleDate: "2027-01-05", memo: "예시 정산표 — 실제 숫자 아님" }),
  sample({ platform: "요기요", month: "2026-12", orderRevenue: 4_100_000, storeDiscount: 120_000, commission: 492_000, deliveryFee: 140_000, adPromo: 60_000, paymentFee: 0, actualDeposit: null, settleDate: "2027-01-06", memo: "예시 정산표 — 실제 숫자 아님" }),
];
