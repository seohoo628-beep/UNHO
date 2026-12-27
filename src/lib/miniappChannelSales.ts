/**
 * 미니앱(운호 마케팅보드)용 채널 매출 요약.
 *
 * /api/miniapp/channel-sales 가 channel_sales_daily · channel_sync_log 를 읽어
 * 채널별 '이번 달 · 어제 · 최근 30일 · 일별 · 상위 상품 · 마지막 동기화'로 가공한다.
 * 금액은 /channel-sales 화면과 같은 규칙(결제일 한국 시간, 취소·반품 제외, VAT 포함)이고
 * 주문자 정보는 담지 않는다(합계만). 읽기 전용 · 미니앱 전용 키로만 열린다.
 */
import { timingSafeEqual } from "node:crypto";
import { CHANNELS, CHANNEL_LABEL, addDays, lastDays, type Channel } from "./channelSales";

/** app_settings 에 저장하는 미니앱 연동 키 이름(환경변수 MINIAPP_CHANNEL_SALES_KEY 가 있으면 그쪽이 우선). */
export const MINIAPP_CHANNEL_SALES_KEY_SETTING = "miniapp_channel_sales_key";
export const MINIAPP_CHANNEL_SALES_KEY_MIN_LEN = 24;

export type ChannelSalesDailyRow = {
  channel: string;
  sale_date: string;
  orders: number | null;
  qty: number | string | null;
  revenue: number | string | null;
  canceled: number | string | null;
  top_items: { name: string; qty: number | string; revenue: number | string }[] | null;
};

export type ChannelSyncLogRow = {
  channel: string;
  ran_at: string;
  ok: boolean;
  message: string | null;
  orders?: number | null;
  days?: number | null;
};

export type ChannelSalesSummary = {
  ok: true;
  today: string;
  month: string;
  days: number;
  range: { from: string; to: string };
  channels: Record<
    string,
    {
      label: string;
      month: { revenue: number; orders: number; qty: number };
      yesterday: { date: string; revenue: number; orders: number };
      last30: { revenue: number; orders: number; qty: number };
      daily: { date: string; orders: number; qty: number; revenue: number; canceled: number }[];
      top_items: { name: string; qty: number; revenue: number }[];
      last_sync: { ran_at: string; ok: boolean; message: string; orders: number | null; days: number | null } | null;
    }
  >;
};

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** x-api-key 비교(상수 시간). 기대 키가 최소 길이보다 짧으면 아무것도 통과시키지 않는다. */
export function verifyMiniappKey(given: string, expected: string): boolean {
  const e = (expected ?? "").trim();
  const g = (given ?? "").trim();
  if (e.length < MINIAPP_CHANNEL_SALES_KEY_MIN_LEN) return false;
  const a = Buffer.from(g, "utf8");
  const b = Buffer.from(e, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** channel_sales_daily 행을 채널별 요약으로 바꾼다. days 일 범위(오늘 포함)의 일별 값은 0으로 채운다. */
export function summarizeChannelSales(
  rows: ChannelSalesDailyRow[],
  logs: ChannelSyncLogRow[],
  today: string,
  days = 45
): ChannelSalesSummary {
  const span = Math.min(120, Math.max(1, Math.floor(days)));
  const range = lastDays(today, span);
  const rangeSet = new Set(range);
  const last30Set = new Set(lastDays(today, 30));
  const month = today.slice(0, 7);
  const yesterday = addDays(today, -1);

  const channels: ChannelSalesSummary["channels"] = {};
  for (const ch of CHANNELS as readonly Channel[]) {
    const byDate = new Map<string, { orders: number; qty: number; revenue: number; canceled: number }>();
    for (const r of rows ?? []) {
      if (r.channel !== ch || !rangeSet.has(r.sale_date)) continue;
      byDate.set(r.sale_date, {
        orders: num(r.orders),
        qty: num(r.qty),
        revenue: num(r.revenue),
        canceled: num(r.canceled),
      });
    }
    const sum = (pred: (d: string) => boolean) => {
      let revenue = 0;
      let orders = 0;
      let qty = 0;
      for (const [d, v] of byDate) {
        if (!pred(d)) continue;
        revenue += v.revenue;
        orders += v.orders;
        qty += v.qty;
      }
      return { revenue, orders, qty };
    };
    const monthSum = sum((d) => d.startsWith(month));
    const last30 = sum((d) => last30Set.has(d));
    const y = byDate.get(yesterday);
    const daily = range.map((d) => {
      const v = byDate.get(d);
      return { date: d, orders: v?.orders ?? 0, qty: v?.qty ?? 0, revenue: v?.revenue ?? 0, canceled: v?.canceled ?? 0 };
    });

    // 최근 30일 상위 상품(일별 상위 5개 합산 — /channel-sales 화면과 같은 방식)
    const items = new Map<string, { qty: number; revenue: number }>();
    for (const r of rows ?? []) {
      if (r.channel !== ch || !last30Set.has(r.sale_date)) continue;
      for (const it of r.top_items ?? []) {
        const name = String(it?.name ?? "").trim();
        if (!name) continue;
        const cur = items.get(name) ?? { qty: 0, revenue: 0 };
        cur.qty += num(it.qty);
        cur.revenue += num(it.revenue);
        items.set(name, cur);
      }
    }
    const topItems = [...items.entries()]
      .map(([name, v]) => ({ name, qty: v.qty, revenue: v.revenue }))
      .sort((a, b) => b.revenue - a.revenue || b.qty - a.qty)
      .slice(0, 8);

    const log = (logs ?? []).find((l) => l.channel === ch) ?? null;
    channels[ch] = {
      label: CHANNEL_LABEL[ch],
      month: { revenue: monthSum.revenue, orders: monthSum.orders, qty: monthSum.qty },
      yesterday: { date: yesterday, revenue: y?.revenue ?? 0, orders: y?.orders ?? 0 },
      last30: { revenue: last30.revenue, orders: last30.orders, qty: last30.qty },
      daily,
      top_items: topItems,
      last_sync: log
        ? {
            ran_at: log.ran_at,
            ok: !!log.ok,
            message: log.message ?? "",
            orders: log.orders == null ? null : num(log.orders),
            days: log.days == null ? null : num(log.days),
          }
        : null,
    };
  }

  return { ok: true, today, month, days: span, range: { from: range[0], to: today }, channels };
}
