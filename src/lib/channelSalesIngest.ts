/**
 * 채널 매출(channel_sales_daily) 쓰기 검증 — 운호 ERP 실적 · 공구 발주서 동기화용.
 *
 * 스마트스토어·쿠팡은 API 키·호출 IP 문제로 UNHO 가 직접 읽지 못한다.
 * 대신 운호 ERP 구글시트에 3시간마다 쌓이는 실주문을 워크스페이스 스크립트가 하루 단위로 합쳐
 * POST /api/miniapp/channel-sales/sync 로 보내면, 여기서 모양을 검사한 뒤 upsert 한다.
 * 공구(groupbuy)도 같은 경로로 공구 발주서(.xlsx)를 일자별로 합쳐 보낸다.
 *
 * · 카페24는 UNHO 가 OAuth 로 직접 갱신하므로 이 경로로 받지 않는다(기존 130,500원 보호).
 * · 주문자 정보는 담지 않는다(하루 합계·상위 상품만).
 */
import { CHANNELS, type Channel } from "./channelSales";

/** 이 경로로 받을 수 있는 채널 — cafe24 는 제외. groupbuy 는 공구 발주서 반영분. */
export const INGEST_CHANNELS = ["smartstore", "coupang", "groupbuy"] as const;
export type IngestChannel = (typeof INGEST_CHANNELS)[number];

export const INGEST_MAX_ROWS = 400;
export const INGEST_MAX_TOP_ITEMS = 5;

export type ChannelSalesIngestRow = {
  sale_date: string;
  orders: number;
  qty: number;
  revenue: number;
  canceled: number;
  top_items: { name: string; qty: number; revenue: number }[];
};

export type ChannelSalesIngest = {
  channel: IngestChannel;
  days: number;
  rows: ChannelSalesIngestRow[];
};

export function isIngestChannel(v: unknown): v is IngestChannel {
  return typeof v === "string" && (INGEST_CHANNELS as readonly string[]).includes(v);
}

function isKnownChannel(v: unknown): v is Channel {
  return typeof v === "string" && (CHANNELS as readonly string[]).includes(v);
}

function intIn(v: unknown, name: string, max: number): number {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) throw new Error(`${name}이(가) 숫자가 아닙니다`);
  if (n < 0 || n > max) throw new Error(`${name}이(가) 범위를 벗어났습니다`);
  return Math.round(n);
}

function validDate(s: unknown): string {
  const t = String(s ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) throw new Error("sale_date는 YYYY-MM-DD 형식이어야 합니다");
  const d = new Date(t + "T00:00:00Z");
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t) throw new Error(`sale_date가 올바르지 않습니다: ${t}`);
  return t;
}

/** POST 본문을 검사해 정규화한다. 잘못된 값이면 이유를 담은 Error 를 던진다. */
export function parseChannelSalesIngest(body: unknown): ChannelSalesIngest {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("JSON 본문이 필요합니다");
  const b = body as Record<string, unknown>;
  const ch = b.channel;
  if (isKnownChannel(ch) && ch === "cafe24") {
    throw new Error("카페24는 UNHO 가 OAuth 로 직접 갱신합니다. 이 경로로 덮어쓸 수 없습니다");
  }
  if (!isIngestChannel(ch)) throw new Error(`channel은 ${INGEST_CHANNELS.join(" | ")} 중 하나여야 합니다`);
  if (!Array.isArray(b.rows)) throw new Error("rows 배열이 필요합니다");
  if (b.rows.length > INGEST_MAX_ROWS) throw new Error(`rows 는 ${INGEST_MAX_ROWS}건 이하여야 합니다`);

  const byDate = new Map<string, ChannelSalesIngestRow>();
  for (const raw of b.rows) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("rows 항목이 올바르지 않습니다");
    const r = raw as Record<string, unknown>;
    const sale_date = validDate(r.sale_date);
    const orders = intIn(r.orders ?? 0, "orders", 1_000_000);
    const qty = intIn(r.qty ?? 0, "qty", 1_000_000_000);
    const revenue = intIn(r.revenue ?? 0, "revenue", 1_000_000_000_000);
    const canceled = intIn(r.canceled ?? 0, "canceled", 1_000_000_000_000);
    const topRaw = r.top_items ?? [];
    if (!Array.isArray(topRaw)) throw new Error("top_items는 배열이어야 합니다");
    if (topRaw.length > INGEST_MAX_TOP_ITEMS) throw new Error(`top_items는 ${INGEST_MAX_TOP_ITEMS}개 이하여야 합니다`);
    const top_items: { name: string; qty: number; revenue: number }[] = [];
    for (const t of topRaw) {
      if (!t || typeof t !== "object") continue;
      const it = t as Record<string, unknown>;
      const name = String(it.name ?? "").trim().slice(0, 80);
      if (!name) continue;
      top_items.push({
        name,
        qty: intIn(it.qty ?? 0, "top_items.qty", 1_000_000_000),
        revenue: intIn(it.revenue ?? 0, "top_items.revenue", 1_000_000_000_000),
      });
    }
    top_items.sort((a, b2) => b2.revenue - a.revenue || b2.qty - a.qty);
    byDate.set(sale_date, { sale_date, orders, qty, revenue, canceled, top_items: top_items.slice(0, INGEST_MAX_TOP_ITEMS) });
  }

  let days = byDate.size;
  if (b.days !== undefined && b.days !== null) {
    days = intIn(b.days, "days", INGEST_MAX_ROWS);
  }
  const rows = [...byDate.values()].sort((a, b2) => (a.sale_date < b2.sale_date ? -1 : 1));
  return { channel: ch, days, rows };
}

/** rows 를 channel_sales_daily upsert 행으로 바꾼다. */
export function toDailyUpsertRows(channel: IngestChannel, rows: ChannelSalesIngestRow[], fetchedAt: string) {
  return rows.map((r) => ({
    channel,
    sale_date: r.sale_date,
    orders: r.orders,
    qty: r.qty,
    revenue: r.revenue,
    canceled: r.canceled,
    top_items: r.top_items,
    fetched_at: fetchedAt,
  }));
}
