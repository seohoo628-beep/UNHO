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
  assert.ok(none.channels.every((c) => c.state === "unlinked" && c.monthRevenue === null && c.linked === false && c.source === "none"));
  assert.deepEqual(
    none.channels.map((c) => [c.key, c.stateLabel]),
    [["smartstore", "미연동"], ["cafe24", "미연동"], ["coupang", "미연동"], ["groupbuy", "기록 전"]],
  );
  assert.equal(formatWon(none.todayRevenue), null);
  assert.equal(formatWon(0), "0원");
});

test("홈 KPI: API 키가 없어도 운호 ERP 동기화 실매출이 있으면 'ERP 연동'으로 금액을 보여 준다", () => {
  // 2026-12-28 실데이터와 같은 모양: 스마트스토어는 API 키 없이 ERP 동기화 행·성공 로그만 있다.
  const rows: HomeSaleRow[] = [
    row("smartstore", "2026-12-27", 32000, 1, "2026-12-28T00:25:48Z"),
    row("smartstore", "2026-12-26", 65000, 2, "2026-12-28T00:25:48Z"),
    row("cafe24", "2026-12-27", 32850, 1, "2026-12-28T01:35:06Z"),
    row("cafe24", "2026-12-28", 0, 0, "2026-12-28T01:35:06Z"),
  ];
  const logs: HomeSyncLog[] = [
    { channel: "smartstore", ran_at: "2026-12-28T00:25:48Z", ok: true, message: "운호 ERP 동기화 · 45일치 · 주문 20건" },
    { channel: "cafe24", ran_at: "2026-12-28T01:35:06Z", ok: true, message: "3일치 · 주문 1건" },
  ];
  const s = buildHomeChannelSummary({
    rows, logs, today: "2026-12-28",
    configured: { smartstore: false, cafe24: true, coupang: false },
  });
  const byKey = Object.fromEntries(s.channels.map((c) => [c.key, c]));

  // 스마트스토어: 키는 없지만 ERP 동기화분 실매출을 그대로 표시한다.
  assert.equal(byKey.smartstore.linked, true);
  assert.equal(byKey.smartstore.source, "erp");
  assert.equal(byKey.smartstore.state, "connected");
  assert.equal(byKey.smartstore.stateLabel, "ERP 연동");
  assert.equal(byKey.smartstore.monthRevenue, 97000);
  assert.equal(byKey.smartstore.monthOrders, 3);
  assert.equal(byKey.smartstore.todayRevenue, 0);
  assert.equal(byKey.smartstore.lastMessage, "운호 ERP 동기화 · 45일치 · 주문 20건");

  // 카페24: 직접 API(OAuth) 연동은 '연동됨'.
  assert.equal(byKey.cafe24.source, "api");
  assert.equal(byKey.cafe24.stateLabel, "연동됨");
  assert.equal(byKey.cafe24.monthRevenue, 32850);
  assert.equal(byKey.cafe24.todayRevenue, 0);

  // 쿠팡은 데이터가 0건이라 미연동, 공구는 기록 전 — 숫자를 지어내지 않는다.
  assert.equal(byKey.coupang.linked, false);
  assert.equal(byKey.coupang.stateLabel, "미연동");
  assert.equal(byKey.coupang.monthRevenue, null);
  assert.equal(byKey.coupang.todayRevenue, null);
  assert.equal(byKey.groupbuy.linked, false);
  assert.equal(byKey.groupbuy.stateLabel, "기록 전");
  assert.equal(byKey.groupbuy.monthRevenue, null);

  assert.equal(s.connectedCount, 2);
  assert.equal(s.monthRevenue, 129850);
  assert.equal(s.todayRevenue, 0);
});

test("홈 KPI: 공구 발주서(channel=groupbuy)가 들어오면 공구 칸을 '발주서 반영'으로 금액을 보여 준다", () => {
  // 2026-12-29 요고(채주부 pick!) 공구 발주서: 12/28 7건 443,600원 · 12/29 6건 268,400원 · 상품 합계 712,000원
  const rows: HomeSaleRow[] = [
    row("smartstore", "2026-12-27", 32000, 1, "2026-12-28T00:25:48Z"),
    row("cafe24", "2026-12-27", 32850, 1, "2026-12-28T01:35:06Z"),
    row("groupbuy", "2026-12-28", 443600, 7, "2026-12-29T01:00:00Z"),
    row("groupbuy", "2026-12-29", 268400, 6, "2026-12-29T01:00:00Z"),
  ];
  const logs: HomeSyncLog[] = [
    { channel: "smartstore", ran_at: "2026-12-28T00:25:48Z", ok: true, message: "운호 ERP 동기화 · 45일치 · 주문 20건" },
    { channel: "cafe24", ran_at: "2026-12-28T01:35:06Z", ok: true, message: "3일치 · 주문 1건" },
    { channel: "groupbuy", ran_at: "2026-12-29T01:00:00Z", ok: true, message: "공구 발주서 반영 · 2일치 · 주문 13건 · 712,000원" },
  ];
  const s = buildHomeChannelSummary({
    rows, logs, today: "2026-12-29",
    configured: { smartstore: false, cafe24: true, coupang: false },
  });
  const byKey = Object.fromEntries(s.channels.map((c) => [c.key, c]));

  // 공구: ERP·API 가 아니라 발주서 집계이므로 '발주서 반영'으로 표시한다.
  assert.equal(byKey.groupbuy.linked, true);
  assert.equal(byKey.groupbuy.source, "invoice");
  assert.equal(byKey.groupbuy.state, "connected");
  assert.equal(byKey.groupbuy.stateLabel, "발주서 반영");
  assert.equal(byKey.groupbuy.monthRevenue, 712000);
  assert.equal(byKey.groupbuy.monthOrders, 13);
  assert.equal(byKey.groupbuy.todayRevenue, 268400);
  assert.equal(byKey.groupbuy.sharePct, 92); // 712,000 / 776,850

  // 이번 달 누적·오늘 합계에도 공구가 포함된다(스마트스토어·카페24 값은 그대로).
  assert.equal(byKey.smartstore.monthRevenue, 32000);
  assert.equal(byKey.cafe24.monthRevenue, 32850);
  assert.equal(s.monthRevenue, 776850);
  assert.equal(s.monthOrders, 15);
  assert.equal(s.todayRevenue, 268400);
  assert.equal(s.todayOrders, 6);
  assert.equal(s.connectedCount, 2); // API 연동 채널 수에는 공구를 넣지 않는다
});

test("홈 KPI: ERP 동기화 성공 로그만 있고 매출 행이 없는 채널도 연동으로 본다(금액은 null)", () => {
  const logs: HomeSyncLog[] = [
    { channel: "smartstore", ran_at: "2026-12-28T00:25:48Z", ok: true, message: "운호 ERP 동기화 · 45일치 · 주문 0건" },
  ];
  const s = buildHomeChannelSummary({
    rows: [], logs, today: "2026-12-28",
    configured: { smartstore: false, cafe24: false, coupang: false },
  });
  const ss = s.channels.find((c) => c.key === "smartstore")!;
  assert.equal(ss.linked, true);
  assert.equal(ss.source, "erp");
  assert.equal(ss.state, "connected");
  assert.equal(ss.stateLabel, "ERP 연동");
  assert.equal(ss.monthRevenue, null);
  assert.equal(ss.todayRevenue, null);
  assert.equal(s.connectedCount, 1);
});

test("홈 KPI: 매출 행이 있어도 마지막 실행이 실패면 '동기화 오류'가 우선한다", () => {
  const rows: HomeSaleRow[] = [row("cafe24", "2026-12-27", 32850, 1)];
  const logs: HomeSyncLog[] = [
    { channel: "cafe24", ran_at: "2026-12-27T21:50:50Z", ok: false, message: "카페24 주문 조회 실패 (400)" },
    { channel: "cafe24", ran_at: "2026-12-26T21:50:00Z", ok: true, message: "3일치 · 주문 1건" },
  ];
  const s = buildHomeChannelSummary({
    rows, logs, today: "2026-12-28",
    configured: { smartstore: false, cafe24: true, coupang: false },
  });
  const c24 = s.channels.find((c) => c.key === "cafe24")!;
  assert.equal(c24.state, "error");
  assert.equal(c24.stateLabel, "동기화 오류");
  assert.equal(c24.monthRevenue, 32850);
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

test("홈 KPI: 새 달 1일, 이번 달 행이 아직 없어도 지난달까지 실적이 있으면 '—·첫 동기화 대기'가 아니라 0원으로 보여 준다", () => {
  // 2027-01-02 대표 제보 화면: 1월 행이 없어 오늘 매출·이번 달 누적이 전부 '—'로 떴다.
  const rows: HomeSaleRow[] = [
    row("smartstore", "2026-12-31", 37800, 1, "2026-12-31T10:00:00Z"),
    row("smartstore", "2026-12-30", 93050, 1, "2026-12-31T10:00:00Z"),
    row("cafe24", "2026-12-27", 32850, 1, "2026-12-28T01:35:06Z"),
    row("groupbuy", "2026-12-30", 143900, 2, "2026-12-30T01:00:00Z"),
  ];
  const logs: HomeSyncLog[] = [
    { channel: "smartstore", ran_at: "2026-12-31T10:00:00Z", ok: true, message: "운호 ERP 동기화 · 45일치 · 주문 29건" },
    { channel: "cafe24", ran_at: "2026-12-28T01:35:06Z", ok: true, message: "3일치 · 주문 1건" },
    { channel: "groupbuy", ran_at: "2026-12-30T01:00:00Z", ok: true, message: "공구 발주서 반영 · 3일치 · 주문 21건 · 1,124,300원" },
  ];
  const cfg = { smartstore: false, cafe24: true, coupang: false };
  const s = buildHomeChannelSummary({ rows, logs, today: "2027-01-01", configured: cfg });
  assert.equal(s.hasData, true);
  assert.equal(s.todayRevenue, 0);
  assert.equal(s.monthRevenue, 0);
  assert.equal(s.todayOrders, 0);
  assert.equal(s.monthOrders, 0);
  const byKey = Object.fromEntries(s.channels.map((c) => [c.key, c]));
  assert.equal(byKey.smartstore.monthRevenue, 0);
  assert.equal(byKey.smartstore.todayRevenue, 0);
  assert.equal(byKey.smartstore.stateLabel, "ERP 연동");
  assert.equal(byKey.cafe24.monthRevenue, 0);
  assert.equal(byKey.groupbuy.monthRevenue, 0);
  assert.equal(byKey.groupbuy.stateLabel, "발주서 반영");
  // 한 번도 실적이 없고 연동도 안 된 채널만 그대로 null("—")로 둔다.
  assert.equal(byKey.coupang.monthRevenue, null);
  assert.equal(byKey.coupang.stateLabel, "미연동");

  // 1월 1일에 카페24 주문이 들어오면 바로 오늘·이번 달 합계가 된다(2027-01-02 실데이터: 36,000원 1건).
  const s2 = buildHomeChannelSummary({ rows: [...rows, row("cafe24", "2027-01-01", 36000, 1)], logs, today: "2027-01-01", configured: cfg });
  assert.equal(s2.todayRevenue, 36000);
  assert.equal(s2.monthRevenue, 36000);
  assert.equal(s2.todayOrders, 1);

  // 실적 행이 전혀 없으면(연동 전) 예전처럼 null 이다.
  const none = buildHomeChannelSummary({ rows: [], logs: [], today: "2027-01-01", configured: { smartstore: false, cafe24: false, coupang: false } });
  assert.equal(none.hasData, false);
  assert.equal(none.todayRevenue, null);
});

test("홈 KPI: 홈 페이지는 channel_sales_daily 를 월 경계로 자르지 않고 최근 행을 읽는다", () => {
  const page = src("../src/app/(app)/hub/page.tsx");
  assert.ok(page.includes('from("channel_sales_daily")'));
  assert.ok(!page.includes('.gte("sale_date", monthStart)'));
  assert.ok(page.includes(".limit(500)"));
  // 홈 하단 문구는 실제 동기화 경로(카페24=매일 06:50 · 스마트토어/쿠팡=ERP)와 맞는다.
  const view = src("../src/app/(app)/hub/HomeView.tsx");
  assert.ok(view.includes("카페24 = 매일 06:50 자동 동기화"));
  assert.ok(!view.includes("ERP 연동 = 운호 ERP 실주문 집계 · 매일 06:50 자동 동기화"));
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
