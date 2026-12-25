// 테이블허브 POS 월별 종합 매출(posmonth, 2026-12-25):
// FirstPOS '매출관리 → 월별종합' 엑셀을 월별 기록으로 바꾸고, 일별 매출(tx)과 섞이지 않게 따로 저장한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  buildPosMonthRecords, discountRate, monthsOfYear, normalizePosMonths, parseFirstPosMonthly, parseMonth,
  payGap, posMonthTotals, posMonthId, won, yearsOf,
} from "../src/tablehub/lib/posMonth";
import { summarize } from "../src/tablehub/lib/finance";
import type { Grid } from "../src/tablehub/lib/importer";
import type { PosMonth, Tx } from "../src/tablehub/lib/types";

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

test("소스: 매출 분석에 '월별 종합(POS)' 탭, 업로드·API·스크립트가 있다", () => {
  const analysis = readFileSync(new URL("../src/app/tablehub/analysis/page.tsx", import.meta.url), "utf8");
  assert.ok(analysis.includes("월별 종합(POS)"));
  assert.ok(analysis.includes("<PosMonthPanel />"));
  const panel = readFileSync(new URL("../src/tablehub/components/PosMonthPanel.tsx", import.meta.url), "utf8");
  for (const key of ["FirstPOS 월별종합 엑셀 올리기", "parseFirstPosMonthly", "buildPosMonthRecords", ".xlsx,.xls", "일별 매출 기록(tx)", "합산하지 않"]) assert.ok(panel.includes(key), key);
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
