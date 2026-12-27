import { test } from "node:test";
import assert from "node:assert/strict";
import {
  INGEST_CHANNELS,
  isIngestChannel,
  parseChannelSalesIngest,
  toDailyUpsertRows,
} from "../src/lib/channelSalesIngest";

// 운호 ERP 실주문 12월 일별(2026-12-20~27, 20건 792,000원)을 그대로 본뜬 동기화 본문.
const SMARTSTORE_BODY = {
  source: "erp",
  channel: "smartstore",
  days: 45,
  rows: [
    {
      sale_date: "2026-12-20",
      orders: 1,
      qty: 1,
      revenue: 29000,
      canceled: 0,
      top_items: [{ name: "주당의비결 정제", qty: 1, revenue: 29000 }],
    },
    { sale_date: "2026-12-22", orders: 5, qty: 9, revenue: 278200, canceled: 0, top_items: [] },
    { sale_date: "2026-12-23", orders: 4, qty: 4, revenue: 161800, canceled: 0, top_items: [] },
  ],
};

test("ERP 동기화 본문: 스마트스토어·쿠팡만 받는다", () => {
  assert.deepEqual([...INGEST_CHANNELS], ["smartstore", "coupang"]);
  assert.equal(isIngestChannel("smartstore"), true);
  assert.equal(isIngestChannel("coupang"), true);
  assert.equal(isIngestChannel("cafe24"), false);

  const p = parseChannelSalesIngest(SMARTSTORE_BODY);
  assert.equal(p.channel, "smartstore");
  assert.equal(p.days, 45);
  assert.equal(p.rows.length, 3);
  assert.deepEqual(p.rows[0], SMARTSTORE_BODY.rows[0]);
  assert.equal(p.rows.reduce((a, r) => a + r.orders, 0), 10);
  assert.equal(p.rows.reduce((a, r) => a + r.revenue, 0), 469000);

  const cp = parseChannelSalesIngest({ channel: "coupang", rows: [{ sale_date: "2026-12-27", orders: 0, qty: 0, revenue: 0, canceled: 0 }] });
  assert.equal(cp.channel, "coupang");
  assert.equal(cp.days, 1); // days 생략 시 행 수
});

test("카페24는 이 경로로 덮어쓸 수 없다(기존 130,500원 보호)", () => {
  assert.throws(() => parseChannelSalesIngest({ ...SMARTSTORE_BODY, channel: "cafe24" }), /카페24/);
  assert.throws(() => parseChannelSalesIngest({ ...SMARTSTORE_BODY, channel: "naver" }), /channel/);
  assert.throws(() => parseChannelSalesIngest(null), /본문/);
  assert.throws(() => parseChannelSalesIngest({ channel: "smartstore", rows: "x" }), /rows/);
});

test("행 검증: 날짜·음수·개수 상한, 같은 날짜는 마지막 값으로 합친다", () => {
  assert.throws(() => parseChannelSalesIngest({ channel: "smartstore", rows: [{ sale_date: "2026-13-40" }] }), /sale_date/);
  assert.throws(() => parseChannelSalesIngest({ channel: "smartstore", rows: [{ sale_date: "2026-12-01", revenue: -1 }] }), /revenue/);
  assert.throws(
    () =>
      parseChannelSalesIngest({
        channel: "smartstore",
        rows: [{ sale_date: "2026-12-01", top_items: Array.from({ length: 6 }, () => ({ name: "x", qty: 1, revenue: 1 })) }],
      }),
    /top_items/
  );
  const p = parseChannelSalesIngest({
    channel: "smartstore",
    rows: [
      { sale_date: "2026-12-01", orders: 1, qty: 1, revenue: 1000, canceled: 0 },
      { sale_date: "2026-12-01", orders: 2, qty: 2, revenue: 2000, canceled: 0, top_items: [{ name: "  정제  ", qty: 2, revenue: 2000 }] },
    ],
  });
  assert.equal(p.rows.length, 1);
  assert.deepEqual(p.rows[0], {
    sale_date: "2026-12-01",
    orders: 2,
    qty: 2,
    revenue: 2000,
    canceled: 0,
    top_items: [{ name: "정제", qty: 2, revenue: 2000 }],
  });
});

test("upsert 행: 채널·fetched_at 을 채우고 channel 외 값은 그대로", () => {
  const p = parseChannelSalesIngest(SMARTSTORE_BODY);
  const rows = toDailyUpsertRows(p.channel, p.rows, "2026-12-28T00:00:00.000Z");
  assert.equal(rows.length, 3);
  assert.equal(rows[1].channel, "smartstore");
  assert.equal(rows[1].sale_date, "2026-12-22");
  assert.equal(rows[1].revenue, 278200);
  assert.equal(rows[1].fetched_at, "2026-12-28T00:00:00.000Z");
});
