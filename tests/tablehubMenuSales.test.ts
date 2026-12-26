// 테이블허브 매출 분석 「메뉴별 판매량」 탭 + 대시보드 확인 항목 정리 (2026-12-25):
//  · menusale 집계·정렬(매출순·수량순)·매출 비중·기간(전체/최근 7일/30일)·매장 필터
//  · ?tab=menu 딥링크
//  · POS 월별 종합(posmonth)이 있는 달의 일별 매출 미입력 경고 제외 · 같은 날짜 미입력 중복 제거
//  · 대운목장 월 목표 1억 원(100,000,000원)
//  · FirstPOS 완성판 sync_firstpos.py · 순수 ASCII/CRLF .bat
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  MENU_SALES_RANGES, MENU_SALES_SORTS, filterMenuSales, menuSalesDateBounds, menuSalesEffectiveRange, menuSalesPresetRange,
  menuSalesRangeFrom, menuSalesRangeTo, normalizeMenuSalesRange, summarizeMenuSales,
} from "../src/tablehub/lib/menuSales";
import { ANALYSIS_MENU_TAB, ANALYSIS_TABS, analysisTabFromQuery, initialAnalysisTab } from "../src/tablehub/lib/analysis";
import {
  dayTargetOf, detectAlerts, monthTargetOf, posMonthCovers, targetStatus,
} from "../src/tablehub/lib/finance";
import { targetPace } from "../src/tablehub/lib/insight";
import { missingCloses } from "../src/tablehub/lib/close";
import { defaultSettings, mergeSettings } from "../src/tablehub/lib/stores";
import type { MenuSale, PosMonth, StoreId, StoreSettings, Tx } from "../src/tablehub/lib/types";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const read = (p: string) => readFileSync(new URL(p, import.meta.url));

const ms = (date: string, menu: string, qty: number, amount: number, storeId: StoreId = "daewoon", id = `${storeId}-${date}-${menu}`): MenuSale =>
  ({ id: `ms-${id}`, kind: "menusale", storeId, date, menu, qty, amount });

const SALES: MenuSale[] = [
  ms("2026-12-20", "한우 등심", 10, 520_000),
  ms("2026-12-21", "한우 등심", 5, 260_000),
  ms("2026-12-22", "구도로 통닭", 30, 690_000),
  ms("2026-12-23", "생맥주", 80, 400_000),
  ms("2026-12-24", "된장술밥", 20, 260_000),
  // 다른 매장
  ms("2026-12-24", "한우 등심", 99, 9_900_000, "black"),
];

test("메뉴별 집계: 메뉴 이름으로 묶어 수량·매출을 합치고 매출 비중(소수 1자리)과 순위를 매긴다", () => {
  const s = summarizeMenuSales(SALES, { storeIds: ["daewoon"] });
  assert.equal(s.menuCount, 4);
  assert.equal(s.totalQty, 10 + 5 + 30 + 80 + 20);
  assert.equal(s.totalAmount, 520_000 + 260_000 + 690_000 + 400_000 + 260_000);
  assert.equal(s.totalAmount, 2_130_000);
  // 매출순: 한우 등심 780,000(합산) → 구도로 통닭 690,000 → 생맥주 400,000 → 된장술밥 260,000
  assert.deepEqual(s.items.map((x) => x.menu), ["한우 등심", "구도로 통닭", "생맥주", "된장술밥"]);
  assert.equal(s.items[0].qty, 15);
  assert.equal(s.items[0].amount, 780_000);
  assert.equal(s.items[0].rank, 1);
  assert.equal(s.items[0].share, 36.6); // 780000 / 2130000 = 36.62%
  assert.equal(s.items[0].bar, s.items[0].share); // 막대 길이 = 매출 비중
  assert.equal(s.items.reduce((a, x) => a + x.share, 0).toFixed(0), "100"); // 비중 합 ≈ 100
  assert.equal(s.top?.menu, "한우 등심");
  assert.equal(s.from, "2026-12-20");
  assert.equal(s.to, "2026-12-24");
  // 다른 매장 기록은 섞이지 않는다(black 한우 등심 990만원 제외)
  assert.ok(s.items.every((x) => x.amount < 1_000_000));
});

test("수량순 정렬: 판매 수량 많은 메뉴가 1위 — Top 1 도 정렬을 따른다", () => {
  const s = summarizeMenuSales(SALES, { storeIds: ["daewoon"], sort: "수량순" });
  assert.deepEqual(s.items.map((x) => x.menu), ["생맥주", "구도로 통닭", "된장술밥", "한우 등심"]);
  assert.equal(s.items[0].qty, 80);
  assert.equal(s.top?.menu, "생맥주");
  assert.equal(s.top?.rank, 1);
  // 값이 같으면 다른 지표 → 메뉴 이름 순으로 고정
  const tie = summarizeMenuSales([ms("2026-12-24", "가", 5, 10_000), ms("2026-12-24", "나", 5, 10_000)], { sort: "수량순" });
  assert.deepEqual(tie.items.map((x) => x.menu), ["가", "나"]);
  // 매출 합계가 0이어도 0으로 나누지 않는다
  const zero = summarizeMenuSales([ms("2026-12-24", "서비스", 3, 0)]);
  assert.equal(zero.totalAmount, 0);
  assert.equal(zero.items[0].share, 0);
  assert.equal(zero.items[0].bar, 0);
  // 잘못된 줄(수량 0 이하·음수 매출)은 빼고, 앞뒤 공백 메뉴명은 같은 메뉴로 묶는다
  const dirty = summarizeMenuSales([ms("2026-12-24", " 소주 ", 2, 8_000), ms("2026-12-24", "소주", 1, 4_000), ms("2026-12-24", "환불", -1, 100), ms("2026-12-24", "오류", 1, -5)]);
  assert.equal(dirty.menuCount, 1);
  assert.equal(dirty.items[0].qty, 3);
  assert.equal(dirty.items[0].amount, 12_000);
});

test("기간 필터: 전체 / 최근 7일(오늘 포함 7일) / 최근 30일 — 기간 밖 데이터는 빠진다", () => {
  assert.deepEqual([...MENU_SALES_RANGES], ["전체", "오늘", "최근 7일", "최근 30일", "이번 달", "지난달", "기간 선택"]);
  assert.deepEqual(MENU_SALES_SORTS, ["매출순", "수량순"]);
  assert.equal(menuSalesRangeFrom("전체", "2026-12-25"), null);
  assert.equal(menuSalesRangeFrom("최근 7일", "2026-12-25"), "2026-12-19");
  assert.equal(menuSalesRangeFrom("최근 30일", "2026-12-25"), "2026-11-26");
  const s7 = summarizeMenuSales(SALES, { storeIds: ["daewoon"], from: menuSalesRangeFrom("최근 7일", "2026-12-25"), to: "2026-12-25" });
  assert.equal(s7.menuCount, 4); // 12/20~12/24 모두 최근 7일 안
  const s3 = summarizeMenuSales(SALES, { storeIds: ["daewoon"], from: "2026-12-23", to: "2026-12-24" });
  assert.deepEqual(s3.items.map((x) => x.menu).sort(), ["된장술밥", "생맥주"].sort());
  // 7일 밖(12/18)·오늘 이후(12/26)는 빠진다
  const boundary: MenuSale[] = [ms("2026-12-18", "옛날메뉴", 1, 1_000), ms("2026-12-19", "첫날", 1, 1_000), ms("2026-12-25", "오늘", 1, 1_000), ms("2026-12-26", "내일", 1, 1_000)];
  const f = filterMenuSales(boundary, { from: "2026-12-19", to: "2026-12-25" });
  assert.deepEqual(f.map((x) => x.menu), ["첫날", "오늘"]);
  // 기록 날짜 범위
  assert.deepEqual(menuSalesDateBounds(SALES, ["daewoon"]), { first: "2026-12-20", last: "2026-12-24" });
  assert.deepEqual(menuSalesDateBounds(SALES, ["saebyeok"]), null);
  assert.equal(summarizeMenuSales([], {}).menuCount, 0);
  assert.equal(summarizeMenuSales([], {}).top, null);
});

test("매출 분석 탭: 「메뉴별 판매량」이 추가되고 ?tab=menu 딥링크로 바로 열린다", () => {
  assert.deepEqual([...ANALYSIS_TABS], ["요일·시간대", "시간대별", "월별 종합(POS)", "메뉴별 판매량", "현금 시재"]);
  assert.equal(ANALYSIS_MENU_TAB, "메뉴별 판매량");
  assert.equal(analysisTabFromQuery("menu"), "메뉴별 판매량");
  assert.equal(analysisTabFromQuery("menusale"), "메뉴별 판매량");
  assert.equal(analysisTabFromQuery("MENU"), "메뉴별 판매량");
  assert.equal(analysisTabFromQuery("메뉴별 판매량"), "메뉴별 판매량");
  assert.equal(initialAnalysisTab("menu", { posMonths: [], txs: [], storeIds: ["daewoon"], from: "2026-10-30", to: "2026-12-24" }), "메뉴별 판매량");
  // 기존 딥링크는 그대로
  assert.equal(analysisTabFromQuery("posmonth"), "월별 종합(POS)");
  assert.equal(analysisTabFromQuery("dow"), "요일·시간대");
  assert.equal(analysisTabFromQuery("cash"), "현금 시재");
});

test("화면: 메뉴별 판매량 탭 — KPI 4개·정렬 토글·기간 필터·순위 막대·빈 상태 안내가 들어 있다", () => {
  const page = src("../src/app/tablehub/analysis/page.tsx");
  const panel = src("../src/tablehub/components/MenuSalesPanel.tsx");
  const css = src("../src/app/tablehub/tablehub.css");
  assert.ok(page.includes('import { MenuSalesPanel } from "@th/components/MenuSalesPanel"'));
  assert.ok(page.includes('tab === "메뉴별 판매량" && ('));
  assert.ok(page.includes("<MenuSalesPanel />"));
  assert.ok(page.includes("TABS = ANALYSIS_TABS"));
  for (const k of ["총 판매 수량", "메뉴별 매출 합계", "판매 메뉴 종류", "Top 1 메뉴"]) assert.ok(panel.includes(k), k);
  assert.ok(panel.includes("MENU_SALES_RANGES") && panel.includes("MENU_SALES_SORTS"));
  assert.ok(panel.includes('aria-label="기간"') && panel.includes('aria-label="정렬"'));
  assert.ok(panel.includes("th.all<MenuSale>(\"menusale\")") && panel.includes("th.storeIds.includes(r.storeId)"));
  assert.ok(panel.includes("th-menurank") && panel.includes("it.share") && panel.includes("it.bar"));
  assert.ok(panel.includes("메뉴별 판매 기록이 아직 없습니다"));
  assert.ok(panel.includes("scripts/firstpos-sync") && panel.includes("/tablehub/ledger?import=1"));
  assert.ok(panel.includes('href="/tablehub/settings?tab=pos"'));
  for (const key of [".th-menufilter", ".th-menulist", ".th-menurank", ".th-menu-top", ".th-menusales-empty"]) assert.ok(css.includes(key), key);
});

test("기간 프리셋 확대: 전체·오늘·최근 7일·최근 30일·이번 달·지난달·기간 선택", () => {
  assert.equal(menuSalesRangeFrom("전체", "2026-12-25"), null);
  assert.equal(menuSalesRangeTo("전체", "2026-12-25"), null);
  assert.equal(menuSalesRangeFrom("오늘", "2026-12-25"), "2026-12-25");
  assert.equal(menuSalesRangeTo("오늘", "2026-12-25"), "2026-12-25");
  assert.deepEqual(menuSalesPresetRange("오늘", "2026-12-25"), { from: "2026-12-25", to: "2026-12-25" });
  assert.deepEqual(menuSalesPresetRange("최근 7일", "2026-12-25"), { from: "2026-12-19", to: "2026-12-25" });
  assert.deepEqual(menuSalesPresetRange("최근 30일", "2026-12-25"), { from: "2026-11-26", to: "2026-12-25" });
  // 이번 달: 1일 ~ 오늘. 지난달: 그 달 1일 ~ 말일
  assert.deepEqual(menuSalesPresetRange("이번 달", "2026-12-25"), { from: "2026-12-01", to: "2026-12-25" });
  assert.deepEqual(menuSalesPresetRange("지난달", "2026-12-25"), { from: "2026-11-01", to: "2026-11-30" });
  // 1월이면 지난달은 전년 12월, 윤년 2월은 29일까지
  assert.deepEqual(menuSalesPresetRange("지난달", "2027-01-15"), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(menuSalesPresetRange("지난달", "2028-03-10"), { from: "2028-02-01", to: "2028-02-29" });
  assert.deepEqual(menuSalesPresetRange("이번 달", "2028-02-10"), { from: "2028-02-01", to: "2028-02-10" });
  // 전체·기간 선택은 프리셋 범위가 없다
  assert.equal(menuSalesPresetRange("전체", "2026-12-25"), null);
  assert.equal(menuSalesPresetRange("기간 선택", "2026-12-25"), null);
  assert.equal(menuSalesRangeFrom("기간 선택", "2026-12-25"), null);
  assert.equal(menuSalesRangeTo("기간 선택", "2026-12-25"), null);
});

test("이번 달·지난달 프리셋 집계: 그 달 안의 기록만 합산하고 오늘 이후·지난달 기록은 뺀다", () => {
  const NOVDEC: MenuSale[] = [
    ms("2026-11-30", "지난달 메뉴", 2, 20_000),
    ms("2026-12-01", "이번달 메뉴", 3, 30_000),
    ms("2026-12-10", "이번달 메뉴", 1, 10_000),
    ms("2026-12-20", "이번달 메뉴", 4, 40_000),
  ];
  const b = menuSalesDateBounds(NOVDEC)!;
  assert.deepEqual(b, { first: "2026-11-30", last: "2026-12-20" });
  // 12/15 기준 이번 달 = 12/01 ~ 12/15 → 12/20 기록은 빠진다
  const thisMonth = menuSalesEffectiveRange("이번 달", "2026-12-15", {}, b);
  assert.deepEqual(thisMonth, { from: "2026-12-01", to: "2026-12-15", swapped: false });
  const tm = summarizeMenuSales(NOVDEC, { from: thisMonth.from, to: thisMonth.to });
  assert.equal(tm.menuCount, 1);
  assert.equal(tm.totalQty, 4);
  assert.equal(tm.totalAmount, 40_000);
  assert.equal(tm.from, "2026-12-01");
  assert.equal(tm.to, "2026-12-10");
  // 지난달 = 11/01 ~ 11/30 → 11/30 기록만
  const lastMonth = menuSalesEffectiveRange("지난달", "2026-12-15", {}, b);
  assert.deepEqual(lastMonth, { from: "2026-11-01", to: "2026-11-30", swapped: false });
  const lm = summarizeMenuSales(NOVDEC, { from: lastMonth.from, to: lastMonth.to });
  assert.equal(lm.menuCount, 1);
  assert.equal(lm.items[0].menu, "지난달 메뉴");
  assert.equal(lm.totalAmount, 20_000);
  // 전체는 기록 범위 전체
  const all = menuSalesEffectiveRange("전체", "2026-12-15", {}, b);
  assert.deepEqual(all, { from: "2026-11-30", to: "2026-12-20", swapped: false });
  assert.equal(summarizeMenuSales(NOVDEC, { from: all.from, to: all.to }).totalAmount, 100_000);
});

test("직접 기간 선택: 시작일~종료일 집계 · 시작일>종료일이면 자동 보정 · 기간 밖(기록 없음) 안내", () => {
  const b = menuSalesDateBounds(SALES, ["daewoon"])!;
  // 12/22 ~ 12/23: 구도로 통닭(30개·690,000) + 생맥주(80개·400,000)
  const sel = menuSalesEffectiveRange("기간 선택", "2026-12-25", { from: "2026-12-22", to: "2026-12-23" }, b);
  assert.deepEqual(sel, { from: "2026-12-22", to: "2026-12-23", swapped: false });
  const s = summarizeMenuSales(SALES, { storeIds: ["daewoon"], from: sel.from, to: sel.to });
  assert.deepEqual(s.items.map((x) => x.menu), ["구도로 통닭", "생맥주"]);
  assert.equal(s.totalQty, 110);
  assert.equal(s.totalAmount, 1_090_000);
  assert.equal(s.menuCount, 2);
  assert.equal(s.top?.menu, "구도로 통닭");
  assert.equal(s.items[0].share, 63.3); // 690000 / 1090000 = 63.30%
  assert.equal(s.from, "2026-12-22");
  assert.equal(s.to, "2026-12-23");
  // 시작일 > 종료일: 서로 바꿔 보정하고 swapped 로 알린다
  assert.deepEqual(normalizeMenuSalesRange("2026-12-24", "2026-12-20", "2026-12-25"), { from: "2026-12-20", to: "2026-12-24", swapped: true });
  assert.deepEqual(menuSalesEffectiveRange("기간 선택", "2026-12-25", { from: "2026-12-24", to: "2026-12-20" }, b), { from: "2026-12-20", to: "2026-12-24", swapped: true });
  const fixed = summarizeMenuSales(SALES, { storeIds: ["daewoon"], from: "2026-12-20", to: "2026-12-24" });
  assert.equal(fixed.menuCount, 4); // 보정된 기간은 전체와 같은 5일
  // 하루만 고른 경우
  assert.deepEqual(normalizeMenuSalesRange("2026-12-24", "2026-12-24", "2026-12-25"), { from: "2026-12-24", to: "2026-12-24", swapped: false });
  assert.equal(summarizeMenuSales(SALES, { storeIds: ["daewoon"], from: "2026-12-24", to: "2026-12-24" }).items[0].menu, "된장술밥");
  // 한쪽이 비면 다른 쪽으로 채우고, 둘 다 비면 오늘 하루
  assert.deepEqual(normalizeMenuSalesRange("", "2026-12-22", "2026-12-25"), { from: "2026-12-22", to: "2026-12-22", swapped: false });
  assert.deepEqual(normalizeMenuSalesRange("2026-12-22", "", "2026-12-25"), { from: "2026-12-22", to: "2026-12-22", swapped: false });
  assert.deepEqual(normalizeMenuSalesRange("", "", "2026-12-25"), { from: "2026-12-25", to: "2026-12-25", swapped: false });
  assert.deepEqual(menuSalesEffectiveRange("기간 선택", "2026-12-25", {}, b), { from: "2026-12-25", to: "2026-12-25", swapped: false });
  // 전체: 기록 범위. 기록이 하나도 없으면 오늘 하루
  assert.deepEqual(menuSalesEffectiveRange("전체", "2026-12-25", {}, b), { from: "2026-12-20", to: "2026-12-24", swapped: false });
  assert.deepEqual(menuSalesEffectiveRange("전체", "2026-12-25", {}, null), { from: "2026-12-25", to: "2026-12-25", swapped: false });
  // 기록 범위 밖을 고르면 빈 결과(화면은 안내 + 「기록 있는 기간 보기」 버튼을 보여 준다)
  const out = summarizeMenuSales(SALES, { storeIds: ["daewoon"], from: "2026-11-01", to: "2026-11-30" });
  assert.equal(out.menuCount, 0);
  assert.equal(out.top, null);
  assert.equal(out.totalQty, 0);
  assert.equal(out.totalAmount, 0);
  assert.equal(out.from, null);
  assert.equal(out.to, null);
  // 범위 끝 날을 포함한다(경계값)
  assert.equal(summarizeMenuSales(SALES, { storeIds: ["daewoon"], from: "2026-12-20", to: "2026-12-20" }).totalAmount, 520_000);
  assert.equal(summarizeMenuSales(SALES, { storeIds: ["daewoon"], from: "2026-12-24", to: "2026-12-24" }).totalAmount, 260_000);
  assert.equal(summarizeMenuSales(SALES, { storeIds: ["daewoon"], from: "2026-12-25", to: "2026-12-30" }).menuCount, 0);
});

test("화면: 기간 프리셋 7종·직접 기간 선택(시작일~종료일)·역순 안내·빈 기간 안내와 원탭 버튼", () => {
  const panel = src("../src/tablehub/components/MenuSalesPanel.tsx");
  const css = src("../src/app/tablehub/tablehub.css");
  // 프리셋 7종이 세그먼트에 그대로 나온다
  assert.ok(panel.includes("MENU_SALES_RANGES.map("));
  // 직접 기간 선택 입력: type=date 두 개(시작일·종료일)
  assert.equal((panel.match(/type="date"/g) ?? []).length, 2);
  assert.ok(panel.includes('aria-label="시작일"') && panel.includes('aria-label="종료일"'));
  assert.ok(panel.includes("MENU_SALES_CUSTOM_RANGE"));
  assert.ok(panel.includes("<span>시작일</span>") && panel.includes("<span>종료일</span>"));
  // 역순 보정 안내
  assert.ok(panel.includes("sel.swapped") && panel.includes("자동 보정했습니다"));
  // 기간 요약 문구: 매장 · from — to · 전체 기록 min — max
  assert.ok(panel.includes("{storeLabel} · {from} — {to} · 전체 기록 {bounds.first} — {bounds.last}"));
  // 빈 기간 안내 문구 + 기록 있는 기간 보기 원탭 버튼
  assert.ok(panel.includes("선택한 기간에 메뉴별 판매 기록이 없습니다. (현재 기록: {bounds.first} ~ {bounds.last})"));
  assert.ok(panel.includes("기록 있는 기간 보기"));
  assert.ok(panel.includes('onClick={() => setRange("전체")}'));
  // 기존 KPI·순위·정렬은 그대로
  for (const k of ["총 판매 수량", "메뉴별 매출 합계", "판매 메뉴 종류", "Top 1 메뉴", "th-menurank"]) assert.ok(panel.includes(k), k);
  // 스타일: 기간 세그먼트·날짜 입력·역순 안내
  for (const key of [".th-menurange", ".th-menudates", ".th-menudate", ".th-menudate-sep", ".th-menuhint"]) assert.ok(css.includes(key), key);
  // 모바일(390px)에서 기간 세그먼트가 줄바꿈되고 왼쪽 정렬된다(좌측 빈 공백 제거)
  assert.ok(/\.th-menufilter-g \.th-menurange \{[^}]*flex-wrap:wrap/.test(css));
  assert.ok(/\.th-menufilter-g \.th-menurange \{[^}]*overflow-x:visible/.test(css));
});

// ── 대시보드 「확인이 필요한 항목」: POS 월별 반영 달의 미입력 오탐 · 중복 경고 제거 ──
const pos12: PosMonth = {
  id: "posmonth-daewoon-2026-12", kind: "posmonth", storeId: "daewoon", month: "2026-12", businessDays: 22,
  gross: 50_000_000, discount: 1_248_120, net: 48_751_880, count: 300, avgTicket: 162_506, supply: 44_319_891, vat: 4_431_989,
  payment: { total: 48_751_880, cash: 0, cashReceipt: 0, card: 48_751_880, other: 0 }, channel: { hall: 48_751_880, takeout: 0, delivery: 0 },
} as PosMonth;
const txSale = (date: string, amount: number): Tx => ({ id: `t-${date}`, kind: "tx", storeId: "daewoon", date, type: "매출", channel: "홀", pay: "카드", category: "매장 매출", amount });

test("POS 월별 종합이 있는 달은 매출 미입력 경고를 띄우지 않는다(12/24 오탐 제거)", () => {
  // 12월 일별 장부(tx)는 12/22 까지만 있고 12/24 는 없다 — 2026-12 POS 월별 종합(48,751,880)이 있음
  const txs = [txSale("2026-12-20", 2_000_000), txSale("2026-12-21", 2_100_000), txSale("2026-12-22", 2_200_000)];
  const st: StoreSettings = defaultSettings("daewoon");
  assert.equal(posMonthCovers([pos12], "daewoon", "2026-12-24"), true);
  assert.equal(posMonthCovers([pos12], "daewoon", "2026-12"), true);
  assert.equal(posMonthCovers([pos12], "daewoon", "2026-11-30"), false);
  assert.equal(posMonthCovers([pos12], "black", "2026-12-24"), false);
  assert.equal(posMonthCovers([], "daewoon", "2026-12-24"), false);
  // detectAlerts: POS 월별 반영된 달이면 미입력 경고 없음
  assert.ok(detectAlerts(txs, [st], "2026-12-24", { daewoon: "대운목장&구도로통닭" }).some((a) => a.text.includes("입력되지 않았습니다")));
  assert.equal(detectAlerts(txs, [st], "2026-12-24", { daewoon: "대운목장&구도로통닭" }, [pos12]).some((a) => a.text.includes("입력되지 않았습니다")), false);
  // missingCloses(최근 7일): POS 월별 반영된 달의 날짜는 빠진다
  assert.deepEqual(missingCloses(txs, ["daewoon"], "2026-12-25", 7).flatMap((m) => m.dates).includes("2026-12-24"), true);
  assert.deepEqual(missingCloses(txs, ["daewoon"], "2026-12-25", 7, [pos12]), []);
  // POS 월별이 없는 달(11월)은 그대로 미입력으로 잡는다
  const txs2 = [txSale("2026-11-20", 1_000_000), txSale("2026-11-21", 1_000_000), txSale("2026-11-22", 1_000_000)];
  assert.deepEqual(missingCloses(txs2, ["daewoon"], "2026-11-25", 7, [pos12])[0]?.dates, ["2026-11-23", "2026-11-24"]);
});

test("대시보드 소스: 같은 날짜 미입력 알림은 missingCloses 한 줄로만 — detectAlerts 의 미입력 문구는 빼고 posRecords 를 넘긴다", () => {
  const dash = src("../src/app/tablehub/page.tsx");
  assert.ok(dash.includes("detectAlerts(txs, th.storeIds.map(th.settings), yesterday, names, posRecords).filter((a) => !a.text.includes(\"입력되지 않았습니다\"))"));
  assert.ok(dash.includes("missingCloses(txs, th.storeIds, th.today, 7, posRecords)"));
  // 두 줄 중복이 사라지는지: 같은 상황에서 items 에 미입력 문구는 한 종류(날짜 목록)만 남는다
  const txs = [txSale("2026-12-20", 2_000_000), txSale("2026-12-21", 2_100_000), txSale("2026-12-22", 2_200_000)];
  const st = defaultSettings("daewoon");
  const names: Record<string, string> = { daewoon: "대운목장&구도로통닭" };
  const alerts = detectAlerts(txs, [st], "2026-12-24", names, []).filter((a) => !a.text.includes("입력되지 않았습니다"));
  const miss = missingCloses(txs, ["daewoon"], "2026-12-25", 7, []);
  const lines = [...alerts.map((a) => a.text), ...miss.map((m) => `${names[m.storeId]} 매출 미입력 ${m.dates.length}일: ${m.dates.join(",")}`)];
  assert.equal(lines.filter((l) => l.includes("입력되지 않았습니다")).length, 0);
  assert.equal(lines.filter((l) => l.includes("매출 미입력")).length, 1);
  assert.ok(lines[0].includes("2026-12-24"));
  // POS 월별이 있으면 그 줄도 사라진다
  const missPos = missingCloses(txs, ["daewoon"], "2026-12-25", 7, [pos12]);
  assert.equal(missPos.length, 0);
});

test("대운목장 월 목표 1억 원: 기본 설정·월 목표 계산·일 목표 환산(그 달 일수)이 맞다", () => {
  assert.equal(defaultSettings("daewoon").monthlyTarget, 100_000_000);
  assert.equal(defaultSettings("daewoon").dailyTarget, 0); // 일 목표는 월 목표에서 그 달 일수로 환산
  assert.equal(defaultSettings("black").monthlyTarget, undefined);
  // 설정을 저장하지 않았거나 예전 기본값(일 500만원)이 남아 있어도 월 1억으로 본다
  const legacyRec = { ...defaultSettings("daewoon"), dailyTarget: 5_000_000, targetHall: 2_500_000, targetDelivery: 2_500_000, monthlyTarget: undefined } as StoreSettings;
  assert.equal(mergeSettings("daewoon", legacyRec).monthlyTarget, 100_000_000);
  assert.equal(mergeSettings("daewoon", { ...legacyRec, lat: 37.5, lng: 127 }).monthlyTarget, 100_000_000);
  // 대표가 앱 설정에서 직접 바꾼 값이 우선
  assert.equal(mergeSettings("daewoon", { ...legacyRec, monthlyTarget: 120_000_000 }).monthlyTarget, 120_000_000);
  assert.equal(mergeSettings("daewoon", { ...legacyRec, dailyTarget: 3_000_000, targetHall: undefined, targetDelivery: undefined, monthlyTarget: undefined }).dailyTarget, 3_000_000); // 일 목표로 직접 바꾼 경우는 그대로
  // 월 목표 계산: 12월(31일)·11월(30일) 모두 1억
  assert.equal(monthTargetOf("2026-12", { dailyTarget: 0, monthlyTarget: 100_000_000 }), 100_000_000);
  assert.equal(monthTargetOf("2026-11", { dailyTarget: 0, monthlyTarget: 100_000_000 }), 100_000_000);
  assert.equal(monthTargetOf("2026-12", { dailyTarget: 1_000_000 }), 31_000_000);
  assert.equal(dayTargetOf("2026-12", { dailyTarget: 0, monthlyTarget: 100_000_000 }), 3_225_806); // 1억 ÷ 31일
  assert.equal(dayTargetOf("2026-11", { dailyTarget: 0, monthlyTarget: 100_000_000 }), 3_333_333); // 1억 ÷ 30일
  // 대운목장 12월: POS 월별 종합(48,751,880) 기준 월 목표 1억
  const tg = targetStatus([], "daewoon", "2026-12-25", 0, { net: 48_751_880, businessDays: 22 }, 100_000_000);
  assert.equal(tg.monthTarget, 100_000_000);
  assert.equal(tg.monthRate, 48.8);
  assert.equal(tg.target, 3_225_806);
  const pace = targetPace([], "daewoon", "2026-12-25", 0, { net: 48_751_880, businessDays: 22 }, 100_000_000);
  assert.equal(pace.monthTarget, 100_000_000);
  // monthlyTarget 없이 부르면 기존 계산 그대로(하위 호환)
  assert.equal(targetPace([], "daewoon", "2026-12-25", 5_000_000, { net: 48_751_880, businessDays: 22 }).monthTarget, 155_000_000);
  // 대시보드는 월 목표·일 목표를 설정에서 넘긴다
  const dash = src("../src/app/tablehub/page.tsx");
  assert.ok(dash.includes("tg.monthlyTarget"));
  assert.ok(dash.includes("st.monthlyTarget"));
  assert.ok(dash.includes("st.dailyTarget > 0 || (st.monthlyTarget ?? 0) > 0"));
  // 설정 화면에서도 월 목표를 바꿀 수 있다
  const settings = src("../src/app/tablehub/settings/page.tsx");
  assert.ok(settings.includes("월 매출 목표(원)"));
  assert.ok(settings.includes("setMonthly"));
});

test("FirstPOS 완성판 스크립트 반영: IBSheet mySheet1 직접 추출 · daily/monthly/menu 코드 · ASCII+CRLF .bat · 비밀값 없음", () => {
  const base = "../scripts/firstpos-sync/";
  const py = src(base + "sync_firstpos.py");
  for (const k of ['"daily": "000199"', '"monthly": "000213"', '"menu": "000029"', "day_total010", "month_total010", "prod011", "mySheet1", "fnSearch()", "GetDataFirstRow"]) {
    assert.ok(py.includes(k), k);
  }
  for (const b of ["install_windows_task.bat", "run_now.bat"]) {
    const buf = read(base + b);
    assert.ok(buf.every((x) => x < 128), `${b} 는 순수 ASCII`);
    assert.equal(buf.toString("latin1").split("\r\n").length - 1, buf.toString("latin1").split("\n").length - 1, `${b} CRLF`);
    assert.ok(buf.toString("latin1").includes("\r\n"), `${b} CRLF`);
  }
  // 비밀값·실제 자격 증명은 저장소에 없다
  assert.equal(existsSync(new URL(base + ".env", import.meta.url)), false);
  assert.ok(!/FIRSTPOS_LOGIN_PW\s*=\s*\S+/.test(py));
  assert.ok(!/TABLEHUB_POS_SYNC_TOKEN\s*=\s*["'][A-Za-z0-9_-]{16,}/.test(py));
  assert.ok(py.includes('env("TABLEHUB_POS_SYNC_TOKEN")'));
});
