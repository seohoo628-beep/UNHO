// 운호컴퍼니 홈 KPI·지연 정리 기준 (2026-12-27 홈 리디자인).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addDays, buildHomeChannelSummary, formatWon, partitionDueItems, type HomeSaleRow, type HomeSyncLog } from "../src/lib/homeKpi";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

const TODAY = "2026-12-27";
const row = (channel: string, sale_date: string, revenue: number, orders: number, fetched_at = "2026-12-27T00:10:00Z"): HomeSaleRow => ({ channel, sale_date, revenue, orders, fetched_at });

test("홈 KPI: 오늘·이번 달 매출과 주문 수를 채널 매출 행에서 합산한다", () => {
  const rows: HomeSaleRow[] = [
    row("smartstore", "2026-12-27", 32000, 1),
    row("smartstore", "2026-12-26", 65000, 2),
    row("coupang", "2026-12-26", 19900, 1),
    row("smartstore", "2026-11-30", 99999, 3), // 지난달 — 이번 달 합계에서 빠져야 한다
  ];
  const logs: HomeSyncLog[] = [
    { channel: "smartstore", ran_at: "2026-12-27T00:10:00Z", ok: true, message: "3일치 · 주문 3건" },
    { channel: "coupang", ran_at: "2026-12-26T21:50:00Z", ok: true, message: "3일치 · 주문 1건" },
  ];
  const s = buildHomeChannelSummary({
    rows, logs, today: TODAY,
    configured: { smartstore: true, cafe24: false, coupang: true },
  });
  assert.equal(s.todayRevenue, 32000);
  assert.equal(s.monthRevenue, 116900);
  assert.equal(s.todayOrders, 1);
  assert.equal(s.monthOrders, 4);
  assert.equal(s.hasData, true);
  assert.equal(s.connectedCount, 2);
  assert.equal(s.lastSyncedAt, "2026-12-27T00:10:00Z");

  const byKey = Object.fromEntries(s.channels.map((c) => [c.key, c]));
  assert.equal(byKey.smartstore.state, "connected");
  assert.equal(byKey.smartstore.monthRevenue, 97000);
  assert.equal(byKey.smartstore.todayRevenue, 32000);
  assert.equal(byKey.smartstore.sharePct, 83);
  assert.equal(byKey.coupang.monthRevenue, 19900);
  assert.equal(byKey.cafe24.state, "unlinked");
  assert.equal(byKey.cafe24.monthRevenue, null);
  assert.equal(byKey.cafe24.stateLabel, "미연동");
  assert.equal(byKey.groupbuy.state, "unlinked");
  assert.equal(byKey.groupbuy.linked, false);
  assert.equal(byKey.groupbuy.monthRevenue, null);
});

test("홈 KPI: 연동된 채널이 없거나 데이터가 없으면 숫자를 0원으로 꾸미지 않고 null 로 둔다", () => {
  const none = buildHomeChannelSummary({
    rows: [], logs: [], today: TODAY,
    configured: { smartstore: false, cafe24: false, coupang: false },
  });
  assert.deepEqual([none.todayRevenue, none.monthRevenue, none.todayOrders, none.hasData, none.connectedCount], [null, null, null, false, 0]);
  assert.ok(none.channels.every((c) => c.state === "unlinked" && c.monthRevenue === null && c.stateLabel === "미연동"));
  assert.equal(formatWon(none.todayRevenue), null);
  assert.equal(formatWon(0), "0원");
});

test("홈 KPI: 채널은 연동됐지만 마지막 실행이 실패하면 '동기화 오류'로 표시한다", () => {
  const logs: HomeSyncLog[] = [
    { channel: "smartstore", ran_at: "2026-12-26T21:50:00Z", ok: false, message: "403 GW.IP_NOT_ALLOWED" },
    { channel: "smartstore", ran_at: "2026-12-25T21:50:00Z", ok: true, message: "3일치 · 주문 2건" },
  ];
  const s = buildHomeChannelSummary({
    rows: [], logs, today: TODAY,
    configured: { smartstore: true, cafe24: false, coupang: false },
  });
  const ss = s.channels.find((c) => c.key === "smartstore")!;
  assert.equal(ss.state, "error");
  assert.equal(ss.stateLabel, "동기화 오류");
  assert.match(ss.lastMessage ?? "", /403/);
  assert.equal(ss.lastSyncAt, "2026-12-26T21:50:00Z");
});

test("지연 정리: 30일 초과는 보관함 건수로만, Top 3는 오늘·이번 주 마감을 먼저 보여 준다", () => {
  const it = (id: string, due: string, text = id) => ({ id, text, due, kind: "업무투두", href: "/todos" });
  const items = [
    it("old", addDays(TODAY, -31)),
    it("edge-30", addDays(TODAY, -30)),
    it("late-3", addDays(TODAY, -3)),
    it("today", TODAY),
    it("d2", addDays(TODAY, 2)),
    it("d7", addDays(TODAY, 7)),
    it("d8", addDays(TODAY, 8)),
    it("old2", addDays(TODAY, -138)),
  ];
  const p = partitionDueItems(items, TODAY);
  assert.equal(p.archivedCount, 2);
  assert.equal(p.activeTotal, 5);
  assert.equal(p.recentOverdue, 2);
  assert.equal(p.dueSoon, 3);
  assert.deepEqual(p.top.map((x) => x.id), ["today", "d2", "d7"]);
  assert.ok(!p.top.some((x) => x.id === "old" || x.id === "old2" || x.id === "d8"));

  // 이번 주 마감이 3건보다 적으면 최근 지연을 최신 순으로 채운다.
  const p2 = partitionDueItems([it("late-20", addDays(TODAY, -20)), it("late-2", addDays(TODAY, -2)), it("late-9", addDays(TODAY, -9))], TODAY);
  assert.deepEqual(p2.top.map((x) => x.id), ["late-2", "late-9", "late-20"]);
});

test("지연 정리: 빈 목록·잘못된 날짜는 조용히 건너뛴다", () => {
  const p = partitionDueItems([{ id: "x", text: "", due: "", kind: "", href: "" }], TODAY);
  assert.deepEqual([p.archivedCount, p.activeTotal, p.top.length], [0, 0, 0]);
});

test("홈 리디자인: 첫 진입(/)은 대표도 새 홈(/hub)으로 보내고, 기존 하단탭 경로는 그대로다", () => {
  const root = src("../src/app/page.tsx");
  assert.ok(root.includes('redirect("/hub")'));
  const tabs = src("../src/lib/bottomTabs.ts");
  for (const h of ['"/hub"', '"/ceo-todos"', '"/situation"', '"/sales"', '"/tablehub"']) assert.ok(tabs.includes(h), h);
  const page = src("../src/app/(app)/hub/page.tsx");
  const view = src("../src/app/(app)/hub/HomeView.tsx");
  // 홈 기본 화면은 라이트 스코프(.uh) + 채널 매출·오래된 지연 보관함을 쓴다.
  assert.ok(view.includes('className="uh"'));
  assert.ok(page.includes("buildHomeChannelSummary") && page.includes("partitionDueItems"));
  assert.ok(view.includes("오래된 지연 보관함"));
  assert.ok(view.includes("채널별 실적"));
  assert.ok(view.includes("오늘 체크리스트") && view.includes("전체 메뉴"));
  // 홈 본문(기본 뷰)에는 이모지·옛 파란 그라데이션 배너가 없다.
  for (const bad of ["사업 슬로건", "linear-gradient(120deg, #e0f2fe", "지연 {overdue.length}건", "👋", "🏢", "💸", "🎯", "🧾", "💳", "📈", "📉"]) {
    assert.ok(!view.includes(bad) && !page.includes(bad), `홈 페이지에 남으면 안 되는 옛 요소: ${bad}`);
  }
  for (const bad of ["👑", "✅", "📌", "🔥", "🌙", "⏰", "🏠"]) {
    assert.ok(!view.includes(bad) && !page.includes(bad), `홈 기본 화면에 남으면 안 되는 이모지: ${bad}`);
  }
});
