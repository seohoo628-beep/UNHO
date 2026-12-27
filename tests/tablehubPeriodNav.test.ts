// 테이블허브 장부 「돈 들어온 것·나간 것」 기간 탐색기(2026-12-27 대표님 요청 "월이랑 년을 선택할 수 있어야 할 듯"):
// 월 → ‹ 2026년 12월 ▾ › (2025년 1월 ~ 이번 달 목록에서 바로 점프) · 년 → ‹ 2026년 ▾ › (2025년 ~ 올해)
// 일·주 → 날짜 선택 · 미래 기간/2025년 이전은 화살표 비활성 · 고른 기간이 날짜 범위·목록 필터에 그대로 동기화.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { periodRange } from "../src/tablehub/lib/finance";
import {
  PERIOD_NAV_MIN_DATE, currentPeriodLabel, isCurrentPeriod, monthOptions, navAvailability, shiftAnchor, shiftMonthKey, yearOptions,
} from "../src/tablehub/lib/periodNav";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("기간 이동: 일 ±1일 · 주 ±7일 · 월 ±1달(연 경계) · 년 ±1년", () => {
  assert.equal(shiftAnchor("일", "2026-12-27", -1), "2026-12-26");
  assert.equal(shiftAnchor("주", "2026-12-27", -1), "2026-12-20");
  assert.equal(shiftAnchor("월", "2026-12-27", -1), "2026-11-01");
  assert.equal(shiftAnchor("월", "2026-12-27", 1), "2027-01-01");
  assert.equal(shiftAnchor("월", "2026-01-05", -1), "2025-12-01");
  assert.equal(shiftAnchor("년", "2026-12-27", -1), "2025-01-01");
  assert.equal(shiftMonthKey("2025-01", -1), "2024-12");
  assert.equal(shiftMonthKey("2026-12", 1), "2027-01");
});

test("고른 기간이 날짜 범위(from~to)에 그대로 동기화된다", () => {
  const today = "2026-12-27";
  // 이전 달로: 2026년 11월 1일 ~ 11월 30일
  const nov = shiftAnchor("월", today, -1);
  assert.deepEqual(periodRange("월", nov), { from: "2026-11-01", to: "2026-11-30" });
  // 목록에서 2025년 1월 선택
  assert.deepEqual(periodRange("월", "2025-01-01"), { from: "2025-01-01", to: "2025-01-31" });
  // 이전 해로: 2025년 1월 1일 ~ 12월 31일
  assert.deepEqual(periodRange("년", shiftAnchor("년", today, -1)), { from: "2025-01-01", to: "2025-12-31" });
  // 주: 12월 27일이 속한 주는 월요일 12월 21일 ~ 일요일 12월 27일
  assert.deepEqual(periodRange("주", "2026-12-27"), { from: "2026-12-21", to: "2026-12-27" });
  assert.deepEqual(periodRange("주", shiftAnchor("주", "2026-12-27", -1)), { from: "2026-12-14", to: "2026-12-20" });
  assert.deepEqual(periodRange("일", "2026-12-27"), { from: "2026-12-27", to: "2026-12-27" });
});

test("미래 기간(오늘 이후)은 다음 화살표 비활성 · 2025년 1월 이전은 이전 화살표 비활성", () => {
  const today = "2026-12-27";
  // 월: 이번 달이면 다음 막힘, 지난달이면 다음 열림
  assert.deepEqual(navAvailability("월", "2026-12-27", today), { canPrev: true, canNext: false });
  assert.deepEqual(navAvailability("월", "2026-11-01", today), { canPrev: true, canNext: true });
  assert.deepEqual(navAvailability("월", "2025-01-01", today), { canPrev: false, canNext: true });
  // 년: 올해면 다음 막힘, 작년이면 다음 열림, 2025년이면 이전 막힘
  assert.deepEqual(navAvailability("년", "2026-12-27", today), { canPrev: true, canNext: false });
  assert.deepEqual(navAvailability("년", "2025-01-01", today), { canPrev: false, canNext: true });
  // 일: 오늘이면 다음 막힘, 어제면 다음 열림
  assert.deepEqual(navAvailability("일", "2026-12-27", today), { canPrev: true, canNext: false });
  assert.deepEqual(navAvailability("일", "2026-12-26", today), { canPrev: true, canNext: true });
  // 주: 이번 주(12.21~12.27)면 다음 주는 오늘 이후라 막힘, 지난주면 열림
  assert.deepEqual(navAvailability("주", "2026-12-27", today), { canPrev: true, canNext: false });
  assert.deepEqual(navAvailability("주", "2026-12-20", today), { canPrev: true, canNext: true });
  // 연도 경계: 12월 31일엔 다음 해 1월도 미래라 막힌다
  assert.equal(navAvailability("월", "2026-12-31", "2026-12-31").canNext, false);
  assert.equal(navAvailability("월", "2026-01-15", "2026-01-15").canNext, false);
  assert.equal(PERIOD_NAV_MIN_DATE, "2025-01-01");
});

test("월·연도 선택 목록: 2025년 1월 ~ 이번 달 / 2025년 ~ 올해, 최신이 맨 위", () => {
  const today = "2026-12-27";
  const months = monthOptions(today);
  assert.equal(months[0].value, "2026-12");
  assert.equal(months[0].label, "2026년 12월");
  assert.equal(months.at(-1)!.value, "2025-01");
  assert.equal(months.at(-1)!.label, "2025년 1월");
  assert.equal(months.length, 24); // 2025년 12개월 + 2026년 12개월
  assert.ok(months.some((m) => m.value === "2025-07" && m.label === "2025년 7월"));
  assert.ok(!months.some((m) => m.value > "2026-12")); // 미래 달 없음
  // 주소로 들어온 기준일이 2025년 이전이면 그 달까지 포함(선택값이 비지 않게)
  assert.equal(monthOptions(today, "2024-11-03").at(-1)!.value, "2024-11");

  const years = yearOptions(today);
  assert.deepEqual(years, [{ value: "2026", label: "2026년" }, { value: "2025", label: "2025년" }]);
  assert.equal(yearOptions(today, "2023-05-01").at(-1)!.value, "2023");
});

test("오늘이 속한 기간이 아니면 「오늘 · 이번 주 · 이번 달 · 올해」 바로가기", () => {
  const today = "2026-12-27";
  assert.equal(isCurrentPeriod("월", "2026-12-01", today), true);
  assert.equal(isCurrentPeriod("월", "2026-11-01", today), false);
  assert.equal(isCurrentPeriod("년", "2026-01-01", today), true);
  assert.equal(isCurrentPeriod("년", "2025-01-01", today), false);
  assert.equal(isCurrentPeriod("주", "2026-12-21", today), true);
  assert.equal(isCurrentPeriod("일", "2026-12-27", today), true);
  assert.equal(isCurrentPeriod("일", "2026-12-26", today), false);
  assert.equal(currentPeriodLabel("일"), "오늘");
  assert.equal(currentPeriodLabel("주"), "이번 주");
  assert.equal(currentPeriodLabel("월"), "이번 달");
  assert.equal(currentPeriodLabel("년"), "올해");
});

test("소스: 장부 화면에 기간 탐색기 연결 — 월/연도 select · 일/주 날짜 선택 · 비활성 화살표 · 범위 라벨 유지", () => {
  const ledger = src("../src/app/tablehub/ledger/page.tsx");
  assert.ok(ledger.includes('import { PeriodNavigator } from "@th/components/PeriodNavigator"'));
  assert.ok(ledger.includes("<PeriodNavigator period={period} anchor={anchor} today={th.today || todayKst()} onChange={setAnchor} />"));
  assert.ok(ledger.includes("{from} — {to} · {shown.length}건")); // 상단 범위 라벨은 periodRange(period, anchor) 그대로
  assert.ok(ledger.includes("const { from, to } = periodRange(period, anchor);"));
  const comp = src("../src/tablehub/components/PeriodNavigator.tsx");
  for (const k of [
    'aria-label="기간 이동"', 'aria-label="연월 선택"', 'aria-label="연도 선택"', "monthOptions(today, anchor)", "yearOptions(today, anchor)",
    'type="date"', "navAvailability(period, anchor, today)", "disabled={!canPrev}", "disabled={!canNext}", "shiftAnchor(period, anchor, -1)", "shiftAnchor(period, anchor, 1)",
    "currentPeriodLabel(period)", "isCurrentPeriod(period, anchor, today)", "PERIOD_NAV_MIN_DATE", "max={today}",
  ]) assert.ok(comp.includes(k), k);
  const css = src("../src/app/tablehub/tablehub.css");
  for (const k of [".th-pnav {", ".th-pnav-arrow", ".th-pnav-sel", ".th-pnav-now", ".th-pnav-date"]) assert.ok(css.includes(k), k);
});
