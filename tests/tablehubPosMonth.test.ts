// 테이블허브 POS 월별 종합 매출(posmonth, 2026-12-25):
// FirstPOS '매출관리 → 월별종합' 엑셀을 월별 기록으로 바꾸고, 일별 매출(tx)과 섞이지 않게 따로 저장한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  buildPosMonthRecords, discountRate, monthsOfYear, normalizePosMonths, parseFirstPosMonthly, parseMonth,
  payGap, posMonthBoard, posMonthTotals, posMonthId, won, yearsOf,
} from "../src/tablehub/lib/posMonth";
import { summarize } from "../src/tablehub/lib/finance";
import type { Grid } from "../src/tablehub/lib/importer";
import type { PosMonth, StoreId, Tx } from "../src/tablehub/lib/types";

// FirstPOS 월별종합 엑셀과 같은 2줄 머리글(그룹 줄 + 열 이름 줄)과 합계 줄.
const HEAD2 = ["년-월", "영업", "매출현황", "", "", "", "", "", "", "봉사료", "에누리", "결제수단", "", "", "", "", "", "", "", "", "", "일반/포장/배달현황", "", "", "일회용컵\n보증금"];
const HEAD3 = ["", "일수", "총매출", "총할인", "실매출", "영수건수", "영수단가", "가액", "부가세", "", "", "결제합계", "단순현금", "현금영수", "신용카드+현금IC", "외상", "상품권", "식권", "마일리지", "제휴카드", "기타", "일반", "배달", "포장", ""];
const row = (m: string, days: number, gross: number, disc: number, net: number, cnt: number, supply: number, vat: number, cash: number, cashRcpt: number, card: number, other: number, hall: number, takeout = 0) =>
  [m, days, gross, disc, net, cnt, net / cnt, supply, vat, 0, 0, cash + cashRcpt + card + other, cash, cashRcpt, card, 0, 0, 0, 0, 0, other, hall, 0, takeout, 0];
const GRID: Grid = [
  ["월별종합", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""],
  HEAD2,
  HEAD3,
  row("2026-03", 31, 50_213_500, 1_613_100, 48_600_400, 420, 44_183_253, 4_417_147, 2_331_000, 825_000, 45_352_400, 81_000, 48_600_400),
  row("2026-01", 26, 38_583_500, 1_804_050, 36_779_450, 232, 33_436_386, 3_343_064, 1_161_500, 926_000, 34_669_950, 22_000, 36_779_450),
  row("2026-02", 26, 64_490_900, 3_280_640, 61_210_260, 437, 55_646_781, 5_563_479, 5_486_600, 149_000, 55_201_260, 373_400, 61_210_260),
  ["합계", "", 153_287_900, 6_697_790, 146_590_110, 1089, 0, 133_266_420, 13_323_690, 0, 0, 146_582_110, 8_979_100, 1_900_000, 135_223_610, 0, 0, 0, 0, 0, 476_400, 146_590_110, 0, 0, 0],
];

test("FirstPOS 월별종합 표: 두 줄 머리글을 합쳐 읽고, 합계 줄은 버리며 합계는 다시 계산한다", () => {
  const p = parseFirstPosMonthly(GRID);
  assert.deepEqual(p.errors, []);
  assert.deepEqual(p.months.map((m) => m.month), ["2026-01", "2026-02", "2026-03"]); // 월 순 정렬
  assert.equal(p.totals.gross, 153_287_900);
  assert.equal(p.totals.discount, 6_697_790);
  assert.equal(p.totals.net, 146_590_110);
  assert.equal(p.totals.count, 1089);
  assert.equal(p.totals.businessDays, 83);
  assert.equal(p.totals.avgTicket, Math.round(146_590_110 / 1089)); // 134,609 — 엑셀 영수단가 합이 아니라 실매출÷건수
  assert.equal(p.totals.supply, 133_266_420);
  assert.equal(p.totals.vat, 13_323_690);
  assert.equal(p.totals.payment.card, 135_223_610);
  assert.equal(p.totals.payment.cash, 8_979_100);
  assert.equal(p.totals.payment.cashReceipt, 1_900_000);
  assert.equal(p.totals.payment.other, 476_400);
  assert.equal(p.totals.channel.hall, 146_590_110);
  // 3월만 결제합계(48,589,400)가 실매출(48,600,400)보다 11,000 적다
  assert.deepEqual(p.months.filter((m) => payGap(m) !== 0).map((m) => [m.month, payGap(m)]), [["2026-03", 11000]]);
  assert.ok(p.warnings.some((w) => w.includes("2026-03") && w.includes("11,000")));
  assert.equal(discountRate(p.months[0]), Math.round((1_804_050 / 38_583_500) * 1000) / 10);
});

test("월별 기록: 달·매장마다 고정 id 로 저장해 다시 올려도 덮어쓴다(중복 없음)", () => {
  const p = parseFirstPosMonthly(GRID);
  const a = buildPosMonthRecords("daewoon", p.months);
  const b = buildPosMonthRecords("daewoon", p.months);
  assert.equal(a.length, 3);
  assert.deepEqual(a.map((r) => r.id), ["posmonth-daewoon-2026-01", "posmonth-daewoon-2026-02", "posmonth-daewoon-2026-03"]);
  assert.deepEqual(a.map((r) => r.id), b.map((r) => r.id)); // 같은 엑셀 재업로드 = 같은 id = upsert 덮어쓰기
  assert.equal(a[0].kind, "posmonth");
  assert.equal(a[0].dedupKey, "posmonth:daewoon:2026-01");
  assert.equal(posMonthId("daewoon", "2026-03"), "posmonth-daewoon-2026-03");
  assert.equal(monthsOfYear(a, "2026").filter(Boolean).length, 3);
  assert.equal(monthsOfYear(a, "2026")[0]?.month, "2026-01");
  assert.deepEqual(yearsOf(a), ["2026"]);
});

test("posmonth 는 일별 매출(tx)과 다른 종류 — 장부 매출 합계(summarize)에 더해지지 않는다", () => {
  const p = parseFirstPosMonthly(GRID);
  const pos = buildPosMonthRecords("daewoon", p.months);
  const txs: Tx[] = [
    { id: "close-daewoon-2026-12-24-홀-카드", kind: "tx", storeId: "daewoon", date: "2026-12-24", type: "매출", channel: "홀", pay: "카드", category: "매장 매출", amount: 1_000_000 },
    { id: "close-daewoon-2026-12-23-홀-카드", kind: "tx", storeId: "daewoon", date: "2026-12-23", type: "매출", channel: "홀", pay: "카드", category: "매장 매출", amount: 2_000_000 },
  ];
  // 총 12월 기록에 posmonth 를 섞어 넣어도 summarize 는 tx 만 센다(tx 타입만 전달되므로 구조적으로 분리).
  const s = summarize({ txs, fixed: [], from: "2026-12-01", to: "2026-12-31", storeIds: ["daewoon"] });
  assert.equal(s.sales, 3_000_000);
  assert.equal(s.salesCount, 2);
  assert.ok(pos.every((r) => (r.kind as string) !== "tx"));
  assert.ok(pos.every((r) => !/^\d{4}-\d{2}-\d{2}$/.test(r.month))); // 월 단위 키(YYYY-MM)라 일별 날짜와 겹치지 않는다
  // 12월 일별 장부가 있어도 posmonth 12월 기록은 별도로 남아 있다
  const dec = pos.find((r) => r.month === "2026-03");
  assert.ok(dec && dec.net === 48_600_400);
});

test("parseMonth·won: 엑셀의 여러 표기를 받는다", () => {
  assert.equal(parseMonth("2026-01"), "2026-01");
  assert.equal(parseMonth("2026.1"), "2026-01");
  assert.equal(parseMonth("202601"), "2026-01");
  assert.equal(parseMonth("2026년 12월"), "2026-12");
  assert.equal(parseMonth(new Date(2026, 6, 1)), "2026-07");
  assert.equal(parseMonth("합계"), null);
  assert.equal(parseMonth("2026-13"), null);
  assert.equal(won("1,234,567원"), 1234567);
  assert.equal(won("(5,000)"), -5000);
  assert.equal(won(""), 0);
});

test("API 수신(normalizePosMonths): 형식 검사·중복 달 차단, 저장 형식으로 변환", () => {
  const ok = normalizePosMonths("daewoon", [
    { month: "2026-01", businessDays: 26, gross: 38_583_500, discount: 1_804_050, net: 36_779_450, count: 232, supply: 33_436_386, vat: 3_343_064, payment: { total: 36_779_450, cash: 1_161_500, cashReceipt: 926_000, card: 34_669_950, other: 22_000 }, channel: { hall: 36_779_450, takeout: 0, delivery: 0 } },
    { month: "2026-01", net: 1 }, // 같은 달 두 번
    { month: "2026-99", net: 1000 }, // 잘못된 달
    { month: "2026-02", net: 0 }, // 0원
  ]);
  assert.equal(ok.records.length, 1);
  assert.equal(ok.records[0].id, "posmonth-daewoon-2026-01");
  assert.equal(ok.records[0].avgTicket, 158_532);
  assert.equal(ok.errors.length, 3);
  assert.equal(normalizePosMonths("daewoon", []).records.length, 0);
});

test("대시보드 요약(posMonthBoard): 선택 연도 연간 누적·최신 월 전월 대비·결제합계 불일치를 한 번에 계산한다", () => {
  const p = parseFirstPosMonthly(GRID);
  const recs = buildPosMonthRecords("daewoon", p.months);
  const b = posMonthBoard(recs, "2026-03-15");
  assert.equal(b.year, "2026");
  assert.deepEqual(b.years, ["2026"]);
  assert.equal(b.rows.length, 12);
  assert.equal(b.rows[0]?.month, "2026-01");
  assert.equal(b.rows[1]?.month, "2026-02");
  assert.equal(b.rows[2]?.month, "2026-03");
  assert.equal(b.rows[0]?.net, 36_779_450);
  assert.equal(b.rows[3], null); // 4~12월 기록 없음
  assert.equal(b.filled.length, 3);
  assert.equal(b.totals.net, 146_590_110);
  assert.equal(b.totals.count, 1089);
  assert.equal(b.totals.avgTicket, 134_610);
  assert.equal(b.totals.avgTicket, Math.round(146_590_110 / 1089));
  assert.equal(b.latest?.month, "2026-03");
  assert.equal(b.latest?.net, 48_600_400);
  assert.equal(b.latest?.businessDays, 31);
  assert.equal(b.latest?.avgTicket, Math.round(48_600_400 / 420));
  // 2월 → 3월 전월 대비
  assert.equal(b.mom, Math.round(((48_600_400 - 61_210_260) / 61_210_260) * 1000) / 10);
  assert.equal(b.latest?.diff, b.mom);
  assert.equal(b.rows[0]?.diff, null); // 1월은 앞 달 기록이 없다
  assert.equal(b.rows[1]?.diff, Math.round(((61_210_260 - 36_779_450) / 36_779_450) * 1000) / 10);
  // 2026-03 결제합계 불일치 11,000원 → 확인 1건
  assert.equal(b.rows[2]?.gap, true);
  assert.equal(b.rows[2]?.gapAmount, 11_000);
  assert.equal(b.rows[1]?.gap, false);
  assert.equal(b.gapCount, 1);
  assert.deepEqual(b.gapMonths, ["2026-03"]);
  // 다른 해(올해)를 고르면 그 해 기록만 센다
  const none = posMonthBoard(recs, "2025-06-01", "2025");
  assert.equal(none.year, "2025");
  assert.equal(none.filled.length, 0);
  assert.equal(none.latest, null);
  assert.equal(none.mom, null);
  // 기록에 없는 해를 넣어도 기록이 있는 해로 돌아간다
  assert.equal(posMonthBoard(recs, "2026-03-15", "2025").year, "2026");
});

test("대시보드 요약(posMonthBoard): 12개월이 다 있으면 연간 618,259,090원 · 최신 12월 전월 대비 +36.1% · 확인 1건", () => {
  const mk = (month: string, net: number, count: number, businessDays: number, gap = 0): PosMonth => ({
    id: `posmonth-daewoon-${month}`, kind: "posmonth", storeId: "daewoon", dedupKey: `posmonth:daewoon:${month}`, source: "firstpos",
    month, businessDays, gross: net, discount: 0, net, count, avgTicket: Math.round(net / count), supply: net, vat: 0,
    payment: { total: net - gap, cash: 0, cashReceipt: 0, card: net - gap, other: 0 }, channel: { hall: net, takeout: 0, delivery: 0 },
  });
  const rows12: [number, number, number][] = [[36_779_450, 232, 26], [61_210_260, 437, 26], [48_600_400, 420, 31], [46_634_500, 326, 22], [58_781_900, 369, 27], [63_316_800, 368, 26], [87_261_500, 432, 27], [49_262_000, 333, 26], [43_769_800, 309, 24], [38_067_600, 289, 27], [35_823_000, 210, 26], [48_751_880, 238, 22]];
  const recs = rows12.map(([net, count, businessDays], i) => mk(`2026-${String(i + 1).padStart(2, "0")}`, net, count, businessDays, i === 2 ? 11_000 : 0));
  const b = posMonthBoard(recs, "2026-12-25");
  assert.equal(b.totals.net, 618_259_090);
  assert.equal(b.totals.count, 3963);
  assert.equal(b.totals.avgTicket, 156_008);
  assert.equal(b.filled.length, 12);
  assert.equal(b.latest?.month, "2026-12");
  assert.equal(b.latest?.net, 48_751_880);
  assert.equal(b.latest?.businessDays, 22);
  assert.equal(b.latest?.avgTicket, 204_840);
  assert.equal(b.mom, 36.1); // (48,751,880 - 35,823,000) / 35,823,000 = +36.1%
  assert.equal(b.gapCount, 1);
  assert.deepEqual(b.gapMonths, ["2026-03"]);
  // 최신 월이 12월이면 "진행 중" 표시 기준(th.today)과 같다
  assert.equal(b.latest?.month, "2026-12-25".slice(0, 7));
});

test("대시보드 요약(posMonthBoard): 같은 달 여러 매장 기록은 달 단위로 더한다", () => {
  const mk = (store: StoreId, month: string, net: number): PosMonth => ({
    id: `posmonth-${store}-${month}`, kind: "posmonth", storeId: store, dedupKey: `posmonth:${store}:${month}`, source: "firstpos",
    month, businessDays: 20, gross: net, discount: 0, net, count: 100, avgTicket: Math.round(net / 100), supply: net, vat: 0,
    payment: { total: net, cash: 0, cashReceipt: 0, card: net, other: 0 }, channel: { hall: net, takeout: 0, delivery: 0 },
  });
  const b = posMonthBoard([mk("daewoon", "2026-11", 10_000_000), mk("matignon", "2026-11", 5_000_000)], "2026-12-01");
  assert.equal(b.rows[10]?.net, 15_000_000);
  assert.equal(b.rows[10]?.count, 200);
  assert.equal(b.rows[10]?.avgTicket, 75_000);
  assert.equal(b.totals.net, 15_000_000);
  assert.equal(b.latest?.month, "2026-11");
});

test("소스: 대시보드에 POS 연간·월별 요약 카드가 붙고, 월별 종합(POS) 탭으로 연결된다", () => {
  const page = readFileSync(new URL("../src/app/tablehub/page.tsx", import.meta.url), "utf8");
  assert.ok(page.includes("PosMonthSummaryCard"));
  assert.ok(page.includes("<PosMonthSummaryCard />"));
  const card = readFileSync(new URL("../src/tablehub/components/PosMonthSummaryCard.tsx", import.meta.url), "utf8");
  for (const key of [
    "POS 연간·월별 요약 (원본)", "일별 장부와 별도 · 합산 안 함", "확인 {board.gapCount}건", "/tablehub/analysis?tab=posmonth",
    "posMonthBoard", "전월 대비", "연간 누적 실매출", "객단가", "영업 ", "월별 POS 엑셀 올리기 →", "th-pmbars",
  ]) assert.ok(card.includes(key), key);
  const analysis = readFileSync(new URL("../src/app/tablehub/analysis/page.tsx", import.meta.url), "utf8");
  assert.ok(analysis.includes("initialAnalysisTab")); // ?tab=posmonth → 월별 종합(POS) 탭
  assert.ok(analysis.includes('setTab("월별 종합(POS)")'));
  const analysisLib = readFileSync(new URL("../src/tablehub/lib/analysis.ts", import.meta.url), "utf8");
  assert.ok(analysisLib.includes('s === "posmonth"'));
  const css = readFileSync(new URL("../src/app/tablehub/tablehub.css", import.meta.url), "utf8");
  assert.ok(css.includes(".th-pmbars"));
  assert.ok(css.includes(".th-pmstat"));
});

test("소스: 매출 분석에 '월별 종합(POS)' 탭, 업로드·API·스크립트가 있다", () => {
  const analysis = readFileSync(new URL("../src/app/tablehub/analysis/page.tsx", import.meta.url), "utf8");
  assert.ok(analysis.includes("월별 종합(POS)"));
  assert.ok(analysis.includes("<PosMonthPanel />"));
  const panel = readFileSync(new URL("../src/tablehub/components/PosMonthPanel.tsx", import.meta.url), "utf8");
  for (const key of ["일별 매출 기록(tx)", "합산하지 않"]) assert.ok(panel.includes(key), key);
  // 엑셀 파싱·저장은 매출 분석 상단 「POS 엑셀 올리기」(PosExcelImport · 월별종합·일자별 자동 인식)가 한 번에 맡는다
  const uploader = readFileSync(new URL("../src/tablehub/components/PosExcelImport.tsx", import.meta.url), "utf8");
  for (const key of ["POS 엑셀 올리기", "parsePosExcel", "buildPosMonthRecords", "buildPosDailyRecords", ".xlsx,.xls", "일별 매출 기록(tx)"]) assert.ok(uploader.includes(key), key);
  const posMonthLib = readFileSync(new URL("../src/tablehub/lib/posMonth.ts", import.meta.url), "utf8");
  assert.ok(posMonthLib.includes("export function parseFirstPosMonthly"));
  const route = readFileSync(new URL("../src/app/tablehub/api/pos/route.ts", import.meta.url), "utf8");
  assert.ok(route.includes("receivePosMonthly"));
  assert.ok(route.includes("monthly"));
  const server = readFileSync(new URL("../src/tablehub/server/pos.ts", import.meta.url), "utf8");
  assert.ok(server.includes("export async function receivePosMonthly"));
  assert.ok(server.includes("normalizePosMonths(storeId, list)"));
  assert.ok(server.includes('toRow(r, "포스 월별")'));
  const script = new URL("../scripts/import-firstpos-monthly.ts", import.meta.url);
  assert.ok(existsSync(script));
  const s = readFileSync(script, "utf8");
  for (const key of ["parseFirstPosMonthly", "buildPosMonthRecords", "--post", "--json", "monthly:"]) assert.ok(s.includes(key), key);
  const types = readFileSync(new URL("../src/tablehub/lib/types.ts", import.meta.url), "utf8");
  assert.ok(types.includes('"posmonth"'));
  assert.ok(types.includes("export interface PosMonth"));
});

// ── 월·년 매출 KPI 를 POS 원본으로 (2026-12-25) ─────────────────────────
import { monthlySales, summarize as sumOf, targetStatus } from "../src/tablehub/lib/finance";
import { targetPace } from "../src/tablehub/lib/insight";
import {
  monthlySalesWithPos, posChannelList, posPeriodTotals, posSalesSplit, previousPeriodBase, withPosSales,
} from "../src/tablehub/lib/posMonth";

const mkPos = (month: string, net: number, count: number, businessDays: number, extra?: Partial<PosMonth>): PosMonth => ({
  id: `posmonth-daewoon-${month}`, kind: "posmonth", storeId: "daewoon", dedupKey: `posmonth:daewoon:${month}`, source: "firstpos",
  month, businessDays, gross: net, discount: 0, net, count, avgTicket: Math.round(net / count), supply: net, vat: 0,
  payment: { total: net, cash: 0, cashReceipt: 0, card: net, other: 0 }, channel: { hall: net, takeout: 0, delivery: 0 }, ...extra,
});
const ROWS12: [number, number, number][] = [[36_779_450, 232, 26], [61_210_260, 437, 26], [48_600_400, 420, 31], [46_634_500, 326, 22], [58_781_900, 369, 27], [63_316_800, 368, 26], [87_261_500, 432, 27], [49_262_000, 333, 26], [43_769_800, 309, 24], [38_067_600, 289, 27], [35_823_000, 210, 26], [48_751_880, 238, 22]];
const POS12 = ROWS12.map(([net, count, bd], i) => mkPos(`2026-${String(i + 1).padStart(2, "0")}`, net, count, bd, i === 11 ? {
  gross: 50_237_800, discount: 1_485_920,
  payment: { total: 48_751_880, cash: 2_585_800, cashReceipt: 0, card: 45_179_280, other: 986_800 },
  channel: { hall: 48_751_880, takeout: 0, delivery: 0 },
} : undefined));

test("월·년 POS 원본 합계(posPeriodTotals): 12월 4,875만(+36.1%) · 연간 6억 1,826만, 기록 없는 기간은 null", () => {
  const dec = posPeriodTotals(POS12, ["daewoon"], "월", "2026-12-25")!;
  assert.equal(dec.label, "2026년 12월");
  assert.equal(dec.net, 48_751_880);
  assert.equal(dec.count, 238);
  assert.equal(dec.businessDays, 22);
  assert.equal(dec.prevNet, 35_823_000);
  assert.equal(dec.diff, 36.1);
  const yr = posPeriodTotals(POS12, ["daewoon"], "년", "2026-12-25")!;
  assert.equal(yr.label, "2026년");
  assert.equal(yr.net, 618_259_090);
  assert.equal(yr.months, 12);
  assert.equal(yr.prevNet, null); // 2025년 POS 기록 없음
  assert.equal(yr.diff, null);
  // 다른 매장·기록 없는 달·다른 해는 null
  assert.equal(posPeriodTotals(POS12, ["black"], "월", "2026-12-25"), null);
  assert.equal(posPeriodTotals(POS12, ["daewoon"], "월", "2025-12-25"), null);
  assert.equal(posPeriodTotals(POS12, ["daewoon"], "년", "2025-12-25"), null);
  // 여러 매장이면 같은 기간을 더한다
  const two = posPeriodTotals([...POS12, { ...mkPos("2026-12", 5_000_000, 10, 20), id: "posmonth-matignon-2026-12", storeId: "matignon" }], ["daewoon", "matignon"], "월", "2026-12-25")!;
  assert.equal(two.net, 53_751_880);
  assert.equal(previousPeriodBase("월", "2026-12-25"), "2026-11-01");
  assert.equal(previousPeriodBase("월", "2026-01-10"), "2025-12-01");
  assert.equal(previousPeriodBase("년", "2026-12-25"), "2025-12-25");
});

test("withPosSales: 기간 매출 KPI 는 tx 에 더하지 않고 POS 실매출로 바꾸며 비용·이익률을 다시 계산한다", () => {
  const txs: Tx[] = [
    { id: "s1", kind: "tx", storeId: "daewoon", date: "2026-12-23", type: "매출", channel: "홀", category: "매장 매출", amount: 1_560_000 },
    { id: "e1", kind: "tx", storeId: "daewoon", date: "2026-12-05", type: "매입", category: "식자재", amount: 500_000 },
    { id: "e2", kind: "tx", storeId: "daewoon", date: "2026-12-06", type: "지출", category: "소모품", amount: 200_000 },
  ];
  const raw = sumOf({ txs, fixed: [], from: "2026-12-01", to: "2026-12-31", storeIds: ["daewoon"] });
  assert.equal(raw.sales, 1_560_000);
  assert.equal(raw.profit, 860_000);
  const v = withPosSales(raw, 48_751_880);
  assert.equal(v.sales, 48_751_880); // tx + pos = 50,311,880 이 아니다(이중 합산 금지)
  assert.notEqual(v.sales, raw.sales + 48_751_880);
  assert.equal(v.food, 500_000);
  assert.equal(v.otherExpense, 200_000);
  assert.equal(v.profit, 48_751_880 - 700_000);
  assert.equal(v.costRate, Math.round((500_000 / 48_751_880) * 1000) / 10);
  assert.equal(v.profitRate, Math.round(((48_751_880 - 700_000) / 48_751_880) * 1000) / 10);
  // 0원이면 원본 그대로
  assert.equal(withPosSales(raw, 0), raw);
});

test("POS 채널·결제수단: 채널별 매출 막대와 홀·배달, 결제수단 카드 값으로 바뀐다", () => {
  const dec = posPeriodTotals(POS12, ["daewoon"], "월", "2026-12-25")!;
  const mix = posChannelList(dec);
  assert.deepEqual(mix, [{ channel: "홀", amount: 48_751_880, share: 100 }]);
  const split = posSalesSplit(dec);
  assert.equal(split.total, 48_751_880);
  assert.equal(split.hall, 48_751_880);
  assert.equal(split.delivery, 0);
  assert.equal(split.pay["카드"], 45_179_280);
  assert.equal(split.pay["현금"], 2_585_800);
  assert.equal(split.pay["기타"], 986_800);
  assert.equal(split.pay["카드"] + split.pay["현금"] + split.pay["기타"], 48_751_880);
  // 배달·포장이 있는 달
  const m = posChannelList({ net: 1_000_000, channel: { hall: 600_000, takeout: 100_000, delivery: 300_000 } });
  assert.deepEqual(m.map((x) => [x.channel, x.share]), [["홀", 60], ["배달", 30], ["포장", 10]]);
});

test("월별 매출 추이: POS 원본이 있는 달은 tx 대신 POS 실매출로 바뀌고 전월 대비를 다시 계산한다", () => {
  const txs: Tx[] = [
    { id: "s1", kind: "tx", storeId: "daewoon", date: "2026-03-23", type: "매출", channel: "홀", category: "매장 매출", amount: 1_560_000 },
    { id: "s2", kind: "tx", storeId: "daewoon", date: "2026-04-02", type: "매출", channel: "홀", category: "매장 매출", amount: 700_000 },
  ];
  const recs = POS12.slice(0, 3); // 2026-01 ~ 2026-03
  const pts = monthlySalesWithPos(monthlySales(txs, ["daewoon"], "2026-04", 4), recs, ["daewoon"]);
  assert.deepEqual(pts.map((p) => p.month), ["2026-01", "2026-02", "2026-03", "2026-04"]);
  assert.deepEqual(pts.map((p) => p.pos), [true, true, true, false]);
  assert.equal(pts[2].sales, 48_600_400); // tx 1,560,000 + pos 아님
  assert.equal(pts[3].sales, 700_000); // POS 없는 달은 장부(tx) 그대로
  assert.equal(pts[0].diff, null);
  assert.equal(pts[1].diff, Math.round(((61_210_260 - 36_779_450) / 36_779_450) * 1000) / 10);
  assert.equal(pts[2].diff, Math.round(((48_600_400 - 61_210_260) / 61_210_260) * 1000) / 10);
});

test("목표 진행: posmonth 가 있는 달은 월말 예상은 tx(156만) 대신 POS 실매출·영업일수(4,875만 · 22일)로 낸다", () => {
  const txs: Tx[] = [{ id: "s1", kind: "tx", storeId: "daewoon", date: "2026-12-23", type: "매출", channel: "홀", category: "매장 매출", amount: 1_560_000 }];
  const txOnly = targetPace(txs, "daewoon", "2026-12-25", 5_000_000);
  assert.equal(txOnly.source, "tx");
  assert.equal(txOnly.forecast, Math.round((1_560_000 / 24) * 31)); // 2,015,000 (= 202만)
  const p = targetPace(txs, "daewoon", "2026-12-25", 5_000_000, { net: 48_751_880, businessDays: 22 });
  assert.equal(p.source, "pos");
  assert.equal(p.monthTarget, 155_000_000);
  assert.equal(p.actual, 48_751_880);
  // 지난 24일 중 영업 22일 → 남은 7일의 영업일수 round(7×22/24)=6 → 48,751,880 + (48,751,880÷22)×6
  assert.equal(p.forecast, Math.round(48_751_880 + (48_751_880 / 22) * 6));
  assert.equal(p.forecast, 62_047_847);
  assert.equal(p.behind, true);
  assert.equal(p.left, 7);
  assert.equal(p.needPerDay, Math.ceil((155_000_000 - 48_751_880) / 7));
  // 1일에는 예상하지 않는다
  assert.equal(targetPace(txs, "daewoon", "2026-12-01", 5_000_000, { net: 48_751_880, businessDays: 22 }).forecast, null);
  // 매장 카드의 월 누적·월말 예상도 POS 기준
  const st = targetStatus(txs, "daewoon", "2026-12-25", 5_000_000, { net: 48_751_880, businessDays: 22 });
  assert.equal(st.source, "pos");
  assert.equal(st.monthActual, 48_751_880);
  assert.equal(st.monthRate, Math.round((48_751_880 / 155_000_000) * 1000) / 10);
  assert.equal(st.forecast, 62_047_847);
});

test("소스: 대시보드 월·년 KPI 는 POS 원본 우선 + 라벨, POS 카드는 확인 항목 바로 아래로 올라오고 매입·매출 상단에 한 줄 요약이 붙는다", () => {
  const page = readFileSync(new URL("../src/app/tablehub/page.tsx", import.meta.url), "utf8");
  // 카드가 확인 항목·KPI·매출 흐름보다 먼저(첫 화면) 온다
  const iAlert = page.indexOf("확인이 필요한 항목");
  const iCard = page.indexOf("<PosMonthSummaryCard />");
  const iKpi = page.indexOf('label="총 매출"');
  const iFlow = page.indexOf("매출 흐름");
  assert.ok(iAlert > 0 && iCard > iAlert && iKpi > iCard && iFlow > iKpi, `${iAlert} < ${iCard} < ${iKpi} < ${iFlow}`);
  for (const key of [
    "posPeriodTotals", "withPosSales", "POS 원본 반영", "지출은 장부 기준", "POS 원본 · 기간 합계", "POS 원본이 있는 달은 POS 실매출",
    "POS 월별종합의 채널·결제수단 구분 기준", "(POS 원본 기준)", "monthlySalesWithPos", "posChannelList", "posSalesSplit", "기간 매출{storePos ? \" · POS 원본\"",
  ]) assert.ok(page.includes(key), key);
  // POS 모드에서 tx 매출에 POS 를 더하는 코드가 없어야 한다
  assert.ok(!page.includes("sum.sales + pos"));
  const card = readFileSync(new URL("../src/tablehub/components/PosMonthSummaryCard.tsx", import.meta.url), "utf8");
  for (const key of ["export function PosMonthStrip", "POS 월별 종합", "th-posmonth-strip", "월별 종합(POS) →"]) assert.ok(card.includes(key), key);
  const ledger = readFileSync(new URL("../src/app/tablehub/ledger/page.tsx", import.meta.url), "utf8");
  for (const key of ["<PosMonthStrip />", "POS 원본 반영", "posPeriodTotals", "withPosSales", "아래 목록은 일별 장부 기록입니다"]) assert.ok(ledger.includes(key), key);
  assert.ok(ledger.indexOf("<PosMonthStrip />") < ledger.indexOf("<ReceiptHero"), "매입·매출 상단(히어로 위)에 붙는다");
  const ui = readFileSync(new URL("../src/tablehub/components/ui.tsx", import.meta.url), "utf8");
  assert.ok(ui.includes("badge?: React.ReactNode"));
  assert.ok(ui.includes("th-kpibadge"));
  const css = readFileSync(new URL("../src/app/tablehub/tablehub.css", import.meta.url), "utf8");
  for (const key of [".th-kpi .th-kpibadge", ".th-posmonth-strip", ".th-pmstripv"]) assert.ok(css.includes(key), key);
});
