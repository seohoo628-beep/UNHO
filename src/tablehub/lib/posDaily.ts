// FirstPOS '매출관리 → 일자별 매출' 엑셀 → 일별 매출(tx) 기록(순수 함수, 화면·테스트 공용).
// 월별 종합(posmonth)은 달 합계만 있어 요일·시간대 평균을 낼 수 없다. 일자별 엑셀은 날짜별 실매출을
// 장부의 「매출」 tx 로 넣어 매출 분석의 요일·시간대 탭이 바로 채워지게 한다.
// 날짜(·시각)마다 id 가 고정이라 같은 파일을 다시 올려도 덮어쓰기(중복 없음).
import { parseDateTime, type Grid } from "./importer";
import { won, type PosMonthChannel, type PosMonthPayment } from "./posMonth";
import type { Channel, StoreId, Tx } from "./types";

export const POS_DAILY_SOURCE_LABEL = "FirstPOS 일자별";
export const POS_DAILY_MEMO = "FirstPOS 일자별";
export const POS_DAILY_ID_PREFIX = "posdaily-";

export interface PosDailyDraft {
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm — 엑셀에 시간·시간대 열이 있을 때만
  gross: number; // 총매출
  discount: number; // 총할인
  net: number; // 실매출
  count: number; // 영수건수
  supply: number; // 공급가액(가액)
  vat: number; // 부가세
  payment: PosMonthPayment;
  channel: PosMonthChannel;
}

export interface PosDailyTotals {
  days: number; // 행 수(날짜·시각 단위)
  from: string; // 첫 날짜
  to: string; // 마지막 날짜
  gross: number;
  discount: number;
  net: number;
  count: number;
}

export interface PosDailyParse {
  days: PosDailyDraft[];
  totals: PosDailyTotals;
  warnings: string[];
  errors: string[];
}

const round = (n: number) => Math.round(n);
const pad = (n: number) => String(n).padStart(2, "0");
const blankPay = (): PosMonthPayment => ({ total: 0, cash: 0, cashReceipt: 0, card: 0, other: 0 });
const blankChannel = (): PosMonthChannel => ({ hall: 0, takeout: 0, delivery: 0 });

/** 머리글 비교용: 공백·기호를 모두 떼고 소문자로. */
const key = (v: unknown) => String(v ?? "").replace(/[^0-9a-z가-힣]/gi, "").toLowerCase();

// FirstPOS 일자별 매출 엑셀의 열 이름 → 필드. (2줄 머리글의 아래줄을 우선, 비면 위 그룹 줄 사용)
const DAILY_COLUMNS: Record<string, string[]> = {
  date: ["일자", "날짜", "매출일", "매출일자", "영업일", "영업일자", "거래일", "거래일자", "판매일", "판매일자", "일자별"],
  time: ["시간", "시각", "시간대", "매출시간", "매출시각", "거래시간", "판매시간", "판매시각"],
  gross: ["총매출"],
  discount: ["총할인"],
  net: ["실매출"],
  count: ["영수건수", "매출건수", "건수"],
  supply: ["가액", "공급가액"],
  vat: ["부가세"],
  payTotal: ["결제합계"],
  payCash: ["단순현금"],
  payCashReceipt: ["현금영수", "현금영수증"],
  payCard: ["신용카드+현금IC", "신용카드현금IC", "신용카드"],
  payOther: ["기타"],
  chHall: ["일반"],
  chDelivery: ["배달"],
  chTakeout: ["포장"],
};

type ColKey = keyof typeof DAILY_COLUMNS;

/** 머리글 행(아래줄)을 찾고, 두 줄(그룹 줄 + 열 이름 줄)을 합쳐 열 위치를 찾는다. 날짜 열 + 실매출이 있어야 일자별 표로 본다. */
function findDailyColumns(grid: Grid): { labelRow: number; col: Partial<Record<ColKey, number>> } | null {
  for (let r = 0; r < Math.min(grid.length, 12); r++) {
    const rowKey = (grid[r] ?? []).map(key);
    if (!rowKey.includes("실매출") && !(rowKey.includes("총매출") && rowKey.includes("총할인"))) continue;
    const above = r > 0 ? (grid[r - 1] ?? []) : [];
    const width = Math.max(rowKey.length, above.length);
    const labels: string[] = [];
    for (let c = 0; c < width; c++) labels.push(rowKey[c] || key(above[c]));
    const col: Partial<Record<ColKey, number>> = {};
    for (const ck of Object.keys(DAILY_COLUMNS) as ColKey[]) {
      const want = DAILY_COLUMNS[ck].map(key);
      const idx = labels.findIndex((l) => l && want.includes(l));
      if (idx >= 0 && !Object.values(col).includes(idx)) col[ck] = idx;
    }
    if (col.date != null && col.net != null) return { labelRow: r, col };
  }
  return null;
}

/** 일자별 매출 엑셀인지: 머리글에 날짜(일자·영업일…) + 실매출이 있으면 true. 월별 종합(년-월)과 겹치지 않는다. */
export function isPosDailyGrid(grid: Grid): boolean {
  return !!findDailyColumns(grid);
}

/**
 * 시간·시간대 칸 값 → 'HH:mm'. '11' · 11 · '11시' · '11:00' · '11:00~12:00' · '오전 11시' · 엑셀 시간(0.458) 모두 받는다.
 * 못 읽으면 "".
 */
export function parseHourLabel(v: unknown): string {
  if (v == null || v === "") return "";
  if (v instanceof Date && !Number.isNaN(v.getTime())) return `${pad(v.getHours())}:${pad(v.getMinutes())}`;
  if (typeof v === "number") {
    if (!Number.isFinite(v) || v < 0) return "";
    if (v < 1) { const mins = Math.round(v * 1440); return `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`; }
    if (v <= 23) { const h = Math.floor(v); return `${pad(h)}:${pad(Math.round((v - h) * 60))}`; }
    if (v <= 2400) { const hh = Math.floor(v / 100), mm = Math.round(v % 100); return hh <= 23 && mm <= 59 ? `${pad(hh)}:${pad(mm)}` : ""; }
    return "";
  }
  const s = String(v).trim();
  const m = /(오전|오후|am|pm)?\s*(\d{1,2})\s*(?::\s*(\d{1,2})|시)?/i.exec(s);
  if (!m) return "";
  let h = Number(m[2]);
  const mi = m[3] ? Number(m[3]) : 0;
  const ap = (m[1] || "").toLowerCase();
  if ((ap === "오후" || ap === "pm") && h < 12) h += 12;
  if ((ap === "오전" || ap === "am") && h === 12) h = 0;
  if (h > 23 || mi > 59) return "";
  return `${pad(h)}:${pad(mi)}`;
}

const emptyTotals = (): PosDailyTotals => ({ days: 0, from: "", to: "", gross: 0, discount: 0, net: 0, count: 0 });

/**
 * FirstPOS '일자별 매출' 표 → 날짜(·시각)별 레코드 초안. 합계·소계 줄과 빈 줄은 버리고,
 * 같은 날짜·시각의 여러 줄(채널별로 나뉜 줄 등)은 합쳐 하나로 만든다.
 */
export function parseFirstPosDaily(grid: Grid, opts: { baseYear?: number } = {}): PosDailyParse {
  const errors: string[] = [];
  const warnings: string[] = [];
  const found = findDailyColumns(grid);
  if (!found) return { days: [], totals: emptyTotals(), warnings, errors: ["일자·실매출 머리글을 찾지 못했습니다. FirstPOS 매출관리 → 일자별 매출 엑셀인지 확인해 주세요."] };
  const { labelRow, col } = found;
  const cell = (row: Grid[number], ck: ColKey) => (col[ck] == null ? undefined : row[col[ck]!]);
  if (col.count == null) warnings.push("건수(영수건수) 열이 없어 건수는 0으로 둡니다.");
  const by = new Map<string, PosDailyDraft>();
  for (let r = labelRow + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    if (!row.some((c) => String(c ?? "").trim())) continue;
    const first = String(row.find((c) => String(c ?? "").trim()) ?? "").trim();
    if (/^(합계|총계|소계|총합계|total|평균)/i.test(first)) continue;
    const dt = parseDateTime(cell(row, "date"), opts.baseYear);
    if (!dt) { errors.push(`${r + 1}행: 날짜를 읽지 못했습니다(${first || "빈 값"}).`); continue; }
    const gross = won(cell(row, "gross")), discount = won(cell(row, "discount"));
    const net = won(cell(row, "net")) || gross - discount;
    if (!(net > 0)) { warnings.push(`${dt.date}: 실매출이 0원이라 뺐습니다.`); continue; }
    const time = parseHourLabel(cell(row, "time")) || (dt.time && dt.time !== "00:00" ? dt.time : "");
    const k = `${dt.date}|${time}`;
    const cur = by.get(k);
    const draft: PosDailyDraft = cur ?? {
      date: dt.date, ...(time ? { time } : {}), gross: 0, discount: 0, net: 0, count: 0, supply: 0, vat: 0,
      payment: blankPay(), channel: blankChannel(),
    };
    draft.gross += gross; draft.discount += discount; draft.net += net;
    draft.count += won(cell(row, "count")); draft.supply += won(cell(row, "supply")); draft.vat += won(cell(row, "vat"));
    draft.payment = {
      total: draft.payment.total + won(cell(row, "payTotal")),
      cash: draft.payment.cash + won(cell(row, "payCash")),
      cashReceipt: draft.payment.cashReceipt + won(cell(row, "payCashReceipt")),
      card: draft.payment.card + won(cell(row, "payCard")),
      other: draft.payment.other + won(cell(row, "payOther")),
    };
    draft.channel = {
      hall: draft.channel.hall + won(cell(row, "chHall")),
      takeout: draft.channel.takeout + won(cell(row, "chTakeout")),
      delivery: draft.channel.delivery + won(cell(row, "chDelivery")),
    };
    by.set(k, draft);
  }
  const days = [...by.values()].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? ""));
  const totals: PosDailyTotals = {
    days: days.length, from: days[0]?.date ?? "", to: days[days.length - 1]?.date ?? "",
    gross: days.reduce((a, d) => a + d.gross, 0), discount: days.reduce((a, d) => a + d.discount, 0),
    net: days.reduce((a, d) => a + d.net, 0), count: days.reduce((a, d) => a + d.count, 0),
  };
  if (!days.length && !errors.length) errors.push("표에서 일별 매출 줄을 찾지 못했습니다.");
  return { days, totals, warnings, errors };
}

/** 날짜(·시각)마다 고정 id. 시간대 열이 있는 엑셀이면 시각까지 붙여 시간대별 매출로도 쓴다. */
export function posDailyId(storeId: StoreId | string, date: string, time?: string): string {
  return `${POS_DAILY_ID_PREFIX}${storeId}-${date}${time ? `-${time.replace(":", "")}` : ""}`;
}
export function posDailyDedupKey(storeId: StoreId | string, date: string, time?: string): string {
  return `posdaily:${storeId}:${date}${time ? `:${time}` : ""}`;
}

/** 결제·채널이 여럿 섞여 있으면 금액이 가장 큰 구분을 대표값으로 쓴다(상세 비중은 월별 종합 탭). */
export function dailyChannel(c: PosMonthChannel): Channel {
  if (c.hall >= c.takeout && c.hall >= c.delivery) return "홀";
  if (c.takeout >= c.delivery) return "포장";
  return "배민";
}
export function dailyPay(p: PosMonthPayment): string | undefined {
  const card = p.card, cash = p.cash + p.cashReceipt, other = p.other;
  if (!card && !cash && !other) return undefined;
  if (card >= cash && card >= other) return "카드";
  if (cash >= other) return "현금";
  return "기타";
}

/** 날짜별 초안 → 저장할 일별 매출(tx) 기록. id·dedupKey 가 날짜마다 고정이라 다시 올려도 덮어쓴다(중복 없음). */
export function buildPosDailyRecords(storeId: StoreId, days: readonly PosDailyDraft[]): Tx[] {
  return days
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date) && d.net > 0)
    .map((d) => {
      const time = d.time && /^\d{2}:\d{2}$/.test(d.time) ? d.time : undefined;
      const tx: Tx = {
        id: posDailyId(storeId, d.date, time),
        kind: "tx",
        storeId,
        dedupKey: posDailyDedupKey(storeId, d.date, time),
        date: d.date,
        ...(time ? { time } : {}),
        type: "매출",
        channel: dailyChannel(d.channel),
        ...(dailyPay(d.payment) ? { pay: dailyPay(d.payment) } : {}),
        category: "매장 매출",
        amount: round(d.net),
        ...(d.discount > 0 ? { discount: round(d.discount) } : {}),
        memo: POS_DAILY_MEMO,
      };
      return tx;
    });
}

export interface DailyReplacement { ids: string[]; days: number; count: number; amount: number }

/**
 * 일자별 POS 업로드로 대체될 기존 매출 기록: 같은 매장·같은 날짜에 이미 있는 다른 매출 tx
 * (일 마감 입력·영수증 사진·이전 POS 일별 기록 등) 중 이번에 새로 저장하지 않는 것.
 * POS 일자별이 그 날의 매출 원본이 되므로 그대로 두면 두 번 더해진다 → 저장 뒤 지운다.
 */
export function replacedDailySales(existing: readonly Tx[], storeId: StoreId, records: readonly Tx[]): DailyReplacement {
  const dates = new Set(records.map((r) => r.date));
  const ids = new Set(records.map((r) => r.id));
  const hit = existing.filter((t) => t.type === "매출" && t.storeId === storeId && dates.has(t.date) && !ids.has(t.id));
  const daySet = new Set(hit.map((t) => t.date));
  return { ids: hit.map((t) => t.id), days: daySet.size, count: hit.length, amount: hit.reduce((a, t) => a + t.amount, 0) };
}

/** 일별 POS 기록인지(업로더가 만든 tx). */
export const isPosDailyTx = (t: { id: string }) => t.id.startsWith(POS_DAILY_ID_PREFIX);
