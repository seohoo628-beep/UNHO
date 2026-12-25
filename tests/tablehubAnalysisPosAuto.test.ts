// 테이블허브 매출 분석 POS 자동 적용 (2026-12-25):
//  · FirstPOS '일자별 매출' 엑셀 → 일별 매출(tx) 저장 (중복 없음 · 같은 날짜 장부는 대체)
//  · 매출 분석 스마트 기본 탭(월별 종합(POS) 자동 선택) · 요일·시간대 빈 상태 안내 배너
//  · 엑셀 한 장으로 월별종합 / 일자별 매출 자동 감지
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildPosDailyRecords, dailyChannel, dailyPay, isPosDailyTx, parseFirstPosDaily, parseHourLabel, posDailyDedupKey, posDailyId,
  replacedDailySales,
} from "../src/tablehub/lib/posDaily";
import { parsePosExcel, POS_EXCEL_UNKNOWN_ERROR } from "../src/tablehub/lib/posExcel";
import {
  ANALYSIS_POS_MIN_DAILY_DAYS, analysisPosState, analysisTabFromQuery, dailySalesDayCount, defaultPosStore, hasPosMonthRecord, initialAnalysisTab,
} from "../src/tablehub/lib/analysis";
import { hourlySales, weekdaySales } from "../src/tablehub/lib/insight";
import type { Grid } from "../src/tablehub/lib/importer";
import type { PosMonth, StoreId, Tx } from "../src/tablehub/lib/types";

const cssHas = (s: string) => readFileSync(new URL("../src/app/tablehub/tablehub.css", import.meta.url), "utf8").includes(s);

// ── FirstPOS '일자별 매출' 엑셀과 같은 2줄 머리글(그룹 줄 + 열 이름 줄)과 합계 줄 ──
const D_GROUP = ["일자", "매출현황", "매출현황", "매출현황", "매출현황", "매출현황", "매출현황", "매출현황", "결제수단", "결제수단", "결제수단", "결제수단", "결제수단", "일반/포장/배달현황", "일반/포장/배달현황", "일반/포장/배달현황"];
const D_HEAD = ["일자", "총매출", "총할인", "실매출", "영수건수", "영수단가", "가액", "부가세", "결제합계", "단순현금", "현금영수", "신용카드+현금IC", "기타", "일반", "배달", "포장"];
const drow = (date: string, gross: number, disc: number, net: number, cnt: number, cash: number, card: number, etc: number, hall: number, takeout = 0, delivery = 0) =>
  [date, gross, disc, net, cnt, Math.round(net / Math.max(1, cnt)), net - Math.round(net / 11), Math.round(net / 11), cash + card + etc, cash, 0, card, etc, hall, delivery, takeout];
const D_GRID: Grid = [
  ["일자별 매출", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""],
  D_GROUP,
  D_HEAD,
  drow("2026-12-22", 2_380_000, 40_000, 2_340_000, 12, 200_000, 2_100_000, 40_000, 2_340_000),
  drow("2026-12-21", 1_760_000, 0, 1_760_000, 9, 100_000, 1_600_000, 60_000, 1_760_000),
  drow("2026-12-24", 2_090_000, 30_000, 2_060_000, 10, 0, 2_000_000, 60_000, 2_000_000, 60_000),
  ["2026-12-23", 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // 실매출 0원 → 경고 후 제외
  ["합계", 6_230_000, 70_000, 6_160_000, 31, 300_000, 5_700_000, 160_000, 6_100_000, 60_000, 0],
];

test("FirstPOS 일자별 매출 표: 날짜 순으로 읽고 합계 줄·0원 줄은 버리며 합계를 다시 계산한다", () => {
  const p = parseFirstPosDaily(D_GRID, { baseYear: 2026 });
  assert.deepEqual(p.errors, []);
  assert.deepEqual(p.days.map((d) => d.date), ["2026-12-21", "2026-12-22", "2026-12-24"]);
  assert.equal(p.totals.days, 3);
  assert.equal(p.totals.from, "2026-12-21");
  assert.equal(p.totals.to, "2026-12-24");
  assert.equal(p.totals.net, 1_760_000 + 2_340_000 + 2_060_000);
  assert.equal(p.totals.gross, 1_760_000 + 2_380_000 + 2_090_000);
  assert.equal(p.totals.discount, 70_000);
  assert.equal(p.totals.count, 31);
  assert.ok(p.warnings.some((w) => w.includes("2026-12-23")));
  // 수단·채널도 읽는다 (12/22: 카드 210만 · 현금 20만 · 기타 4만)
  const d22 = p.days.find((d) => d.date === "2026-12-22")!;
  assert.equal(d22.payment.card, 2_100_000);
  assert.equal(d22.payment.cash, 200_000);
  assert.equal(d22.payment.other, 40_000);
  assert.equal(d22.channel.hall, 2_340_000);
  // 포장 6만원이 있는 12/24
  const d24 = p.days.find((d) => d.date === "2026-12-24")!;
  assert.equal(d24.channel.takeout, 60_000);
  assert.equal(d24.channel.hall, 2_000_000);
  // 일자별 표가 아니면 오류
  const bad = parseFirstPosDaily([["아무 표"], ["2026-12-01", 1000]]);
  assert.equal(bad.days.length, 0);
  assert.ok(bad.errors[0].includes("일자·실매출"));
});

test("일자별 기록: 날짜마다 고정 id·dedupKey 로 저장 — 다시 올려도 덮어쓰기(중복 없음)이고 tx 「매출」로 잡힌다", () => {
  const p = parseFirstPosDaily(D_GRID, { baseYear: 2026 });
  const a = buildPosDailyRecords("daewoon", p.days);
  const b = buildPosDailyRecords("daewoon", p.days);
  assert.equal(a.length, 3);
  assert.deepEqual(a.map((r) => r.id), ["posdaily-daewoon-2026-12-21", "posdaily-daewoon-2026-12-22", "posdaily-daewoon-2026-12-24"]);
  assert.deepEqual(a.map((r) => r.id), b.map((r) => r.id)); // 같은 엑셀 재업로드 = 같은 id = upsert
  assert.equal(posDailyId("daewoon", "2026-12-21"), "posdaily-daewoon-2026-12-21");
  assert.equal(posDailyDedupKey("daewoon", "2026-12-21"), "posdaily:daewoon:2026-12-21");
  const r = a[1];
  assert.equal(r.kind, "tx");
  assert.equal(r.storeId, "daewoon");
  assert.equal(r.date, "2026-12-22");
  assert.equal(r.type, "매출");
  assert.equal(r.category, "매장 매출");
  assert.equal(r.amount, 2_340_000);
  assert.equal(r.discount, 40_000);
  assert.equal(r.memo, "FirstPOS 일자별");
  assert.equal(r.channel, "홀"); // 일반이 가장 큼
  assert.equal(r.pay, "카드"); // 카드가 가장 큼
  assert.equal(a[2].channel, "홀");
  assert.ok(a.every(isPosDailyTx));
  assert.equal(isPosDailyTx({ id: "close-daewoon-2026-12-22-홀-카드" }), false);
  // 결제·채널 대표값
  assert.equal(dailyChannel({ hall: 0, takeout: 0, delivery: 100 }), "배민");
  assert.equal(dailyChannel({ hall: 10, takeout: 100, delivery: 50 }), "포장");
  assert.equal(dailyPay({ total: 0, cash: 100, cashReceipt: 50, card: 10, other: 0 }), "현금");
  assert.equal(dailyPay({ total: 0, cash: 0, cashReceipt: 0, card: 0, other: 0 }), undefined);
});

test("일자별 엑셀을 저장하면 요일별 평균·시간대별 매출이 바로 계산된다 (시각·시간대 열이 있으면 시간대까지)", () => {
  const p = parseFirstPosDaily(D_GRID, { baseYear: 2026 });
  const txs = buildPosDailyRecords("daewoon", p.days);
  // 2026-12-21(월) 1,760,000 · 12-22(화) 2,340,000 · 12-24(목) 2,060,000
  const dows = weekdaySales(txs, ["daewoon"], "2026-10-30", "2026-12-24");
  assert.deepEqual(dows.filter((d) => d.days > 0).map((d) => [d.dow, d.days, d.avg]), [["월", 1, 1_760_000], ["화", 1, 2_340_000], ["목", 1, 2_060_000]]);
  assert.equal(dows.find((d) => d.dow === "수")?.days, 0);
  assert.equal(hourlySales(txs, ["daewoon"], "2026-10-30", "2026-12-24").hours.length, 0); // 시각 없음 → 시간대는 비어 있음

  // 시간대(시각) 열이 있는 시간대별 엑셀: 날짜+시각마다 레코드, 시간대별 매출이 채워진다
  const T_GRID: Grid = [
    ["일자", "시간대", "실매출", "영수건수"],
    ["2026-12-21", "11시~12시", 500_000, 4],
    ["2026-12-21", "19:00~20:00", 700_000, 5],
    ["2026-12-22", "12:00", 400_000, 3],
    ["합계", "", 1_600_000, 12],
  ];
  const tp = parseFirstPosDaily(T_GRID, { baseYear: 2026 });
  assert.deepEqual(tp.errors, []);
  assert.deepEqual(tp.days.map((d) => [d.date, d.time]), [["2026-12-21", "11:00"], ["2026-12-21", "19:00"], ["2026-12-22", "12:00"]]);
  const recs = buildPosDailyRecords("daewoon", tp.days);
  assert.deepEqual(recs.map((r) => r.id), ["posdaily-daewoon-2026-12-21-1100", "posdaily-daewoon-2026-12-21-1900", "posdaily-daewoon-2026-12-22-1200"]);
  assert.deepEqual(recs.map((r) => r.time), ["11:00", "19:00", "12:00"]);
  const hs = hourlySales(recs, ["daewoon"], "2026-12-01", "2026-12-31");
  assert.deepEqual(hs.hours.filter((h) => h.total > 0).map((h) => [h.hour, h.total, h.count]), [[11, 500_000, 1], [12, 400_000, 1], [19, 700_000, 1]]);
  assert.equal(hs.hours[0].hour, 11);
  assert.equal(hs.hours[hs.hours.length - 1].hour, 19);
  assert.equal(hs.coverage, 100);
  // 같은 날짜 여러 시각 레코드여도 '기록 일수'는 날짜 하나로 센다
  assert.equal(dailySalesDayCount(recs, ["daewoon"], "2026-12-01", "2026-12-31"), 2);
});

test("parseHourLabel: 숫자·'11시'·'11:00~12:00'·'오후 1시'·엑셀 시간(0.5) → HH:mm", () => {
  assert.equal(parseHourLabel("11"), "11:00");
  assert.equal(parseHourLabel(11), "11:00");
  assert.equal(parseHourLabel("11시"), "11:00");
  assert.equal(parseHourLabel("11:00~12:00"), "11:00");
  assert.equal(parseHourLabel("11시~12시"), "11:00");
  assert.equal(parseHourLabel("오후 1시"), "13:00");
  assert.equal(parseHourLabel("오전 12시"), "00:00");
  assert.equal(parseHourLabel(0.5), "12:00");
  assert.equal(parseHourLabel("합계"), "");
  assert.equal(parseHourLabel(""), "");
});

test("같은 날짜의 옛 장부 매출(일 마감·영수증·이전 POS 일별)은 대체 대상 — 다른 날짜·다른 매장·매입·지출은 건드리지 않는다", () => {
  const p = parseFirstPosDaily(D_GRID, { baseYear: 2026 });
  const recs = buildPosDailyRecords("daewoon", p.days);
  const existing: Tx[] = [
    // 같은 날짜 · 옛 일 마감 입력 → 대체
    { id: "close-daewoon-2026-12-21-홀-카드", kind: "tx", storeId: "daewoon", date: "2026-12-21", type: "매출", channel: "홀", pay: "카드", category: "매장 매출", amount: 1_000_000 },
    // 같은 날짜 · 이전에 올린 시간대별 POS 기록(다른 id) → 대체
    { id: "posdaily-daewoon-2026-12-22-1100", kind: "tx", storeId: "daewoon", date: "2026-12-22", type: "매출", channel: "홀", category: "매장 매출", amount: 900_000 },
    // 날짜는 같지만 이번 엑셀에 있는 새 기록 그 자체 → 대체 아님
    { ...recs[2], kind: "tx" } as Tx,
    // 엑셀에 없는 날짜(사용자가 적은 수요일 157만원) → 그대로 둔다
    { id: "close-daewoon-2026-12-16-홀-카드", kind: "tx", storeId: "daewoon", date: "2026-12-16", type: "매출", channel: "홀", pay: "카드", category: "매장 매출", amount: 1_570_000 },
    // 같은 날짜의 매입·지출 → 그대로
    { id: "tx-daewoon-2026-12-21-food", kind: "tx", storeId: "daewoon", date: "2026-12-21", type: "매입", category: "식자재", amount: 600_000 },
    // 다른 매장 같은 날짜 → 그대로
    { id: "close-black-2026-12-21-홀-카드", kind: "tx", storeId: "black", date: "2026-12-21", type: "매출", channel: "홀", pay: "카드", category: "매장 매출", amount: 3_000_000 },
  ];
  const rep = replacedDailySales(existing, "daewoon", recs);
  assert.deepEqual(rep.ids.sort(), ["close-daewoon-2026-12-21-홀-카드", "posdaily-daewoon-2026-12-22-1100"]);
  assert.equal(rep.days, 2);
  assert.equal(rep.count, 2);
  assert.equal(rep.amount, 1_900_000);
  // 대체 후 장부: 12/21·12/22 는 POS 일별 값(POS + 옛 기록이 둘 다 더해지지 않음), 12/16 수동 기록은 유지
  const after = [...existing.filter((t) => !rep.ids.includes(t.id)), ...recs];
  const d21 = after.filter((t) => t.type === "매출" && t.storeId === "daewoon" && t.date === "2026-12-21").reduce((a, t) => a + t.amount, 0);
  const d22 = after.filter((t) => t.type === "매출" && t.storeId === "daewoon" && t.date === "2026-12-22").reduce((a, t) => a + t.amount, 0);
  assert.equal(d21, 1_760_000);
  assert.equal(d22, 2_340_000);
  const d16 = after.filter((t) => t.type === "매출" && t.storeId === "daewoon" && t.date === "2026-12-16").reduce((a, t) => a + t.amount, 0);
  assert.equal(d16, 1_570_000);
  // 다시 같은 엑셀을 올리면 대체 대상 없음(이미 같은 id)
  const rep2 = replacedDailySales(after, "daewoon", recs);
  assert.deepEqual(rep2.ids, []);
});

test("parsePosExcel: 엑셀 한 장을 머리글로 월별종합 / 일자별 매출 / 모름으로 구분한다", () => {
  const M_GRID: Grid = [
    ["월별종합", "", "", "", "", "", "", ""],
    ["년-월", "영업", "매출현황", "매출현황", "매출현황", "매출현황", "결제수단", "일반/포장/배달현황"],
    ["년-월", "일수", "총매출", "총할인", "실매출", "영수건수", "결제합계", "일반"],
    ["2026-01", 26, 38_583_500, 1_804_050, 36_779_450, 232, 36_779_450, 36_779_450],
    ["2026-02", 26, 64_490_900, 3_280_640, 61_210_260, 437, 61_210_260, 61_210_260],
  ];
  const m = parsePosExcel(M_GRID);
  assert.equal(m.kind, "monthly");
  if (m.kind === "monthly") {
    assert.equal(m.parsed.months.length, 2);
    assert.equal(m.parsed.totals.net, 36_779_450 + 61_210_260);
  }
  const d = parsePosExcel(D_GRID, { baseYear: 2026 });
  assert.equal(d.kind, "daily");
  if (d.kind === "daily") assert.equal(d.parsed.days.length, 3);
  const u = parsePosExcel([["아무 표"], ["이름", "수량"]], { baseYear: 2026 });
  assert.equal(u.kind, "unknown");
  assert.deepEqual(u.kind === "unknown" ? u.errors : [], [POS_EXCEL_UNKNOWN_ERROR]);
});

// ── 스마트 기본 탭 · 빈 상태 배너 판단 ──────────────────────────────────
const mkPos = (month: string, net: number): PosMonth => ({
  id: `posmonth-daewoon-${month}`, kind: "posmonth", storeId: "daewoon", dedupKey: `posmonth:daewoon:${month}`, source: "firstpos",
  month, businessDays: 22, gross: net, discount: 0, net, count: 100, avgTicket: Math.round(net / 100), supply: net, vat: 0,
  payment: { total: net, cash: 0, cashReceipt: 0, card: net, other: 0 }, channel: { hall: net, takeout: 0, delivery: 0 },
});
const POS12 = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"].map((mm) => mkPos(`2026-${mm}`, 48_000_000));
const txSale = (id: string, date: string, amount: number, storeId: "" | "daewoon" | "black" = "daewoon"): Tx => ({
  id, kind: "tx", storeId: storeId || "daewoon", date, type: "매출", channel: "홀", pay: "카드", category: "매장 매출", amount,
});

test("스마트 기본 탭: posmonth 가 있고 최근 8주 일별 tx 가 5일 미만이면 ?tab= 없이 진입할 때 「월별 종합(POS)」", () => {
  // 대표님 화면과 같은 상태: posmonth 12개월 + 최근 8주(2026-10-30~12-24) 안 매출은 수요일 157만원 하루뿐
  const txs = [txSale("close-daewoon-2026-12-16-홀-카드", "2026-12-16", 1_570_000)];
  const ids: StoreId[] = ["daewoon"];
  const p = { posMonths: POS12, txs, storeIds: ids, from: "2026-10-30", to: "2026-12-24" };
  const st = analysisPosState(p);
  assert.equal(st.hasPosMonth, true);
  assert.equal(st.dailyDays, 1);
  assert.equal(st.sparseDaily, true); // → 요일·시간대 탭 상단 안내 배너
  assert.equal(ANALYSIS_POS_MIN_DAILY_DAYS, 5);
  assert.equal(initialAnalysisTab(null, p), "월별 종합(POS)"); // 기본 진입
  assert.equal(initialAnalysisTab("", p), "월별 종합(POS)");
  // 명시적으로 탭을 고르면 그대로 간다
  assert.equal(initialAnalysisTab("dow", p), "요일·시간대");
  assert.equal(initialAnalysisTab("posmonth", p), "월별 종합(POS)");
  assert.equal(initialAnalysisTab("cash", p), "현금 시재");
  // 모르는 값은 쿼리 없는 것과 같게 본다
  assert.equal(initialAnalysisTab("nope", p), "월별 종합(POS)");
});

test("스마트 기본 탭 규칙: 일별 tx 5일 이상·posmonth 없음·다른 매장 기록만 있음 → 기본은 「요일·시간대」 (배너 없음)", () => {
  const one = [txSale("t1", "2026-12-16", 1_570_000)];
  // 5일 이상이면 충분하다
  const five = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"].map((d, i) => txSale(`t${i}`, d, 1_000_000));
  const ids: StoreId[] = ["daewoon"];
  const base = { posMonths: POS12, storeIds: ids, from: "2026-10-30", to: "2026-12-24" };
  assert.equal(analysisPosState({ ...base, txs: five }).sparseDaily, false);
  assert.equal(initialAnalysisTab(null, { ...base, txs: five }), "요일·시간대");
  // 하루에 기록이 여러 건이어도 날짜 하나로 센다
  const many = [...one, txSale("t2", "2026-12-16", 500_000)];
  assert.equal(dailySalesDayCount(many, ["daewoon"], "2026-10-30", "2026-12-24"), 1);
  assert.equal(analysisPosState({ ...base, txs: many }).sparseDaily, true);
  // posmonth 가 없으면 스마트 전환도 배너도 없다
  assert.equal(analysisPosState({ ...base, posMonths: [], txs: one }).sparseDaily, false);
  assert.equal(initialAnalysisTab(null, { ...base, posMonths: [], txs: one }), "요일·시간대");
  // posmonth 가 다른 매장 것뿐이면 이 매장 범위에서는 없는 것
  assert.equal(hasPosMonthRecord(POS12, ["black"]), false);
  assert.equal(analysisPosState({ posMonths: POS12, txs: one, storeIds: ["black"] as StoreId[], from: "2026-10-30", to: "2026-12-24" }).sparseDaily, false);
  // 기간 밖 매출은 세지 않는다
  const old = [txSale("t-old", "2026-09-01", 2_000_000)];
  assert.equal(dailySalesDayCount(old, ["daewoon"], "2026-10-30", "2026-12-24"), 0);
  assert.equal(analysisPosState({ ...base, txs: old }).sparseDaily, true);
  // 쿼리 문자열 매핑
  assert.equal(analysisTabFromQuery("posmonth"), "월별 종합(POS)");
  assert.equal(analysisTabFromQuery("dow"), "요일·시간대");
  assert.equal(analysisTabFromQuery("cash"), "현금 시재");
  assert.equal(analysisTabFromQuery(null), null);
  assert.equal(analysisTabFromQuery(""), null);
});

test("소스: 매출 분석 자동 기본 탭·안내 배너·POS 엑셀 자동 인식 버튼이 붙어 있다", () => {
  const analysis = readFileSync(new URL("../src/app/tablehub/analysis/page.tsx", import.meta.url), "utf8");
  for (const key of [
    "analysisPosState", "initialAnalysisTab", "posState.sparseDaily", "th-poshint",
    "월별 종합(POS) 엑셀만 등록되어 있어 요일·시간대 평균이 비어 있습니다. FirstPOS 일자별·시간대별 엑셀을 올리면 자동으로 채워집니다.",
    "월별 종합(POS) 보기 →", "엑셀 올리기", "<PosExcelImport ref={excelRef} onDone={handleImported} />", "th-analbar",
    "if (r.kind === \"monthly\") setTab(\"월별 종합(POS)\")", "else setTab(\"요일·시간대\")",
  ]) assert.ok(analysis.includes(key), key);
  // 탭(요일·시간대 / 월별 종합(POS) / 현금 시재) 다음, PageHead 아래에 POS 엑셀 올리기 버튼 하나
  assert.ok(analysis.indexOf("<PageHead") < analysis.indexOf("th-analbar"));
  assert.ok(analysis.indexOf("th-analbar") < analysis.indexOf("<PosMonthPanel"));
  const uploader = readFileSync(new URL("../src/tablehub/components/PosExcelImport.tsx", import.meta.url), "utf8");
  assert.ok(uploader.includes('label = "POS 엑셀 올리기"')); // 버튼 기본 이름
  for (const key of [
    "parsePosExcel", "buildPosMonthRecords", "buildPosDailyRecords", "replacedDailySales", "일자별 매출 미리보기", "월별종합 미리보기",
    "일자별 매출 자동 인식", "월별종합 자동 인식", "useImperativeHandle", "요일·시간대",
  ]) assert.ok(uploader.includes(key), key);
  const panel = readFileSync(new URL("../src/tablehub/components/PosMonthPanel.tsx", import.meta.url), "utf8");
  // 업로드 버튼은 매출 분석 상단 「POS 엑셀 올리기」 하나뿐 — 월별 종합(POS) 탭 안에 또 두지 않는다
  assert.ok(!panel.includes("PosExcelImport,") && !panel.includes("<PosExcelImport"));
  assert.ok(analysis.includes("<PosMonthPanel />"));
  // 월별 종합(POS) 탭 첫 화면에 결제수단·채널 비중이 상세 접기 밖에 있다
  assert.ok(panel.indexOf("<h2>결제수단</h2>") > 0 && panel.indexOf("<h2>채널</h2>") > 0);
  assert.ok(panel.indexOf("<h2>결제수단</h2>") < panel.indexOf("<details>"));
  assert.ok(panel.includes('className="th-analbars"')); // 좁은 화면에서 막대 위 금액 라벨을 숨기는 래퍼
  assert.ok(cssHas(".th-analbars .th-mbars .v"));
  const css = readFileSync(new URL("../src/app/tablehub/tablehub.css", import.meta.url), "utf8");
  for (const key of [".th-analbar", ".th-poshint", ".th-poshint-t"]) assert.ok(css.includes(key), key);
});

test("기본 매장(defaultPosStore): 특정 매장을 보고 있으면 그 매장, 「전체 매장」이면 posmonth 가 있는 매장부터", () => {
  const all: StoreId[] = ["black", "daewoon", "saebyeok", "matignon"];
  assert.equal(defaultPosStore("daewoon", all, ["daewoon"], POS12), "daewoon");
  assert.equal(defaultPosStore("all", all, all, POS12), "daewoon"); // black 은 posmonth 없음 → posmonth 가 있는 대운목장
  assert.equal(defaultPosStore("all", all, all, []), "black"); // 없으면 첫 매장
  assert.equal(defaultPosStore("all", all, ["matignon"], POS12), "matignon"); // 범위 밖 매장 기록은 무시
});
