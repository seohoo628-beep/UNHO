// 프랜차이즈 본사 전용 「전 매장 신호등·랭킹」 보드 (2026-12-26 대표 지시 유료화 4번).
// · 대표(다점포 owner)·마스터에게만 허용, staff·manager 는 타 매장 숫자를 절대 못 본다(서버·클라이언트 가드).
// · 신호등 기준(원가율 38%↑·인건비율 35%↑·영업이익률 0%↓·오늘 마감 미제출 = 빨강), 정렬, 하위 3개 우선 점검, 데이터 없음 표기.
import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import {
  HQ_THRESHOLDS, buildHqBoard, formatHqDelta, formatHqPct, formatHqWon, hqBoardAccess, inspectionTargets,
  signalCounts, sortHqRows, type HqStoreRow,
} from "../src/tablehub/lib/hqBoard";
import { NAV, navAllowed } from "../src/tablehub/lib/nav";
import { canOf, type AnyRecord, type StoreId } from "../src/tablehub/lib/types";
import { HqBoardView } from "../src/tablehub/components/HqBoard";
import { buildSeed } from "../src/tablehub/lib/seed";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const TODAY = "2026-12-26";
const ALL: StoreId[] = ["black", "daewoon", "saebyeok", "matignon"];
let seq = 0;
const tx = (storeId: StoreId, date: string, type: "매출" | "매입" | "지출", amount: number, category: string, extra: Record<string, unknown> = {}): AnyRecord =>
  ({ id: `t-${++seq}`, kind: "tx", storeId, date, type, amount, category, ...extra } as AnyRecord);

// 매출 1,000만원(오늘 매출 포함) · 식자재 · 인건비 · 기타 지출을 골라 넣어 신호등을 만든다.
function monthFixture(storeId: StoreId, o: { sales?: number; food?: number; labor?: number; etc?: number; todaySales?: number; closedToday?: boolean }): AnyRecord[] {
  const out: AnyRecord[] = [];
  const sales = o.sales ?? 10_000_000;
  const todaySales = o.closedToday === false ? 0 : (o.todaySales ?? 1_000_000);
  if (sales - todaySales > 0) out.push(tx(storeId, `${TODAY.slice(0, 7)}-20`, "매출", sales - todaySales, "매장 매출"));
  if (todaySales > 0) out.push(tx(storeId, TODAY, "매출", todaySales, "매장 매출"));
  if (o.food) out.push(tx(storeId, `${TODAY.slice(0, 7)}-10`, "매입", o.food, "식자재"));
  if (o.labor) out.push(tx(storeId, `${TODAY.slice(0, 7)}-15`, "지출", o.labor, "인건비"));
  if (o.etc) out.push(tx(storeId, `${TODAY.slice(0, 7)}-18`, "지출", o.etc, "소모품"));
  return out;
}

test("접근 권한: master 는 전체, owner 는 매장 2곳 이상(다점포)만, manager·staff·guest 는 거부", () => {
  assert.equal(hqBoardAccess("master", ["daewoon"]).allowed, true);
  assert.equal(hqBoardAccess("master", []).allowed, true);
  assert.equal(hqBoardAccess("owner", ["black", "daewoon"]).allowed, true);
  assert.equal(hqBoardAccess("owner", ["black"]).allowed, false);
  assert.ok(hqBoardAccess("owner", ["black"]).reason.includes("2곳 이상"));
  assert.equal(hqBoardAccess("owner", []).allowed, false);
  for (const role of ["manager", "staff", "guest", "", null, undefined, "unknown"]) {
    const a = hqBoardAccess(role, ALL);
    assert.equal(a.allowed, false, String(role));
    assert.ok(a.reason.length > 0, String(role));
  }
});

test("staff·manager·게스트: 다른 매장 기록을 넘겨도 숫자를 하나도 만들지 않는다(rows 빈 배열)", () => {
  const seed = buildSeed(TODAY);
  for (const role of ["staff", "manager", "guest", null, undefined]) {
    const board = buildHqBoard({ role, stores: ALL, today: TODAY, records: seed });
    assert.equal(board.allowed, false, String(role));
    assert.deepEqual(board.rows, [], String(role));
    const json = JSON.stringify(board);
    assert.ok(!json.includes("currentSales") && !json.includes("costRate"), String(role));
    assert.ok(!json.includes("대운목장"), String(role));
  }
  // 매장 1곳뿐인 대표도 보드에 접근할 수 없다(다점포 권한 아님).
  const single = buildHqBoard({ role: "owner", stores: ["daewoon"], today: TODAY, records: seed });
  assert.equal(single.allowed, false);
  assert.deepEqual(single.rows, []);
});

test("다점포 대표(owner): 맡은 매장 밖 기록은 무시하고 그 매장들만 계산한다", () => {
  const seed = buildSeed(TODAY);
  const board = buildHqBoard({ role: "owner", stores: ["black", "daewoon"], today: TODAY, records: seed });
  assert.equal(board.allowed, true);
  assert.deepEqual(board.rows.map((r) => r.storeId), ["black", "daewoon"]);
  assert.ok(!JSON.stringify(board).includes("마티뇽"));
});

test("마스터 보드: 예시 데이터 4개 매장이 모두 계산되고, 당월 실매출이 장부 합계와 일치한다", () => {
  const seed = buildSeed(TODAY);
  const board = buildHqBoard({ role: "master", stores: ALL, today: TODAY, records: seed });
  assert.equal(board.allowed, true);
  assert.equal(board.rows.length, 4);
  assert.equal(board.month, "2026-12");
  assert.equal(board.prevMonth, "2026-11");
  for (const row of board.rows) {
    assert.equal(row.data, true, row.storeId);
    assert.equal(row.closedToday, true, row.storeId); // 예시 데이터는 오늘 매출이 있다
    assert.ok((row.currentSales ?? 0) > 0, row.storeId);
    assert.ok(row.profitRate != null && row.laborRate != null && row.costRate != null, row.storeId);
    const expectSales = seed
      .filter((r) => r.kind === "tx" && r.storeId === row.storeId && (r as { type: string }).type === "매출" && (r as { date: string }).date >= "2026-12-01" && (r as { date: string }).date <= TODAY)
      .reduce((a, r) => a + (r as { amount: number }).amount, 0);
    assert.equal(row.currentSales, expectSales, row.storeId);
    assert.equal(row.salesSource, "tx", row.storeId);
  }
  const names = board.rows.map((r) => r.name);
  for (const nm of ["대운목장&구도로통닭", "더블랙", "새벽국밥", "마티뇽서울"]) assert.ok(names.includes(nm), nm);
});

test("신호등 기준: 원가율 38%↑ · 인건비율 35%↑ · 영업이익률 0%↓ = 빨강, 경계 구간은 노랑, 모두 기준 이내면 초록", () => {
  const gi = (o: Parameters<typeof monthFixture>[1], storeId: StoreId = "black") =>
    buildHqBoard({ role: "master", stores: [storeId], today: TODAY, records: monthFixture(storeId, o) }).rows[0];

  const green = gi({ sales: 10_000_000, food: 2_500_000, labor: 2_000_000, etc: 500_000, todaySales: 1_000_000 });
  assert.equal(green.signal, "green", JSON.stringify(green.reasons));
  assert.equal(green.costRate, 25);
  assert.equal(green.laborRate, 20);
  assert.equal(green.profitRate, 50);
  assert.deepEqual(green.reasons, []);

  const costRed = gi({ sales: 10_000_000, food: 4_000_000, todaySales: 1_000_000 });
  assert.equal(costRed.signal, "red");
  assert.ok(costRed.reasons.some((r) => r.includes("원가율 40%")), costRed.reasons.join());
  assert.equal(costRed.costRate, 40);

  const costYellow = gi({ sales: 10_000_000, food: 3_600_000, todaySales: 1_000_000 });
  assert.equal(costYellow.costRate, 36);
  assert.equal(costYellow.signal, "yellow");

  const costAt38 = gi({ sales: 10_000_000, food: 3_800_000, todaySales: 1_000_000 });
  assert.equal(costAt38.costRate, 38);
  assert.equal(costAt38.signal, "red", "원가율 38% 는 빨강(38%↑)");

  const laborRed = gi({ sales: 10_000_000, food: 2_000_000, labor: 3_600_000, todaySales: 1_000_000 });
  assert.equal(laborRed.signal, "red");
  assert.ok(laborRed.reasons.some((r) => r.includes("인건비율 36%")), laborRed.reasons.join());

  const laborYellow = gi({ sales: 10_000_000, food: 2_000_000, labor: 3_200_000, todaySales: 1_000_000 });
  assert.equal(laborYellow.signal, "yellow");
  assert.equal(laborYellow.laborRate, 32);

  // 영업이익률 0% 이하 → 빨강
  const loss = gi({ sales: 10_000_000, food: 3_000_000, labor: 2_000_000, etc: 5_500_000, todaySales: 1_000_000 });
  assert.equal(loss.signal, "red");
  assert.ok(loss.profitRate! <= 0);
  assert.ok(loss.reasons.some((r) => r.includes("영업이익률")), loss.reasons.join());

  // 영업이익률 5% 미만 → 노랑
  const thin = gi({ sales: 10_000_000, food: 3_000_000, labor: 2_000_000, etc: 4_800_000, todaySales: 1_000_000 });
  assert.equal(thin.profitRate, 2);
  assert.equal(thin.signal, "yellow");
  assert.ok(thin.reasons.some((r) => r.includes("영업이익률 2%")), thin.reasons.join());
});

test("오늘 마감 미제출 → 빨강 · 오늘 매출이 없어도 최근 매출이 없으면 오탐하지 않는다", () => {
  const notClosed = buildHqBoard({ role: "master", stores: ["black"], today: TODAY, records: monthFixture("black", { sales: 10_000_000, food: 2_500_000, labor: 2_000_000, closedToday: false }) }).rows[0];
  assert.equal(notClosed.closedToday, false);
  assert.equal(notClosed.signal, "red");
  assert.ok(notClosed.reasons.includes("오늘 마감 미제출"), notClosed.reasons.join());

  // 오래전(지난달)에만 매출이 있는 매장은 오늘 마감 미제출을 신호로 얹지 않는다.
  const old = buildHqBoard({ role: "master", stores: ["black"], today: TODAY, records: [tx("black", "2026-11-10", "매출", 5_000_000, "매장 매출")] }).rows[0];
  assert.equal(old.closedToday, false);
  assert.ok(!old.reasons.includes("오늘 마감 미제출"), old.reasons.join());
});

test("지출 기록이 없으면 0%·100%로 「양호」가 되지 않게 판단 보류(노랑)로 둔다", () => {
  const row = buildHqBoard({ role: "master", stores: ["black"], today: TODAY, records: monthFixture("black", { sales: 5_000_000, todaySales: 1_000_000 }) }).rows[0];
  assert.equal(row.signal, "yellow");
  assert.ok(row.reasons.some((r) => r.includes("지출 기록이 없어")), row.reasons.join());
});

test("POS 월별 실매출이 있으면 장부 매출과 더하지 않고 POS 실매출을 당월 실매출로 쓴다", () => {
  const records: AnyRecord[] = [
    ...monthFixture("saebyeok", { sales: 1_000_000, food: 2_000_000, todaySales: 1_000_000 }),
    { id: "pm-1", kind: "posmonth", storeId: "saebyeok", month: "2026-12", source: "firstpos", businessDays: 24, gross: 22_000_000, discount: 2_000_000, net: 20_000_000, count: 900, avgTicket: 22222, supply: 18181818, vat: 1818182, payment: { total: 20_000_000, cash: 0, cashReceipt: 0, card: 20_000_000, other: 0 }, channel: { hall: 20_000_000, takeout: 0, delivery: 0 } } as AnyRecord,
  ];
  const row = buildHqBoard({ role: "master", stores: ["saebyeok"], today: TODAY, records }).rows[0];
  assert.equal(row.salesSource, "pos");
  assert.equal(row.currentSales, 20_000_000);
  assert.equal(row.costRate, 10); // 식자재 200만 ÷ POS 실매출 2,000만
  assert.equal(row.profit, 18_000_000);
  assert.equal(row.profitRate, 90);
});

test("전월 실매출과 전월 대비 % — 같은 달이면 전월 같은 기간(1일~오늘) 장부 매출과 비교한다", () => {
  const records: AnyRecord[] = [
    ...monthFixture("black", { sales: 10_000_000, food: 2_500_000, todaySales: 1_000_000 }),
    tx("black", "2026-11-05", "매출", 3_000_000, "매장 매출"),
    tx("black", "2026-11-20", "매출", 3_000_000, "매장 매출"),
    tx("black", "2026-11-28", "매출", 2_000_000, "매장 매출"), // 26일 이후 → 같은 기간 비교에서 빠진다
    tx("black", "2026-11-10", "매입", 2_000_000, "식자재"),
    tx("black", "2026-11-15", "지출", 2_000_000, "인건비"),
  ];
  const row = buildHqBoard({ role: "master", stores: ["black"], today: TODAY, records }).rows[0];
  assert.equal(row.currentSales, 10_000_000);
  assert.equal(row.prevSales, 8_000_000); // 전월 전체
  assert.equal(row.salesDeltaPct, 66.7); // (1,000만 − 600만) ÷ 600만 = +66.7%
  assert.equal(formatHqDelta(row.salesDeltaPct), "전월 대비 +66.7%");
  assert.equal(formatHqDelta(null), "전월 비교 기록 없음");
});

test("데이터가 없는 매장은 「데이터 없음」·「—」로 두고 순위에서 뺀다(가짜 숫자 금지)", () => {
  const records = monthFixture("black", { sales: 10_000_000, food: 2_500_000, labor: 2_000_000 });
  const board = buildHqBoard({ role: "master", stores: ["black", "matignon"], today: TODAY, records });
  const empty = board.rows.find((r) => r.storeId === "matignon")!;
  assert.equal(empty.signal, "none");
  assert.equal(empty.data, false);
  assert.equal(empty.name, "마티뇽서울");
  for (const v of [empty.currentSales, empty.prevSales, empty.salesDeltaPct, empty.costRate, empty.laborRate, empty.profit, empty.profitRate, empty.closedToday]) assert.equal(v, null);
  assert.equal(formatHqWon(empty.currentSales), "—");
  assert.equal(formatHqPct(empty.costRate), "—");
  // 정렬해도 데이터 없는 매장은 항상 맨 뒤
  for (const key of ["sales", "profitRate", "costRate", "laborRate"] as const) {
    assert.equal(sortHqRows(board.rows, key).at(-1)!.storeId, "matignon", key);
  }
  // 우선 점검(하위 3곳)에는 데이터 없는 매장이 들어가지 않는다
  assert.deepEqual(inspectionTargets(board.rows, 3).map((r) => r.storeId), ["black"]);
  assert.equal(signalCounts(board.rows).none, 1);
});

test("정렬: 매출순·이익률순은 큰 순, 원가율순·인건비율순은 낮은 순", () => {
  const rows: HqStoreRow[] = [
    { storeId: "a" as StoreId, name: "A", signal: "green", reasons: [], data: true, currentSales: 300, prevSales: null, salesDeltaPct: null, salesSource: "tx", costRate: 30, laborRate: 25, profit: 50, profitRate: 15, closedToday: true },
    { storeId: "b" as StoreId, name: "B", signal: "red", reasons: ["x"], data: true, currentSales: 100, prevSales: null, salesDeltaPct: null, salesSource: "tx", costRate: 42, laborRate: 18, profit: -10, profitRate: -10, closedToday: true },
    { storeId: "c" as StoreId, name: "C", signal: "yellow", reasons: ["y"], data: true, currentSales: 500, prevSales: null, salesDeltaPct: null, salesSource: "tx", costRate: 20, laborRate: 36, profit: 80, profitRate: 16, closedToday: false },
  ];
  assert.deepEqual(sortHqRows(rows, "sales").map((r) => r.storeId), ["c", "a", "b"]);
  assert.deepEqual(sortHqRows(rows, "profitRate").map((r) => r.storeId), ["c", "a", "b"]);
  assert.deepEqual(sortHqRows(rows, "costRate").map((r) => r.storeId), ["c", "a", "b"]);
  assert.deepEqual(sortHqRows(rows, "laborRate").map((r) => r.storeId), ["b", "a", "c"]);
});

test("하위 3개 우선 점검: 빨강 → 노랑 → 초록 순, 같은 등급이면 영업이익률 낮은 매장부터 최대 3곳", () => {
  const mk = (id: string, signal: HqStoreRow["signal"], profitRate: number | null, costRate: number | null = 30): HqStoreRow => ({
    storeId: id as StoreId, name: id, signal, reasons: [], data: true, currentSales: 100, prevSales: null, salesDeltaPct: null, salesSource: "tx",
    costRate, laborRate: 20, profit: 10, profitRate, closedToday: true,
  });
  const rows = [mk("g1", "green", 30), mk("y1", "yellow", 4), mk("r1", "red", -5), mk("r2", "red", 1), mk("r3", "red", 2), mk("y2", "yellow", 2)];
  assert.deepEqual(inspectionTargets(rows, 3).map((r) => r.storeId), ["r1", "r2", "r3"]);
  assert.deepEqual(inspectionTargets([mk("g1", "green", 10), mk("g2", "green", 30), mk("y1", "yellow", 4)], 3).map((r) => r.storeId), ["y1", "g1", "g2"]);
});

test("화면 렌더: 마스터 보드에 매장명·당월/전월 실매출·원가율·인건비율·영업이익(률)·오늘 마감·정렬 버튼이 나온다", () => {
  const seed = buildSeed(TODAY);
  const board = buildHqBoard({ role: "master", stores: ALL, today: TODAY, records: seed });
  const html = renderToStaticMarkup(React.createElement(HqBoardView, { board, sort: "sales", onSort: () => {}, onOpenStore: () => {} }));
  for (const k of ["우선 점검 매장", "전 매장 랭킹", "매출순", "이익률순", "원가율순", "인건비율순", "당월 실매출", "전월 실매출", "원가율", "인건비율", "영업이익(률)", "오늘 마감", "제출", "대운목장", "더블랙"]) {
    assert.ok(html.includes(k), k);
  }
  // 정렬 버튼 4개 · 매장 열기 버튼
  assert.equal((html.match(/aria-pressed=/g) ?? []).length, 4);
  assert.ok(html.includes("매장 열기") || html.includes("매장 홈으로"));
});

test("화면 렌더: 권한 없는 보드(allowed=false)는 매장명·숫자를 하나도 그리지 않는다", () => {
  const seed = buildSeed(TODAY);
  const board = buildHqBoard({ role: "staff", stores: ["daewoon"], today: TODAY, records: seed });
  const html = renderToStaticMarkup(React.createElement(HqBoardView, { board, sort: "sales", onSort: () => {}, onOpenStore: () => {} }));
  assert.ok(html.includes("전 매장 보드를 열 수 없습니다"));
  for (const k of ["전 매장 랭킹", "당월 실매출", "원가율", "대운목장", "더블랙", "매출순"]) assert.ok(!html.includes(k), k);
});

test("화면 렌더: 기록이 없는 매장은 「데이터 없음」과 「—」로 표시된다", () => {
  const records = monthFixture("black", { sales: 10_000_000, food: 2_500_000, labor: 2_000_000 });
  const board = buildHqBoard({ role: "master", stores: ["black", "matignon"], today: TODAY, records });
  const html = renderToStaticMarkup(React.createElement(HqBoardView, { board, sort: "sales", onSort: () => {}, onOpenStore: () => {} }));
  assert.ok(html.includes("마티뇽서울"));
  assert.ok(html.includes("데이터 없음"));
  assert.ok(html.includes("—"));
});

test("메뉴 노출: /tablehub/hq 는 마스터·다점포 대표에게만 보이고 직원·매니저 메뉴에는 없다", () => {
  const hq = NAV.find((n) => n.href === "/tablehub/hq");
  assert.ok(hq && hq.hq === true && hq.label.includes("신호등"));
  assert.equal(navAllowed(hq!, "master", ["daewoon"], canOf("master")), true);
  assert.equal(navAllowed(hq!, "owner", ["black", "daewoon"], canOf("owner")), true);
  assert.equal(navAllowed(hq!, "owner", ["black"], canOf("owner")), false);
  assert.equal(navAllowed(hq!, "manager", ["black", "daewoon"], canOf("manager")), false);
  assert.equal(navAllowed(hq!, "staff", ["black", "daewoon"], canOf("staff")), false);
  assert.equal(navAllowed(hq!, "guest", [], canOf("guest")), false);
  // 다른 메뉴는 예전과 같이 동작한다
  const members = NAV.find((n) => n.href === "/tablehub/members")!;
  assert.equal(navAllowed(members, "master", ALL, canOf("master")), true);
  assert.equal(navAllowed(members, "owner", ALL, canOf("owner")), false);
  assert.equal(navAllowed(members, "staff", ALL, canOf("staff")), false);
});

test("소스 배선: 서버 가드(thHqBoard)·클라이언트 가드·메뉴 필터·매장 등록 화면 링크가 붙어 있다", () => {
  // 서버 액션: who() 로 역할·매장을 다시 보고, 권한 없으면 DB(loadAll)를 읽기 전에 돌려보낸다.
  const srv = src("../src/tablehub/server/hq.ts");
  assert.ok(srv.includes('"use server"'));
  assert.ok(srv.includes("who()"));
  assert.ok(srv.includes("hqBoardAccess(w.role, w.stores)"));
  assert.ok(srv.includes("w.stores.includes(r.storeId)"));
  const deniedAt = srv.indexOf("!access.allowed");
  const loadAt = srv.indexOf("loadAll(");
  assert.ok(deniedAt > 0 && loadAt > deniedAt, "권한 없음 분기가 loadAll 보다 먼저여야 한다");
  assert.ok(srv.includes("if (w.mode !== \"live\" || !access.allowed)"));

  // 페이지: hqBoardAccess 로 먼저 막고, 서버 액션 결과 board 를 그린다. 1탭 진입은 setScope + /tablehub 이동.
  const page = src("../src/app/tablehub/hq/page.tsx");
  assert.ok(page.includes("hqBoardAccess(th.role, th.stores)"));
  assert.ok(page.includes("thHqBoard()"));
  assert.ok(page.includes("if (!access.allowed)"));
  assert.ok(page.includes("th.setScope(storeId)"));
  assert.ok(page.includes('router.push("/tablehub")'));
  assert.ok(page.includes("<HqBoardView"));

  // 사이드바·모바일 메뉴 모두 navAllowed 로 거른다.
  const shell = src("../src/tablehub/components/Shell.tsx");
  assert.ok(shell.includes("navAllowed(n, th.role, th.stores, th.can)"));
  assert.ok(shell.includes('const onHq = path.startsWith("/tablehub/hq")'));
  const mobile = src("../src/tablehub/components/MobileNav.tsx");
  assert.ok(mobile.includes("navAllowed(n, th.role, th.stores, th.can)"));
  // 매장 등록(프랜차이즈 본사) 화면에서 보드로 들어가는 링크
  assert.ok(src("../src/app/tablehub/stores/page.tsx").includes('href="/tablehub/hq"'));
  // 기준값(대표 지시)
  assert.equal(HQ_THRESHOLDS.costRed, 38);
  assert.equal(HQ_THRESHOLDS.laborRed, 35);
  assert.equal(HQ_THRESHOLDS.profitRed, 0);
});
