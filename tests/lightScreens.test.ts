// CEO 투두·대표 상황판·영업현황 3화면 라이트 톤 통일 + 실매출 연동 검증.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { summarizeChannelMonth } from "../src/lib/channelMonth";
import { hidesFabOnMobile, isLightChromeRoute } from "../src/lib/lightChrome";
import {
  krw, mdtSalesState, pnlFromMonthly, pnlFromSnapshot, situationNotes,
  type Situation,
} from "../src/lib/situation";
import type { MonthlyPnl } from "../src/lib/pnl";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("모바일 AI 플로팅 버튼: CEO 투두·상황판·영업현황에서만 숨기고 하단 탭 더보기로 연다", () => {
  assert.equal(hidesFabOnMobile("/ceo-todos"), true);
  assert.equal(hidesFabOnMobile("/situation"), true);
  assert.equal(hidesFabOnMobile("/sales"), true);
  assert.equal(hidesFabOnMobile("/sales/sub"), true);
  assert.equal(hidesFabOnMobile("/hub"), false);
  assert.equal(hidesFabOnMobile("/channel-sales"), false);
  assert.equal(hidesFabOnMobile("/settings"), false);

  const ai = src("../src/components/AiAssistant.tsx");
  assert.ok(ai.includes("isLightChromeRoute(pathname)"));
  assert.ok(ai.includes("hidesFabOnMobile(pathname)"));
  assert.ok(ai.includes("ai-fab-hide-mobile"));
  assert.ok(ai.includes("unho:ai-open"), "더보기에서 여는 이벤트를 듣는다");
  // 보라 그라데이션은 라이트 화면에서 쓰지 않는다
  assert.ok(ai.includes('light ? "#1d1b18" : "linear-gradient(135deg, #7c5cff, #d946ef)"'));
  // 열린 AI 패널도 라이트 화면에서는 크림·잉크 톤
  assert.ok(ai.includes("ai-panel-light"));
  assert.ok(ai.includes('background: light ? "#1d1b18" : "linear-gradient(135deg, #7c5cff, #d946ef)"'));
  assert.ok(ai.includes('background: light ? "#fffdfa" : "var(--surface)"'));
  assert.ok(src("../src/components/BottomTabs.tsx").includes('new Event("unho:ai-open")'));
  assert.ok(src("../src/app/globals.css").includes(".ai-fab.ai-fab-hide-mobile"));
  assert.ok(src("../src/components/NotificationBell.tsx").includes('className="notif-badge"'));
  assert.ok(src("../src/app/(app)/hub/hub.css").includes(".topbar-home .notif-badge"));
  assert.ok(src("../src/components/PWAInstall.tsx").includes("isLightChromeRoute("));
});

test("통일 라이트 톤: 3화면이 같은 크림 토큰(.lt)과 topbar-home·tabbar-home 을 쓴다", () => {
  const css = src("../src/app/(app)/light.css");
  for (const v of ["#f6f3ee", "#fffdfa", "#e6e0d6", "#1d1b18", "#8a6a3b", "--hair: #f0ebe2"]) {
    assert.ok(css.includes(v), `라이트 토큰 누락: ${v}`);
  }
  assert.ok(css.includes(".lt {"));
  assert.ok(css.includes(".main:has(> .lt)"));
  assert.ok(css.includes("@media (max-width: 820px)"));
  // 전역 다크 카드·보라 버튼을 .lt 안에서 덮어쓴다
  assert.ok(css.includes(".lt .card {"));
  assert.ok(css.includes(".lt .btn.primary"));

  for (const p of ["../src/app/(app)/situation/page.tsx", "../src/app/(app)/ceo-todos/page.tsx", "../src/app/(app)/sales/page.tsx"]) {
    const body = src(p);
    assert.ok(body.includes('import "../light.css"'), `${p}: light.css`);
    assert.ok(body.includes('import "../hub/hub.css"'), `${p}: hub.css (topbar-home·tabbar-home)`);
    assert.ok(body.includes('className="lt"'), `${p}: .lt 래퍼`);
  }
  // 상황판은 공용 컴포넌트도 라이트 클래스만 쓴다(인라인 다크·보라 스타일 제거)
  const board = src("../src/components/SituationBoard.tsx");
  assert.ok(board.includes("lt-tiles") && board.includes("lt-tile"));
  assert.ok(!board.includes('className="card"'), "상황판 타일은 .card(다크 그림자) 대신 .lt-tile");
  assert.ok(!/linear-gradient|#7c5cff|#5b3fa8/i.test(board));
  // CEO 투두 슬로건도 노란 그라데이션 대신 크림 토큰(.lt-slogan)
  const ceo = src("../src/app/(app)/ceo-todos/page.tsx");
  assert.ok(ceo.includes("lt-slogan"));
  assert.ok(!ceo.includes("#fde68a"));
});

test("대표 상황판: 실매출은 channel_sales_daily, P&L 미갱신은 명확히 표시하고 비율은 막는다", () => {
  const monthly: MonthlyPnl = {
    periods: ["8월", "9월", "10월", "11월", "12월", "연간"],
    periodKind: "월",
    latestIdx: 1, // 9월까지만 매출 입력
    lines: [
      { key: "revenue", label: "총매출", kind: "won", values: [42528991, 31580, 0, 0, 0, 42763662] },
      { key: "op_profit", label: "영업이익", kind: "won", values: [-29009687, 30633, 0, 0, 0, -28888516] },
      { key: "op_margin", label: "영업이익률", kind: "pct", values: [-68.2, 97, 0, 0, 0, -67.6] },
    ],
  };
  const p = pnlFromMonthly(monthly, "2026-12-28");
  assert.ok(p);
  assert.equal(p.source, "sheet");
  assert.equal(p.label, "9월");
  assert.equal(p.revenue, 31580);
  assert.equal(p.opProfit, 30633);
  assert.equal(p.stale, true);
  assert.deepEqual(p.missingMonths, ["10월", "11월", "12월"]);
  assert.equal(p.margin, null, "미갱신 월의 97% 같은 왜곡된 비율은 내보내지 않는다");

  // 이번 달까지 입력된 시트면 최신으로 보고 비율도 표시한다
  const fresh: MonthlyPnl = { ...monthly, latestIdx: 4, lines: monthly.lines.map((l) => ({ ...l, values: [1, 2, 3, 4, 1000000, 7] })) };
  const pf = pnlFromMonthly(fresh, "2026-12-28");
  assert.ok(pf && pf.source === "sheet");
  assert.equal(pf.stale, false);
  assert.deepEqual(pf.missingMonths, []);

  // 시트를 못 읽고 오래된 스냅샷(09-18)으로 대체할 때도 미갱신 + 비율 없음
  const s = pnlFromSnapshot({ snapshot_date: "2026-09-18", revenue: 31580, op_profit: 30633, margin_pct: 97 }, "2026-12-28");
  assert.ok(s && s.source === "snapshot");
  assert.equal(s.stale, true);
  assert.equal(s.margin, null);
  assert.equal(s.label, "09/18");

  // P&L 은 시트 실시간 읽기 우선, pnl_snapshots 는 대체용
  const sit = src("../src/lib/situation.ts");
  assert.ok(sit.includes("fetchPnlRows"));
  assert.ok(sit.includes("extractMonthlyPnl"));
  assert.ok(sit.includes("pnlFromMonthly"));
  assert.ok(sit.includes("pnlFromSnapshot"));
  assert.ok(sit.includes('from("channel_sales_daily")'));
  assert.ok(sit.includes("summarizeChannelMonth"));
});

test("영업현황(mdt_sales): 기록 없음과 0원을 구분하고 payables 지연은 실제 잔액·건수로 표시한다", () => {
  assert.equal(mdtSalesState({ allSalesCount: 0, salesCount: 0, total: 0 }), "none");
  assert.equal(mdtSalesState({ allSalesCount: 5, salesCount: 0, total: 0 }), "no-month");
  assert.equal(mdtSalesState({ allSalesCount: 5, salesCount: 1, total: 1000 }), "has");

  const base: Situation = {
    today: "2026-12-28",
    pnl: pnlFromSnapshot({ snapshot_date: "2026-09-18", revenue: 31580, op_profit: 30633, margin_pct: 97 }, "2026-12-28"),
    cash: { recvOpen: 14000000, recvOverdue: 0, recvOverdueN: 0, recv7: 0, pay7: 0, payOverdue: 684350578, payOverdueN: 20, payOpen: 684350578, payLastDue: "2026-09-30" },
    stock: null, expiry: null,
    sales: { total: 0, byLine: [], accounts: 30, salesCount: 0, allSalesCount: 0 },
    channel: summarizeChannelMonth(
      [{ channel: "cafe24", sale_date: "2026-12-22", orders: 2, revenue: 32850 }, { channel: "cafe24", sale_date: "2026-12-23", orders: 1, revenue: 64800 }, { channel: "cafe24", sale_date: "2026-12-27", orders: 1, revenue: 32850 }],
      [{ channel: "cafe24", ran_at: "2026-12-27T14:42:57.279908+00:00", ok: true, message: "30일치 · 주문 5건" }],
      "2026-12-28"
    ),
    approvals: 0, todos: null, ai: null, cs: null,
  };
  const ch = base.channel!;
  assert.equal(ch.hasData, true);
  assert.equal(ch.monthRevenue, 130500);
  assert.equal(ch.monthOrders, 4);
  assert.equal(ch.yesterdayRevenue, 32850);
  assert.equal(ch.lastSyncAt, "2026-12-27T14:42:57.279908+00:00");
  const by = Object.fromEntries(ch.channels.map((c) => [c.channel, c]));
  assert.equal(by.cafe24.hasRows, true);
  assert.equal(by.smartstore.hasRows, false);
  assert.equal(by.coupang.hasRows, false);
  assert.equal(by.groupbuy.hasRows, false);

  const notes = situationNotes(base).join("\n");
  assert.match(notes, /P&L 스냅샷 기준일 09\/18\(미갱신\)/);
  assert.match(notes, /영업이익률 같은 비율은 표시하지 않습니다/);
  assert.match(notes, /미지급: payables 기준 지급예정일이 지난 잔액 6\.8억\(20건 · 지급예정일 최대 2026-09-30\)/);
  assert.match(notes, /channel_sales_daily 실제 수집분\(카페24\(자사몰\)\)/);
  assert.match(notes, /스마트스토어·쿠팡·공구 미집계/);
  assert.match(notes, /“기록 전”/);
  assert.equal(krw(684350578), "6.8억");
  assert.equal(krw(130500), "13만");
});

test("채널 월 요약: 수집 행이 없으면 0원이 아니라 null(미집계)로 둔다", () => {
  const empty = summarizeChannelMonth([], [], "2026-12-28");
  assert.equal(empty.hasData, false);
  assert.equal(empty.monthRevenue, null);
  assert.equal(empty.yesterdayRevenue, null);
  assert.equal(empty.lastSyncAt, null);
  assert.ok(empty.channels.every((c) => c.hasRows === false && c.lastOk === null));

  // 어제가 지난달이어도(1일) 어제 합계를 잡는다
  const r = summarizeChannelMonth(
    [{ channel: "cafe24", sale_date: "2026-11-30", orders: 1, revenue: 5000 }, { channel: "cafe24", sale_date: "2026-12-01", orders: 1, revenue: 9000 }],
    [{ channel: "cafe24", ran_at: "2026-11-30T21:00:00Z", ok: false, message: "실패" }],
    "2026-12-01"
  );
  assert.equal(r.monthRevenue, 9000);
  assert.equal(r.yesterdayRevenue, 5000);
  assert.equal(r.channels.find((c) => c.channel === "cafe24")!.lastOk, false);
});

test("채널 월 요약: 공구 발주서(groupbuy) 행도 채널 목록과 합계에 함께 잡힌다", () => {
  const r = summarizeChannelMonth(
    [
      { channel: "smartstore", sale_date: "2026-12-28", orders: 1, revenue: 10000 },
      { channel: "groupbuy", sale_date: "2026-12-28", orders: 7, revenue: 443600 },
      { channel: "groupbuy", sale_date: "2026-12-29", orders: 6, revenue: 268400 },
    ],
    [{ channel: "groupbuy", ran_at: "2026-12-29T01:00:00Z", ok: true, message: "공구 발주서 반영 · 2일치 · 주문 13건 · 712,000원" }],
    "2026-12-29"
  );
  const gb = r.channels.find((c) => c.channel === "groupbuy")!;
  assert.equal(gb.label, "공구");
  assert.equal(gb.hasRows, true);
  assert.equal(gb.monthRevenue, 712000);
  assert.equal(gb.monthOrders, 13);
  assert.equal(gb.lastOk, true);
  assert.equal(r.monthRevenue, 722000);
  assert.equal(r.monthOrders, 14);
  assert.deepEqual(r.channels.map((c) => c.channel), ["smartstore", "cafe24", "coupang", "groupbuy"]);
});

test("영업현황 화면: 온라인 실매출 카드 + 기록 전/미집계 구분, 기능 유지", () => {
  const sales = src("../src/app/(app)/sales/page.tsx");
  const cl = src("../src/app/(app)/sales/MudangteaClient.tsx");
  assert.ok(sales.includes('from("channel_sales_daily")'));
  assert.ok(sales.includes("summarizeChannelMonth"));
  assert.ok(cl.includes("ChannelStrip"));
  assert.ok(cl.includes("이번 달 온라인 매출"));
  assert.ok(cl.includes("기록 전"));
  assert.ok(cl.includes("미집계"));
  assert.ok(cl.includes('href="/channel-sales"'));
  // 기존 기능(저장·삭제·설정·판매 기록 추가) 유지
  for (const k of ["+ 판매처 추가", "+ 판매 기록 추가", "+ 입고 로트 추가", "saveMdt", "deleteMdt", "saveMdtSettings"]) {
    assert.ok(cl.includes(k), `영업현황 기능 유지: ${k}`);
  }
  const board = src("../src/components/SituationBoard.tsx");
  assert.ok(board.includes("기록 전"));
  assert.ok(board.includes("기한 경과 미지급"));
  assert.ok(board.includes("lt-basis"));
  // 라이트 상단바 라우트에 3화면 포함
  for (const p of ["/ceo-todos", "/situation", "/sales"]) assert.equal(isLightChromeRoute(p), true);
});
