// 테이블허브 UX-1 (2026-12-26 대표님 확정):
// 1) 홈 최상단 「어제 · 이번 주 · 이번 달」 3대 핵심 지표 — 매출 · 남은 돈(추정) · 전주/전월 대비 %, 영업 중인 오늘은 작게 보조 표기
// 2) 장부(매입·지출) 행 수정 — 날짜·금액·분류·거래처·메모·구분 편집 + 감사 로그(kind="audit")에 수정 전·후 요약
// 3) 홈 숫자 → 해당 기간·분류 필터가 걸린 장부(/tablehub/ledger) 1탭 드릴다운
// 4) 상단 매장 선택 — 가로 스크롤 칩 → 검색 가능한 드롭다운/바텀시트(매장 200개도 검색·스크롤)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildHomeKpi, homeKpiRanges, ledgerHref, matchLedgerCategory, parseLedgerQuery, pctChange, shiftMonth } from "../src/tablehub/lib/homeKpi";
import { applyTxEdit, TX_EDIT_TYPES, validateTxEdit } from "../src/tablehub/lib/txEdit";
import { isChanged, summarizeRecord, toAuditRow } from "../src/tablehub/lib/audit";
import { chosungOf, filterStores, matchStore, storeButtonLabel } from "../src/tablehub/lib/storeSearch";
import type { HomeKpiSummary } from "../src/tablehub/lib/homeKpi";
import type { Tx } from "../src/tablehub/lib/types";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

const tx = (p: Partial<Tx>): Tx => ({ id: `t-${Math.random()}`, kind: "tx", storeId: "daewoon", date: "2026-12-26", type: "지출", category: "식자재", amount: 0, ...p });

// ── 1) 홈 3대 핵심 지표 ────────────────────────────────────────────────
test("기간 계산: 어제·지난주 같은 요일·이번 주(월~오늘)·전주 같은 기간·이번 달·전월 같은 날", () => {
  const r = homeKpiRanges("2026-12-26"); // 토요일
  assert.equal(r.yesterday, "2026-12-25");
  assert.equal(r.yesterdayPrev, "2026-12-18"); // 지난주 같은 요일(금)
  assert.equal(r.weekFrom, "2026-12-21"); // 월요일
  assert.equal(r.weekTo, "2026-12-26");
  assert.equal(r.prevWeekFrom, "2026-12-14");
  assert.equal(r.prevWeekTo, "2026-12-19"); // 전주 같은 요일(토)
  assert.equal(r.monthFrom, "2026-12-01");
  assert.equal(r.monthTo, "2026-12-26");
  assert.equal(r.prevMonthFrom, "2026-11-01");
  assert.equal(r.prevMonthTo, "2026-11-26");
  // 월요일이면 이번 주는 그날 하루, 어제는 일요일(지난주)
  const mon = homeKpiRanges("2026-12-28");
  assert.equal(mon.weekFrom, "2026-12-28");
  assert.equal(mon.prevWeekTo, "2026-12-21");
  assert.equal(mon.yesterday, "2026-12-27");
  // 해가 바뀌어도 전월·전주가 이어진다. 3월 31일이면 전월 같은 날은 2월 28일(그 달 일수에 맞춤)
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(shiftMonth("2025-12", 1), "2026-01");
  const jan = homeKpiRanges("2026-01-05");
  assert.equal(jan.prevMonthFrom, "2025-12-01");
  assert.equal(jan.prevMonthTo, "2025-12-05");
  assert.equal(homeKpiRanges("2026-03-31").prevMonthTo, "2026-02-28");
});

test("증감률: 비교 기록이 없거나 매출이 0이면 null(기록 없음) — 가짜 숫자 금지", () => {
  assert.equal(pctChange(2_400_000, 2_000_000), 20);
  assert.equal(pctChange(1_000_000, 2_000_000), -50);
  assert.equal(pctChange(1_000_000, 3_000_000), -66.7);
  assert.equal(pctChange(1_000_000, 0), null);
  assert.equal(pctChange(0, 1_000_000), null);
  assert.equal(pctChange(0, 0), null);
});

test("buildHomeKpi: 어제(완결)·이번 주·이번 달 매출/남은 돈/대비 % 와 장부 드릴다운 링크", () => {
  // 날짜별 가짜 요약 — 어제 2,000,000 / 지난주 같은 요일 1,600,000 / 이번 주 6,000,000 / 전주 같은 기간 5,000,000
  const table: Record<string, HomeKpiSummary> = {
    "2026-12-25:2026-12-25": { sales: 2_000_000, profit: 900_000, labor: 500_000, food: 400_000, otherExpense: 100_000, fixed: 100_000, fee: 0 },
    "2026-12-18:2026-12-18": { sales: 1_600_000, profit: 700_000, labor: 500_000, food: 400_000, otherExpense: 0, fixed: 0, fee: 0 },
    "2026-12-21:2026-12-26": { sales: 6_000_000, profit: 2_500_000, labor: 1_500_000, food: 1_400_000, otherExpense: 400_000, fixed: 200_000, fee: 0 },
    "2026-12-14:2026-12-19": { sales: 5_000_000, profit: 2_000_000, labor: 1_500_000, food: 1_000_000, otherExpense: 300_000, fixed: 200_000, fee: 0 },
    "2026-12-01:2026-12-26": { sales: 20_000_000, profit: 8_000_000, labor: 4_000_000, food: 5_000_000, otherExpense: 2_000_000, fixed: 1_000_000, fee: 0 },
    "2026-11-01:2026-11-26": { sales: 16_000_000, profit: 6_000_000, labor: 4_000_000, food: 4_000_000, otherExpense: 1_000_000, fixed: 1_000_000, fee: 0 },
  };
  const k = buildHomeKpi({ today: "2026-12-26", summaryOf: (f, t) => table[`${f}:${t}`] ?? { sales: 0, profit: 0, labor: 0, food: 0, otherExpense: 0, fixed: 0, fee: 0 } });

  // 어제: 완결 기준 · 전주 같은 요일(7일 전) 대비 +25%
  assert.equal(k.yesterday.label, "어제 실매출");
  assert.equal(k.yesterday.sales, 2_000_000);
  assert.equal(k.yesterday.profit, 900_000);
  assert.equal(k.yesterday.hasSales, true);
  assert.equal(k.yesterday.comparePct, 25);
  assert.equal(k.yesterday.compareLabel, "전주 대비");
  assert.equal(k.yesterday.compareSub, "지난주 같은 요일보다");
  assert.equal(k.yesterday.rangeLabel, "12월 25일 금요일");
  assert.ok(k.yesterday.href.startsWith("/tablehub/ledger?"));
  assert.equal(decodeURIComponent(k.yesterday.href), "/tablehub/ledger?period=일&date=2026-12-25&filter=전체");

  // 이번 주: 전주 같은 기간 대비 +20%
  assert.equal(k.week.label, "이번 주");
  assert.equal(k.week.sales, 6_000_000);
  assert.equal(k.week.comparePct, 20);
  assert.equal(k.week.compareSub, "전주 같은 기간보다");
  assert.equal(k.week.rangeLabel, "12.21~12.26");
  assert.equal(decodeURIComponent(k.week.href), "/tablehub/ledger?period=주&date=2026-12-26&filter=전체");

  // 이번 달: 전월 같은 기간 대비 +25%
  assert.equal(k.month.label, "이번 달");
  assert.equal(k.month.sales, 20_000_000);
  assert.equal(k.month.profit, 8_000_000);
  assert.equal(k.month.comparePct, 25);
  assert.equal(k.month.compareLabel, "전월 대비");
  assert.equal(k.month.compareSub, "전월 같은 기간보다");
  assert.equal(k.month.source, "tx");
  assert.equal(k.month.rangeLabel, "12.1~12.26");
  assert.equal(decodeURIComponent(k.month.href), "/tablehub/ledger?period=월&date=2026-12-26&filter=전체");

  // 이번 달 나간 돈: 인건비 · 식자재 · 지출(전체) — 각각 분류 필터가 걸린 장부 링크
  assert.deepEqual(k.costs, { labor: 4_000_000, food: 5_000_000, spend: 12_000_000 });
  assert.equal(decodeURIComponent(k.costHrefs.labor), "/tablehub/ledger?period=월&date=2026-12-26&filter=매입·지출&category=인건비");
  assert.equal(decodeURIComponent(k.costHrefs.food), "/tablehub/ledger?period=월&date=2026-12-26&filter=매입·지출&category=식자재");
  assert.equal(decodeURIComponent(k.costHrefs.spend), "/tablehub/ledger?period=월&date=2026-12-26&filter=매입·지출");
});

test("buildHomeKpi: 이번 달 POS 월별종합이 있으면 POS 실매출·이익으로 계산하고 전월 POS 와 비교한다", () => {
  const table: Record<string, HomeKpiSummary> = {
    "2026-12-01:2026-12-26": { sales: 20_000_000, profit: 8_000_000, labor: 4_000_000, food: 5_000_000, otherExpense: 2_000_000, fixed: 1_000_000, fee: 0 },
    "2026-11-01:2026-11-26": { sales: 15_000_000, profit: 5_000_000, labor: 4_000_000, food: 4_000_000, otherExpense: 1_000_000, fixed: 1_000_000, fee: 0 },
  };
  const k = buildHomeKpi({
    today: "2026-12-26",
    summaryOf: (f, t) => table[`${f}:${t}`] ?? { sales: 0, profit: 0, labor: 0, food: 0, otherExpense: 0, fixed: 0, fee: 0 },
    posMonthNetOf: (m) => (m === "2026-12" ? 30_000_000 : m === "2026-11" ? 20_000_000 : null),
  });
  assert.equal(k.month.sales, 30_000_000); // tx 매출 20M + POS 30M 을 더하지 않고 POS 로 대체
  assert.equal(k.month.profit, 30_000_000 - (20_000_000 - 8_000_000)); // 나간 돈(tx 비용 12M)은 그대로
  assert.equal(k.month.source, "pos");
  assert.equal(k.month.comparePct, 50); // POS 30M vs 전월 POS 20M
  assert.equal(k.month.compareSub, "전월 월별 합계보다");
  assert.equal(k.costs.spend, 12_000_000);
  // POS 가 없으면 tx 기준(가짜 0 금지)
  const noPos = buildHomeKpi({
    today: "2026-12-26",
    summaryOf: (f, t) => table[`${f}:${t}`] ?? { sales: 0, profit: 0, labor: 0, food: 0, otherExpense: 0, fixed: 0, fee: 0 },
    posMonthNetOf: () => null,
  });
  assert.equal(noPos.month.sales, 20_000_000);
  assert.equal(noPos.month.source, "tx");
  assert.equal(noPos.yesterday.hasSales, false);
  assert.equal(noPos.yesterday.comparePct, null);
});

// ── 3) 장부 드릴다운 필터 ──────────────────────────────────────────────
test("장부 주소(ledgerHref) ↔ parseLedgerQuery: 기간·기준일·유형·분류를 주소에 싣고 그대로 읽는다", () => {
  const href = ledgerHref({ period: "일", date: "2026-12-25", filter: "전체" });
  const sp = new URLSearchParams(href.split("?")[1]);
  const q = parseLedgerQuery((k) => sp.get(k), "2026-12-26");
  assert.deepEqual(q, { period: "일", anchor: "2026-12-25", filter: "전체", category: "" });
  // 분류 필터 링크
  const h2 = ledgerHref({ period: "월", date: "2026-12-26", filter: "매입·지출", category: "인건비" });
  const sp2 = new URLSearchParams(h2.split("?")[1]);
  assert.deepEqual(parseLedgerQuery((k) => sp2.get(k), "2026-12-26"), { period: "월", anchor: "2026-12-26", filter: "매입·지출", category: "인건비" });
  // 영문 별칭·잘못된 값
  const alias = parseLedgerQuery((k) => ({ period: "week", date: "2026-13-99", filter: "expense", category: "  인건비  " } as Record<string, string>)[k] ?? null, "2026-12-26");
  assert.equal(alias.period, "주");
  assert.equal(alias.anchor, "2026-12-26"); // 잘못된 날짜는 오늘로
  assert.equal(alias.filter, "매입·지출");
  assert.equal(alias.category, "인건비");
  // 쿼리가 없으면 기본: 월 · 오늘 · 전체 · 분류 없음
  assert.deepEqual(parseLedgerQuery(() => null, "2026-12-26"), { period: "월", anchor: "2026-12-26", filter: "전체", category: "" });
});

test("분류 필터: 식자재는 손익 기준(isFood)과 같이 묶고 인건비는 포함 일치, 매출 행은 빠진다", () => {
  const food = tx({ type: "매입", category: "식자재" });
  const liquor = tx({ type: "지출", category: "주류" });
  const labor = tx({ type: "지출", category: "인건비" });
  const labor2 = tx({ type: "지출", category: "인건비(직원)" });
  const rent = tx({ type: "지출", category: "임대료" });
  const sale = tx({ type: "매출", category: "매장 매출" });
  assert.equal(matchLedgerCategory(food, "식자재"), true);
  assert.equal(matchLedgerCategory(liquor, "식자재"), true); // 주류도 손익의 식자재 원가
  assert.equal(matchLedgerCategory(labor, "식자재"), false);
  assert.equal(matchLedgerCategory(labor, "인건비"), true);
  assert.equal(matchLedgerCategory(labor2, "인건비"), true);
  assert.equal(matchLedgerCategory(rent, "인건비"), false);
  assert.equal(matchLedgerCategory(rent, "임대료"), true);
  assert.equal(matchLedgerCategory(sale, "인건비"), false);
  assert.equal(matchLedgerCategory(sale, ""), true); // 분류 없음 = 전체
});

test("소스: 홈 「어제 · 이번 주 · 이번 달」 3카드 + 인건비·식자재·지출 링크 + 오늘은 작은 보조 표기", () => {
  const page = src("../src/app/tablehub/page.tsx");
  assert.ok(page.includes("<HomeSnapshot {...snapshot} />"));
  assert.ok(page.includes("wowPct(todaySum.sales, lastWeekSum.sales)"));
  assert.ok(page.includes("buildHomeKpi({"));
  assert.ok(page.includes("posMonthNetOf"));
  const hs = src("../src/tablehub/components/HomeSnapshot.tsx");
  for (const k of [
    "어제 실매출", "완결", "이번 주", "이번 달", "진짜 남은 돈 (추정)", "전주 대비", "전월 대비", "기록 없음",
    "이번 달 나간 돈", 'data-cost="인건비"', 'data-cost="식자재"', 'data-cost="지출"',
    "오늘 실매출", "지난주 같은 요일보다", "총매출에서 오늘 나간 돈을 뺀 금액", 'from "next/link"',
  ]) assert.ok(hs.includes(k), k);
  // 기록 0건 새 매장은 UX-2 2단계 시작 카드로 연결된다
  assert.ok(hs.includes("<EmptyStoreStartCard />"));
  const start = src("../src/tablehub/components/EmptyStoreStartCard.tsx");
  for (const k of ["사업자등록증으로 매장 확인", "영수증 1장 찍기", "매출 1건 직접 입력", "openPhotoSheet"]) assert.ok(start.includes(k), k);
  // 카드는 기간 장부로 가는 Link, 오늘 실매출은 카드가 아니라 아래 보조 줄(th-kptoday)에만 있다
  assert.ok(hs.includes("<Link className={`th-kpcard${main ? \" main\" : \"\"}`} href={c.href}"));
  const todayLine = hs.slice(hs.indexOf("th-kptoday\""));
  assert.ok(todayLine.includes("오늘 실매출"));
  const cards = hs.slice(0, hs.indexOf("th-kptoday\""));
  assert.ok(!cards.includes(">오늘 실매출<")); // 예전 「오늘 실매출」 단독 대형 숫자 카드가 아니다
  assert.ok(cards.indexOf("k.yesterday") < cards.indexOf("k.week") && cards.indexOf("k.week") < cards.indexOf("k.month"));
  const css = src("../src/app/tablehub/tablehub.css");
  for (const k of [".th-kpcards", ".th-kpcard.main", ".th-kpsub", ".th-kpcosts-grid", ".th-kptoday", ".th-lqbar", ".th-lqtip"]) assert.ok(css.includes(k), k);
});

// ── 2) 장부 행 수정 + 감사 로그 ───────────────────────────────────────
test("장부 수정(applyTxEdit): 날짜·금액·분류·거래처·메모·구분을 바꾸고 수수료·품목 등은 유지", () => {
  const prev = tx({ id: "t1", date: "2026-12-20", type: "지출", category: "기타", amount: 120000, vendor: "○○마트", memo: "현금", items: [{ name: "삼겹살", qty: 2, unitPrice: 60000, amount: 120000 }] });
  assert.deepEqual(TX_EDIT_TYPES, ["매출", "매입", "지출"]);
  assert.equal(validateTxEdit({ date: "2026-12-20", type: "지출", category: "마케팅", amount: 120000 }), null);
  const next = applyTxEdit(prev, { date: "2026-12-21", type: "지출", category: "마케팅", amount: 350000, vendor: "광고대행", memo: "메타 광고" });
  assert.equal(next.id, "t1");
  assert.equal(next.date, "2026-12-21");
  assert.equal(next.category, "마케팅");
  assert.equal(next.amount, 350000);
  assert.equal(next.vendor, "광고대행");
  assert.equal(next.memo, "메타 광고");
  assert.deepEqual(next.items, prev.items); // 품목은 그대로
  assert.equal(isChanged(prev, next), true);
  // 바뀐 게 없으면 변경 아님(감사 로그도 남지 않는다)
  const same = applyTxEdit(prev, { date: "2026-12-20", type: "지출", category: "기타", amount: 120000, vendor: "○○마트", memo: "현금" });
  assert.equal(isChanged(prev, same), false);
  // 채널을 바꾸면 매출 분류도 따라간다(배달 채널 → 배달 매출)
  const sale = tx({ id: "t2", type: "매출", channel: "홀", category: "매장 매출", amount: 500000, pay: "카드" });
  const toDelivery = applyTxEdit(sale, { date: "2026-12-26", type: "매출", channel: "배민", amount: 500000 });
  assert.equal(toDelivery.channel, "배민");
  assert.equal(toDelivery.category, "배달 매출");
  assert.equal(toDelivery.pay, "카드");
  const sameSale = applyTxEdit(sale, { date: "2026-12-26", type: "매출", channel: "홀", amount: 500000 });
  assert.equal(isChanged(sale, sameSale), false);
  // 매출 → 지출로 바꾸면 배달 수수료·정산 정보는 지운다
  const delivery = tx({ id: "t3", type: "매출", channel: "배민", category: "배달 매출", amount: 300000, fee: 30000, feeEstimated: true, settle: 270000, settleDate: "2026-12-29", pay: "배달앱정산" });
  const toExpense = applyTxEdit(delivery, { date: "2026-12-26", type: "지출", category: "수수료", amount: 30000 });
  assert.equal(toExpense.type, "지출");
  assert.equal(toExpense.channel, undefined);
  assert.equal(toExpense.fee, undefined);
  assert.equal(toExpense.settle, undefined);
  assert.equal(toExpense.settleDate, undefined);
  assert.equal(toExpense.category, "수수료");
  // 잘못된 입력
  assert.ok(validateTxEdit({ date: "2026-12-26", type: "지출", category: "식자재", amount: 0 }));
  assert.ok(validateTxEdit({ date: "12/26", type: "지출", category: "식자재", amount: 1000 }));
  assert.ok(validateTxEdit({ date: "2026-12-26", type: "지출", category: "  ", amount: 1000 }));
  assert.ok(validateTxEdit({ date: "2026-12-26", type: "지출", category: "식자재", amount: 2_000_000_000 }));
});

test("감사 로그: 수정 전·후 요약을 함께 남긴다(audit row)", () => {
  const prev = tx({ id: "t9", date: "2026-12-20", category: "기타", amount: 120000, vendor: "○○마트" });
  const next = applyTxEdit(prev, { date: "2026-12-20", type: "지출", category: "마케팅", amount: 120000, vendor: "○○마트" });
  assert.ok(summarizeRecord(prev).includes("기타"));
  assert.ok(summarizeRecord(next).includes("마케팅"));
  const row = toAuditRow("audit-1", { who: "김매니저", whoId: "m1", whoRole: "manager", when: "2026-12-26T12:00:00.000Z", storeId: "daewoon", targetId: prev.id, targetKind: "tx", action: "update", prevSummary: summarizeRecord(prev), nextSummary: summarizeRecord(next) });
  assert.equal(row.kind, "audit");
  assert.equal(row.data.action, "update");
  assert.equal(row.data.prevSummary, summarizeRecord(prev));
  assert.equal(row.data.nextSummary, summarizeRecord(next));
});

test("소스: 서버 thUpdateTx — 기존 권한 검사(staff 삭제 차단 유지) + audit 기록 / 장부 수정 버튼·모달", () => {
  const actions = src("../src/tablehub/server/actions.ts");
  assert.ok(actions.includes("export async function thUpdateTx(id: string, input: TxEditInput)"));
  assert.ok(actions.includes("const prev = fromRow(row as Row) as Tx;"));
  assert.ok(actions.includes("needStore(w, row.store_id);"));
  assert.ok(actions.includes('needKind(w, "tx");'));
  assert.ok(actions.includes('await writeAudit([auditEntryOf(w, "update", prev, next)])'));
  // thSave 도 수정 전·후를 함께 남기고, thRemove 의 직원(staff) 장부 삭제 차단은 그대로다
  assert.ok(actions.includes('auditEntryOf(w, "update", existing.get(r.id)!, r)'));
  assert.ok(actions.includes("if (!canDeleteRecord(w.role, r.kind)) throw new Error(TX_DELETE_DENIED);"));
  assert.ok(actions.includes("...(r.data.nextSummary ? { nextSummary: r.data.nextSummary } : {})"));
  const ledger = src("../src/app/tablehub/ledger/page.tsx");
  for (const k of [
    'data-edit="1"', "setEditing(t)", "function TxEdit(", 'title="거래 수정"', "th.updateTx(tx.id, input)", "TX_EDIT_TYPES",
    "감사 로그", "수정 전·후 내용은 감사 로그에 남습니다", "수정 저장", 'aria-label="적용된 필터"', "필터 해제",
    "parseLedgerQuery((k) => qs.get(k)", "matchLedgerCategory(t, category)", "pickPeriod", "setAnchor(q.anchor)", "setCategory(q.category)",
    "기존 매출 마감 금액을 0으로 지우는 삭제", // 기존 직원 삭제 차단 문구 유지
  ]) assert.ok(ledger.includes(k), k);
  const store = src("../src/tablehub/lib/store.tsx");
  assert.ok(store.includes("updateTx"));
  assert.ok(store.includes("thUpdateTx(id, input)"));
  const settings = src("../src/app/tablehub/settings/page.tsx");
  assert.ok(settings.includes("바뀐 뒤 내용") && settings.includes("a.nextSummary"));
});

// ── 4) 상단 매장 선택 — 검색 가능한 드롭다운 ─────────────────────────────
test("매장 검색: 이름·영문·업종·지역 부분 일치 + 초성(ㄷㅇㅁ → 대운목장)", () => {
  assert.equal(chosungOf("대운목장&구도로통닭"), "ㄷㅇㅁㅈ&ㄱㄷㄹㅌㄷ");
  const stores = [
    { id: "daewoon", name: "대운목장&구도로통닭", en: "DAEWOON & GUDORO", concept: "고기 · 치킨", address: "서울 강남구 신사동" },
    { id: "black", name: "더블랙", en: "THE BLACK", concept: "다이닝 · 바", address: "서울 마포구" },
    { id: "saebyeok", name: "새벽국밥", en: "SAEBYEOK", concept: "한식 · 국밥", address: "서울 송파구" },
    { id: "matignon", name: "마티뇽서울", en: "MATIGNON SEOUL", concept: "다이닝", address: "서울 강남구" },
  ];
  assert.equal(matchStore(stores[0], ""), true);
  assert.equal(matchStore(stores[0], "대운"), true);
  assert.equal(matchStore(stores[0], "대운 목장"), true); // 띄어쓰기 무시
  assert.equal(matchStore(stores[0], "ㄷㅇㅁ"), true); // 초성
  assert.equal(matchStore(stores[0], "gudoro"), true); // 영문
  assert.equal(matchStore(stores[0], "고기"), true); // 업종 키워드
  assert.equal(matchStore(stores[1], "마포"), true); // 지역
  assert.equal(matchStore(stores[1], "강남"), false);
  assert.equal(matchStore(stores[2], "국밥"), true);
  assert.equal(matchStore(stores[3], "티뇽"), true);
  assert.equal(matchStore(stores[3], "ㄷㅇ"), false);
  assert.deepEqual(filterStores(stores, "강남").map((s) => s.id), ["daewoon", "matignon"]);
  assert.equal(filterStores(stores, "없는매장").length, 0);
  // 매장이 200개여도 검색은 한 번에 걸러진다
  const many = Array.from({ length: 200 }, (_, i) => ({ id: `s${i}`, name: `매장${i}호`, concept: i % 10 === 0 ? "카페" : "한식" }));
  assert.equal(filterStores(many, "카페").length, 20);
  assert.equal(filterStores(many, "매장199").length, 1);
  assert.equal(filterStores(many, "").length, 200);
});

test("선택 버튼 글자: 전체면 「전체 매장 (4개)」, 매장이면 그 이름 · 색 점", () => {
  const stores = [{ id: "daewoon", name: "대운목장&구도로통닭" }, { id: "black", name: "더블랙" }, { id: "saebyeok", name: "새벽국밥" }, { id: "matignon", name: "마티뇽서울" }];
  assert.deepEqual(storeButtonLabel("all", stores, "전체 매장"), { text: "전체 매장 (4개)", dotId: null });
  assert.deepEqual(storeButtonLabel("all", stores, "내 매장 전체"), { text: "내 매장 전체 (4개)", dotId: null });
  assert.deepEqual(storeButtonLabel("daewoon", stores, "전체 매장"), { text: "대운목장&구도로통닭", dotId: "daewoon" });
  // 범위에 없는 매장이면 전체로 보여 준다
  assert.deepEqual(storeButtonLabel("black", [stores[0], stores[1]], "전체 매장"), { text: "더블랙", dotId: "black" });
  assert.deepEqual(storeButtonLabel("matignon", [stores[0], stores[1]], "전체 매장"), { text: "전체 매장 (2개)", dotId: null });
});

test("소스: 홈 「빨간펜 진단서」 버튼에 은은한 빨간 포인트(붉은 점·빨간 글자·연한 빨간 테두리, 이모지·배지 없이)", () => {
  const rp = src("../src/tablehub/components/RedpenDiagnostic.tsx");
  assert.ok(rp.includes('className={`${className} th-rp-trigger`}'));
  assert.ok(rp.includes('<i className="th-rp-dot" aria-hidden="true" />'));
  assert.ok(rp.includes('label = "빨간펜 진단서"'));
  const css = src("../src/app/tablehub/tablehub.css");
  assert.ok(/\.th \.th-rp-trigger\s*\{[^}]*color:#C8322B/.test(css)); // `.th button{color:inherit}`(0,1,1)를 이기려 `.th .th-rp-trigger`(0,2,0)
  assert.ok(/\.th \.th-rp-trigger\s*\{[^}]*border-color:#EBC3BD/.test(css));
  assert.ok(/\.th \.th-rp-trigger:hover\s*\{[^}]*border-color:#C8322B/.test(css));
  assert.ok(/\.th \.th-rp-trigger \.th-rp-dot\s*\{[^}]*background:#C8322B/.test(css));
  assert.ok(css.includes('.th[data-theme="dark"] .th-rp-trigger'));
  assert.ok(!/th-rp-trigger\s*\{[^}]*!important/.test(css));
  const page = src("../src/app/tablehub/page.tsx");
  assert.ok(page.includes("<RedpenDiagnosticTrigger />"));
});

test("소스: 상단 매장 선택이 가로 스크롤 칩 → 검색 가능한 드롭다운/바텀시트로 바뀌었다", () => {
  const shell = src("../src/tablehub/components/Shell.tsx");
  assert.ok(shell.includes("storeTabs(th.role, th.stores)"));
  assert.ok(shell.includes("<StorePicker myStores={myStores} canSwitch={tabs.canSwitch} allLabel={tabs.allLabel} scope={th.scope} onSelect={th.setScope} />"));
  assert.ok(!shell.includes('aria-label="매장 선택">')); // 예전 가로 스크롤 칩(th-seg tablist)은 뺐다
  assert.ok(!shell.includes("{tabs.allLabel}</button>"));
  const picker = src("../src/tablehub/components/StorePicker.tsx");
  for (const k of [
    "th-storepick-btn", "aria-haspopup=\"listbox\"", "aria-expanded={open}", "aria-label=\"매장 선택\"", "▾",
    "매장명·지역·키워드 검색", "type=\"search\"", "aria-label=\"매장 검색\"",
    "전체 매장", "role=\"option\"", "aria-selected={on}", "th-spcheck", "✓", "th-sdot sc-${o.id}",
    "onSelect(id); setOpen(false)", "createPortal", "sheet", "ArrowDown", "ArrowUp", "Escape", "filterStores(searchable, q)", "th.settings(s.id).address",
    "th-onestore", // 매장이 하나뿐인 계정은 예전처럼 이름만
  ]) assert.ok(picker.includes(k), k);
  const css = src("../src/app/tablehub/tablehub.css");
  for (const k of [".th-storebar", ".th-storepick-btn", ".th-sp-panel", ".th-sp-panel.sheet", ".th-sp-search", ".th-splist", ".th-spitem.pin", ".th-spitem .th-spcheck", "max-height:82vh", "overflow-y:auto"]) assert.ok(css.includes(k), k);
});
