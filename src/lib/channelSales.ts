/**
 * 판매 채널 매출 연동 — 공통 규칙(집계·저장·실행 기록).
 * 채널별 호출 코드는 src/lib/channels/* 에 있고, 여기서는 "주문 줄 → 하루 합계"만 다룬다.
 * 주문자 정보는 받지도 저장하지도 않는다.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Db = { from(table: string): any };
export const CHANNELS = ["smartstore", "cafe24", "coupang"] as const;
export type Channel = (typeof CHANNELS)[number];
export const CHANNEL_LABEL: Record<Channel, string> = { smartstore: "스마트스토어", cafe24: "카페24(자사몰)", coupang: "쿠팡" };

/** 채널에서 읽은 주문 한 줄(상품 단위). date 는 한국 시간 YYYY-MM-DD. */
export type OrderLine = { orderId: string; date: string; name: string; qty: number; amount: number; canceled: boolean };
export type DailyRow = { channel: Channel; sale_date: string; orders: number; qty: number; revenue: number; canceled: number; top_items: { name: string; qty: number; revenue: number }[] };

export const kstDate = (d: Date | string | number) => new Date(new Date(d).getTime() + 9 * 3600000).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
/** 오늘 포함 최근 n일의 날짜 목록(오래된 날부터). */
export const lastDays = (today: string, n: number) => Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));

/**
 * 주문 줄을 하루 단위로 합친다. 취소·반품 줄은 매출에서 빼고 canceled 에 모은다.
 * 주문 수는 취소되지 않은 줄이 하나라도 있는 주문번호의 수. days 에 있는 날짜는 주문이 없어도 0으로 채운다
 * (어제 값이 남아 있다가 취소로 0이 된 날을 덮어쓰기 위해).
 */
export function aggregateDaily(channel: Channel, lines: OrderLine[], days: string[] = []): DailyRow[] {
  const by = new Map<string, { ids: Set<string>; qty: number; revenue: number; canceled: number; items: Map<string, { qty: number; revenue: number }> }>();
  const slot = (d: string) => by.get(d) ?? by.set(d, { ids: new Set(), qty: 0, revenue: 0, canceled: 0, items: new Map() }).get(d)!;
  for (const d of days) slot(d);
  for (const l of lines) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(l.date)) continue;
    const s = slot(l.date);
    const amount = Math.round(l.amount || 0);
    if (l.canceled) { s.canceled += amount; continue; }
    s.ids.add(l.orderId);
    s.qty += l.qty || 0;
    s.revenue += amount;
    const it = s.items.get(l.name) ?? s.items.set(l.name, { qty: 0, revenue: 0 }).get(l.name)!;
    it.qty += l.qty || 0;
    it.revenue += amount;
  }
  return [...by.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([sale_date, s]) => ({
      channel, sale_date, orders: s.ids.size, qty: s.qty, revenue: s.revenue, canceled: s.canceled,
      top_items: [...s.items.entries()].map(([name, v]) => ({ name: name.slice(0, 80), ...v })).sort((a, b) => b.revenue - a.revenue).slice(0, 5),
    }));
}

export async function storeDaily(db: Db, rows: DailyRow[]): Promise<number> {
  if (!rows.length) return 0;
  const { error } = await db.from("channel_sales_daily").upsert(rows.map((r) => ({ ...r, fetched_at: new Date().toISOString() })), { onConflict: "channel,sale_date" });
  if (error) throw error;
  return rows.length;
}

export type SyncOutcome = { channel: Channel; ok: boolean; skipped?: boolean; orders?: number; days?: number; message: string };
export type Fetcher = { configured: () => Promise<boolean>; fetch: (from: string, to: string) => Promise<OrderLine[]> };

/**
 * 채널 하나를 가져와 저장한다. 키가 없으면 건너뛰고, 실패해도 예외를 밖으로 내지 않는다(다른 채널은 계속 돈다).
 * 실행 결과는 channel_sync_log 에 남긴다.
 */
export async function syncChannel(db: Db, channel: Channel, f: Fetcher, today: string, days: number): Promise<SyncOutcome> {
  if (!(await f.configured())) return { channel, ok: true, skipped: true, message: "API 키 미설정" };
  const range = lastDays(today, days);
  let out: SyncOutcome;
  try {
    const lines = await f.fetch(range[0], range[range.length - 1]);
    const rows = aggregateDaily(channel, lines.filter((l) => l.date >= range[0] && l.date <= range[range.length - 1]), range);
    await storeDaily(db, rows);
    const orders = rows.reduce((a, r) => a + r.orders, 0);
    out = { channel, ok: true, orders, days, message: `${days}일치 · 주문 ${orders}건` };
  } catch (e) {
    out = { channel, ok: false, days, message: (e instanceof Error ? e.message : String((e as { message?: string })?.message ?? "가져오기 실패")).slice(0, 500) };
  }
  try {
    await db.from("channel_sync_log").insert({ channel, ok: out.ok, days, orders: out.orders ?? null, message: out.message });
  } catch { /* 기록 실패는 무시 */ }
  return out;
}

/** HTTP 응답이 실패면 채널·상태·본문 앞부분을 담은 오류를 던진다(화면에서 원인을 바로 보게). */
export async function okJson(res: Response, what: string): Promise<any> {
  const text = await res.text();
  if (!res.ok) throw new Error(`${what} 실패 (${res.status}) ${text.slice(0, 300)}`);
  try { return JSON.parse(text); } catch { throw new Error(`${what}: JSON이 아닌 응답 ${text.slice(0, 120)}`); }
}
