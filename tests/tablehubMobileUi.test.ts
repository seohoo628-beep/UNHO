// 테이블허브 모바일 UI 리디자인 (2026-12-26): 하단 4탭 + 가운데 사진 촬영(+) · 홈 3숫자 요약 ·
// 새 매장 시작 안내(빈 상태) · 사장님 언어(이번 달 마감 / 돈 들어온 것·나간 것 / 하루 고정 지출) · 마감 영수증 카드(딥 그린 #0F766E).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dateLabelKo, hasStoreData, sameWeekdayLastWeek, wowPct } from "../src/tablehub/lib/homeSnapshot";
import { ANALYSIS_TAB_LABEL, ANALYSIS_TABS } from "../src/tablehub/lib/analysis";
import { buildClosingReceipt } from "../src/tablehub/lib/closingReceipt";
import type { PosMonth, Tx } from "../src/tablehub/lib/types";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

const tx = (p: Partial<Tx>): Tx => ({ id: `t-${Math.random()}`, kind: "tx", storeId: "daewoon", date: "2026-12-26", type: "매출", channel: "홀", category: "매장 매출", amount: 0, ...p });
const pos = (storeId: PosMonth["storeId"]): PosMonth => ({
  id: `posmonth-${storeId}-2026-12`, kind: "posmonth", storeId, dedupKey: `posmonth:${storeId}:2026-12`, source: "firstpos", month: "2026-12",
  businessDays: 22, gross: 1000, discount: 0, net: 1000, count: 1, avgTicket: 1000, supply: 1000, vat: 0,
  payment: { total: 1000, cash: 0, cashReceipt: 0, card: 1000, other: 0 }, channel: { hall: 1000, takeout: 0, delivery: 0 },
});

test("홈 3숫자 요약: 날짜 표기·전주 같은 요일(7일 전)·전주 대비 %는 기록이 없으면 null(기록 없음)", () => {
  assert.equal(dateLabelKo("2026-12-26"), "12월 26일 토요일");
  assert.equal(dateLabelKo("2026-12-27"), "12월 27일 일요일");
  assert.equal(sameWeekdayLastWeek("2026-12-26"), "2026-12-19");
  assert.equal(sameWeekdayLastWeek("2026-01-03"), "2025-12-27"); // 해가 바뀌어도 7일 전
  // 지난주 같은 요일 매출이 있으면 증감률(소수 1자리)
  assert.equal(wowPct(2_400_000, 2_000_000), 20);
  assert.equal(wowPct(1_000_000, 2_000_000), -50);
  assert.equal(wowPct(1_000_000, 3_000_000), -66.7);
  // 가짜 숫자 금지: 지난주 기록이 없거나 오늘 매출이 없으면 null
  assert.equal(wowPct(2_400_000, 0), null);
  assert.equal(wowPct(0, 2_000_000), null);
  assert.equal(wowPct(0, 0), null);
});

test("새 매장 판별(hasStoreData): 장부(tx)·이번 달 마감(posmonth) 기록이 하나도 없을 때만 false", () => {
  assert.equal(hasStoreData([], [], ["daewoon"]), false);
  assert.equal(hasStoreData([tx({ storeId: "black" })], [], ["daewoon"]), false); // 다른 매장 기록은 무시
  assert.equal(hasStoreData([tx({ amount: 1000 })], [], ["daewoon"]), true);
  assert.equal(hasStoreData([], [pos("daewoon")], ["daewoon"]), true);
  assert.equal(hasStoreData([], [pos("black")], ["daewoon"]), false);
});

test("사장님 언어: 탭 표시 이름은 「이번 달 마감」, 내부 탭 값·주소는 그대로다", () => {
  assert.deepEqual([...ANALYSIS_TABS], ["요일·시간대", "시간대별", "월별 종합(POS)", "메뉴별 판매량", "현금 시재"]);
  assert.equal(ANALYSIS_TAB_LABEL["월별 종합(POS)"], "이번 달 마감");
  assert.equal(ANALYSIS_TAB_LABEL["요일·시간대"], "요일·시간대");
  const page = src("../src/app/tablehub/analysis/page.tsx");
  assert.ok(page.includes("options={TAB_OPTIONS}"));
  assert.ok(page.includes("ANALYSIS_TAB_LABEL[t]"));
  assert.ok(page.includes('setTab("월별 종합(POS)")')); // 내부 값은 그대로
  const pos = src("../src/tablehub/components/PosMonthSummaryCard.tsx");
  assert.ok(!pos.includes("월별 종합(POS)"));
  assert.ok(pos.includes("이번 달 마감"));
  assert.ok(pos.includes('href="/tablehub/analysis?tab=posmonth"')); // 주소는 그대로
});

test("마감 영수증: 고정비 줄은 「하루 고정 지출」, 톱니·딥 그린 박스·와우포인트 배지 없음", () => {
  const txs: Tx[] = [tx({ amount: 2_000_000 })];
  const r = buildClosingReceipt({ storeId: "daewoon", date: "2026-12-26", txs, fixed: [], staff: [], attendance: [], shifts: [] });
  const fixed = r.lines.find((l) => l.key === "fixed")!;
  assert.equal(fixed.label, "하루 고정 지출");
  const card = src("../src/tablehub/components/ClosingReceiptCard.tsx");
  assert.ok(card.includes("오늘 내 주머니에 진짜 남은 돈"));
  assert.ok(card.includes("th-rcp-slot") && card.includes("th-rcp-netbox") && card.includes("th-rcp-teeth"));
  assert.ok(!card.includes("와우포인트")); // 시안의 배지는 실제 앱에 넣지 않는다
  const css = src("../src/app/tablehub/tablehub.css");
  for (const k of [".th-rcp-slot", ".th-rcp-netbox", ".th-rcp-teeth", "#0F766E"]) assert.ok(css.includes(k), k);
});

test("소스: 하단 4탭(홈·마케팅·매출분석·출퇴근) + 가운데 사진 촬영(+) 버튼, 나머지 메뉴는 전체 메뉴 시트", () => {
  const shell = src("../src/tablehub/components/Shell.tsx");
  assert.ok(shell.includes("<MobileTabBar />"));
  assert.ok(shell.includes("<MobileMenuSheet"));
  assert.ok(shell.includes("<PhotoSheetHost />"));
  assert.ok(shell.includes("th-mmenubtn"));
  assert.ok(!shell.includes("th-mnav")); // 예전 스크롤 하단 메뉴는 뺐다
  const nav = src("../src/tablehub/components/MobileNav.tsx");
  for (const k of ['"/tablehub", label: "홈"', '"/tablehub/marketing/checklist", label: "마케팅"', '"/tablehub/analysis", label: "매출분석"', '"/tablehub/attendance", label: "출퇴근"', "사진 촬영", "th-tabfab", "openPhotoSheet"]) assert.ok(nav.includes(k), k);
  assert.ok(!nav.includes('label: "매장/직원"')); // 2026-12-28 우측 끝 탭을 출퇴근으로 교체
  assert.ok(!nav.includes('label: "장부"')); // 2026-12-29 하단 「장부」 탭 → 「마케팅」으로 변경(장부는 사이드바·전체 메뉴에 대표 전용으로 남김)
  const photo = src("../src/tablehub/components/PhotoSheet.tsx");
  for (const k of ["/tablehub/ledger?shot=1", "/tablehub/inventory?shot=1", "/tablehub/schedule?shot=1", "/tablehub/reservations?shot=1", "매출 영수증", "거래명세서·식자재", "근무표"]) assert.ok(photo.includes(k), k);
  const css = src("../src/app/tablehub/tablehub.css");
  for (const k of [".th-tabbar", ".th-tabfab", "grid-template-columns:repeat(5,minmax(0,1fr))", "env(safe-area-inset-bottom)", "color-scheme:light"]) assert.ok(css.includes(k), k);
  // 흰 + 아이콘: `.th button { color:inherit }`(0,1,1)를 이기도록 `.th .th-tabfab`(0,2,0)에 color:#fff를 둔다.
  assert.ok(/\.th \.th-tabfab\s*\{[^}]*color:#fff/.test(css));
  assert.ok(/^\s*\.th-tabfab\s*\{[^}]*color:#fff/m.test(css) === false);
});

test("소스: 홈 3숫자 요약 — 오늘 실매출 · 진짜 남은 돈 (추정) · 전주 대비 / 기록 없음 · 새 매장 시작 안내", () => {
  const page = src("../src/app/tablehub/page.tsx");
  assert.ok(page.includes("<HomeSnapshot {...snapshot} />"));
  assert.ok(page.includes("hasStoreData(txs, posRecords, th.storeIds)"));
  assert.ok(page.includes("wowPct(todaySum.sales, lastWeekSum.sales)"));
  const hs = src("../src/tablehub/components/HomeSnapshot.tsx");
  for (const k of ["오늘 실매출", "진짜 남은 돈 (추정)", "전주 대비", "기록 없음", "지난주 같은 요일보다", "총매출에서 오늘 나간 돈을 뺀 금액"]) assert.ok(hs.includes(k), k);
  assert.ok(hs.includes("<EmptyStoreStartCard />"));
  const start = src("../src/tablehub/components/EmptyStoreStartCard.tsx");
  for (const k of ["30초 시작", "영수증 1장으로 시작하세요", "사업자등록증으로 매장 확인", "영수증 1장 찍기", "매출 1건 직접 입력", "openPhotoSheet"]) assert.ok(start.includes(k), k);
  const css = src("../src/app/tablehub/tablehub.css");
  for (const k of [".th-hs-big", ".th-hs-card", ".th-hs-start", "font-variant-numeric:tabular-nums"]) assert.ok(css.includes(k), k);
});

test("소스: 장부(tx)는 「돈 들어온 것·나간 것」, 필터는 들어온 돈·나간 돈 (내부 값은 그대로)", () => {
  const ledger = src("../src/app/tablehub/ledger/page.tsx");
  for (const k of ['title="돈 들어온 것·나간 것"', "<h2>돈 들어온 것·나간 것</h2>", 'v: "매출", l: "들어온 돈"', 'v: "매입·지출", l: "나간 돈"', "openPhotoSheet"]) assert.ok(ledger.includes(k), k);
  assert.ok(ledger.includes('type HeroTab = "매출" | "매입·지출"'));
  const nav = src("../src/tablehub/lib/nav.ts");
  assert.ok(nav.includes('href: "/tablehub/ledger", label: "돈 들어온 것·나간 것"'));
});
