import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregateDaily, lastDays, kstDate, syncChannel, type OrderLine } from "../src/lib/channelSales";

const L = (orderId: string, date: string, name: string, qty: number, amount: number, canceled = false): OrderLine => ({ orderId, date, name, qty, amount, canceled });

test("채널 매출: 하루 합계 — 취소는 매출에서 빼고 따로 모으며, 주문 수는 주문번호 기준", () => {
  const rows = aggregateDaily("smartstore", [
    L("A", "2026-12-01", "튜브앰플", 2, 59800), L("A", "2026-12-01", "정제", 1, 26000),
    L("B", "2026-12-01", "튜브앰플", 1, 29900, true), L("C", "2026-12-02", "정제", 3, 78000), L("X", "날짜아님", "정제", 1, 1),
  ], ["2026-11-30", "2026-12-01", "2026-12-02"]);
  assert.deepEqual(rows.map((r) => [r.sale_date, r.orders, r.qty, r.revenue, r.canceled]), [["2026-11-30", 0, 0, 0, 0], ["2026-12-01", 1, 3, 85800, 29900], ["2026-12-02", 1, 3, 78000, 0]]);
  assert.deepEqual(rows[1].top_items, [{ name: "튜브앰플", qty: 2, revenue: 59800 }, { name: "정제", qty: 1, revenue: 26000 }]);
});

test("채널 매출: 날짜 — 한국 시간 기준, 최근 n일", () => {
  assert.equal(kstDate("2026-11-30T15:30:00Z"), "2026-12-01");
  assert.deepEqual(lastDays("2026-12-01", 3), ["2026-11-29", "2026-11-30", "2026-12-01"]);
});

test("채널 매출: 키가 없으면 건너뛰고, 실패는 기록만 남기고 밖으로 던지지 않는다", async () => {
  const log: any[] = []; let saved: any[] = [];
  const db = { from: (t: string) => (t === "channel_sync_log" ? { insert: async (r: any) => (log.push(r), {}) } : { upsert: async (r: any[]) => ((saved = r), { error: null }) }) };
  const skip = await syncChannel(db, "coupang", { configured: async () => false, fetch: async () => [] }, "2026-12-01", 3);
  assert.deepEqual([skip.ok, skip.skipped, log.length], [true, true, 0]);
  const fail = await syncChannel(db, "coupang", { configured: async () => true, fetch: async () => { throw new Error("쿠팡 주문 조회 실패 (403) IP 미등록"); } }, "2026-12-01", 3);
  assert.equal(fail.ok, false); assert.match(fail.message, /403/); assert.equal(log[0].ok, false);
  const ok = await syncChannel(db, "coupang", { configured: async () => true, fetch: async () => [L("A", "2026-12-01", "정제", 1, 26000), L("old", "2026-11-01", "정제", 1, 1)] }, "2026-12-01", 3);
  assert.deepEqual([ok.ok, ok.orders, saved.length, saved[2].revenue], [true, 1, 3, 26000]);
});

test("채널 매출: 쿠팡 서명 — signed-date 형식과 서명 대상(날짜+메서드+경로+쿼리)", async () => {
  const { coupangAuth } = await import("../src/lib/channels/coupang");
  const { createHmac } = await import("node:crypto");
  const h = coupangAuth("AK", "SK", "GET", "/v2/x/ordersheets", "status=ACCEPT", new Date("2026-12-01T03:04:05.678Z"));
  const sig = createHmac("sha256", "SK").update("261201T030405Z" + "GET" + "/v2/x/ordersheets" + "status=ACCEPT").digest("hex");
  assert.equal(h, `CEA algorithm=HmacSHA256, access-key=AK, signed-date=261201T030405Z, signature=${sig}`);
});

test("채널 매출: 쿠팡 금액 — v5 객체와 예전 숫자 둘 다 읽는다", async () => {
  const { money } = await import("../src/lib/channels/coupang");
  assert.deepEqual([money({ currencyCode: "KRW", units: 19900, nanos: 0 }), money(19900), money("19900"), money(null), money(undefined)], [19900, 19900, 19900, 0, 0]);
});
