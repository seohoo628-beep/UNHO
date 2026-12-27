import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MINIAPP_CHANNEL_SALES_KEY_MIN_LEN,
  summarizeChannelSales,
  verifyMiniappKey,
  type ChannelSalesDailyRow,
  type ChannelSyncLogRow,
} from "../src/lib/miniappChannelSales";

const row = (
  sale_date: string,
  orders: number,
  revenue: number,
  top_items: { name: string; qty: number; revenue: number }[] = [],
  channel = "cafe24"
): ChannelSalesDailyRow => ({ channel, sale_date, orders, qty: orders, revenue, canceled: 0, top_items });

// 카페24 실측(2026-12-27 적재) 값 그대로
const DEC = [
  row("2026-12-20", 1, 0, [{ name: "주당의비결 주당비 숙취해소제 정제 알약 1박스 2박스 3박스", qty: 1, revenue: 0 }]),
  row("2026-12-22", 2, 32850, [{ name: "[공식] 주당의비결 정제 + 튜브앰플 1+1 듀오 세트", qty: 1, revenue: 32850 }]),
  row("2026-12-23", 1, 64800, [{ name: "[공식] 주당의비결 정제 + 튜브앰플 1+1 듀오 세트", qty: 1, revenue: 64800 }]),
  row("2026-12-27", 1, 32850, [{ name: "[연말연초 완벽 대비] 주당의비결 정제 1박스 · 3박스 · 5박스 최대 10% 할인", qty: 1, revenue: 32850 }]),
  row("2026-10-01", 5, 999999, [{ name: "범위 밖", qty: 1, revenue: 1 }], "smartstore"),
];
const LOGS: ChannelSyncLogRow[] = [
  { channel: "cafe24", ran_at: "2026-12-27T14:42:00.000Z", ok: true, message: "30일치 · 주문 5건", orders: 5, days: 30 },
];

test("미니앱 키: 길이·값이 맞을 때만 통과(짧은 기대값은 항상 거부)", () => {
  const key = "a".repeat(MINIAPP_CHANNEL_SALES_KEY_MIN_LEN + 8);
  assert.equal(verifyMiniappKey(key, key), true);
  assert.equal(verifyMiniappKey(key + "x", key), false);
  assert.equal(verifyMiniappKey("", key), false);
  assert.equal(verifyMiniappKey("short", "short"), false);
  assert.equal(verifyMiniappKey("", ""), false);
});

test("채널 매출 요약: 카페24 12월 130,500원 · 주문 5건, 어제 32,850원 · 1건, 일별은 0으로 채운다", () => {
  const s = summarizeChannelSales(DEC, LOGS, "2026-12-28", 45);
  const c = s.channels.cafe24;
  assert.deepEqual(c.month, { revenue: 130500, orders: 5, qty: 5 });
  assert.deepEqual(c.yesterday, { date: "2026-12-27", revenue: 32850, orders: 1 });
  assert.deepEqual(c.last30, { revenue: 130500, orders: 5, qty: 5 });
  assert.equal(c.daily.length, 45);
  assert.equal(c.daily[c.daily.length - 1].date, "2026-12-28");
  assert.deepEqual([c.daily[c.daily.length - 1].revenue, c.daily[c.daily.length - 2].revenue], [0, 32850]);
  assert.deepEqual(
    c.daily.filter((d) => d.revenue > 0 || d.orders > 0).map((d) => [d.date, d.orders, d.revenue]),
    [["2026-12-20", 1, 0], ["2026-12-22", 2, 32850], ["2026-12-23", 1, 64800], ["2026-12-27", 1, 32850]]
  );
  // 최근 30일 상위 상품 합산(매출 내림차순) — 다른 채널(smartstore) 행은 섞이지 않는다
  assert.equal(c.top_items[0].name, "[공식] 주당의비결 정제 + 튜브앰플 1+1 듀오 세트");
  assert.deepEqual([c.top_items[0].qty, c.top_items[0].revenue], [2, 97650]);
  assert.equal(c.top_items.some((it) => it.name === "범위 밖"), false);
  assert.deepEqual(c.last_sync, { ran_at: "2026-12-27T14:42:00.000Z", ok: true, message: "30일치 · 주문 5건", orders: 5, days: 30 });
  assert.deepEqual(s.channels.smartstore.month, { revenue: 0, orders: 0, qty: 0 });
  assert.deepEqual([s.today, s.month, s.range.to, s.days], ["2026-12-28", "2026-12", "2026-12-28", 45]);
});

test("채널 매출 요약: 행이 없어도 채널 3종은 0으로 내려온다", () => {
  const s = summarizeChannelSales([], [], "2026-12-28");
  assert.deepEqual(Object.keys(s.channels).sort(), ["cafe24", "coupang", "smartstore"]);
  assert.equal(s.channels.cafe24.last_sync, null);
  assert.equal(s.channels.cafe24.daily.length, 45);
  assert.equal(s.channels.cafe24.top_items.length, 0);
});
