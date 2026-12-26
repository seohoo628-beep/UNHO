// 홈 최상단 「어제 · 이번 주 · 이번 달」 3대 핵심 지표 계산 + 장부(/tablehub/ledger) 드릴다운 링크(순수 함수).
// · 어제 실매출: 완결된 하루(어제) 기준, 전주 같은 요일(7일 전) 대비 %
// · 이번 주: 월요일~오늘, 전주 같은 기간(월~같은 요일) 대비 %
// · 이번 달: 1일~오늘(POS 월별종합이 있으면 POS 실매출), 전월 대비 %
// · 각 카드에 매출 · 남은 돈(추정) · 대비 % 를 함께 보여 준다.
// 숫자는 장부(tx)·인건비 추정에서 계산한 값만 쓰고, 비교할 기록이 없으면 null(기록 없음)을 돌려준다(가짜 숫자 금지).
import { addDays, daysInMonth, isFood, periodRange, type Period } from "./finance";
import { dateLabelKo } from "./homeSnapshot";
import type { Tx } from "./types";

export type LedgerFilter = "전체" | "매출" | "매입·지출";
export const LEDGER_FILTERS: LedgerFilter[] = ["전체", "매출", "매입·지출"];
export const LEDGER_CATEGORY_MAX = 30;

/** "2026-12" 에 n 개월을 더한 달(YYYY-MM). */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export interface HomeKpiRanges {
  yesterday: string; // 어제
  yesterdayPrev: string; // 지난주 같은 요일(어제 − 7일)
  weekFrom: string; // 이번 주 월요일
  weekTo: string; // 오늘
  prevWeekFrom: string; // 지난주 월요일
  prevWeekTo: string; // 지난주 같은 요일(오늘 − 7일)
  monthFrom: string; // 이번 달 1일
  monthTo: string; // 오늘
  prevMonthFrom: string; // 지난달 1일
  prevMonthTo: string; // 지난달 같은 날(그 달 일수로 맞춤)
}

/** 오늘 날짜(YYYY-MM-DD) 기준으로 3대 지표가 비교할 기간들을 만든다. */
export function homeKpiRanges(today: string): HomeKpiRanges {
  const yesterday = addDays(today, -1);
  const wk = periodRange("주", today);
  const month = today.slice(0, 7);
  const pm = shiftMonth(month, -1);
  const day = Number(today.slice(8, 10));
  const pmTo = Math.min(daysInMonth(pm), day);
  return {
    yesterday,
    yesterdayPrev: addDays(yesterday, -7),
    weekFrom: wk.from,
    weekTo: today,
    prevWeekFrom: addDays(wk.from, -7),
    prevWeekTo: addDays(today, -7),
    monthFrom: `${month}-01`,
    monthTo: today,
    prevMonthFrom: `${pm}-01`,
    prevMonthTo: `${pm}-${String(pmTo).padStart(2, "0")}`,
  };
}

/** 증감률(%). 이번 기간 또는 비교 기간 매출이 없으면 null — 「기록 없음」으로 정직하게 표시한다. */
export function pctChange(cur: number, prev: number): number | null {
  if (!(prev > 0) || !(cur > 0)) return null;
  return Math.round(((cur - prev) / prev) * 1000) / 10;
}

/** "2026-12-25" → "12.25" */
const mdDot = (date: string) => `${Number(date.slice(5, 7))}.${Number(date.slice(8, 10))}`;
/** "2026-12-25" → "12월 25일 금요일" (dateLabelKo 와 같은 표기) */

/** 장부 화면 링크. 기간·기준일·유형 필터·분류 필터를 주소에 실어 보낸다. */
export function ledgerHref(q: { period: Period; date: string; filter?: LedgerFilter; category?: string }): string {
  const sp = new URLSearchParams();
  sp.set("period", q.period);
  sp.set("date", q.date);
  sp.set("filter", q.filter ?? "전체");
  if (q.category) sp.set("category", q.category);
  return `/tablehub/ledger?${sp.toString()}`;
}

const PERIOD_ALIAS: Record<string, Period> = { "일": "일", day: "일", "주": "주", week: "주", "월": "월", month: "월", "년": "년", year: "년" };
const FILTER_ALIAS: Record<string, LedgerFilter> = {
  "전체": "전체", all: "전체",
  "매출": "매출", sales: "매출", income: "매출",
  "매입·지출": "매입·지출", "매입지출": "매입·지출", "지출": "매입·지출", expense: "매입·지출", out: "매입·지출",
};

/** 장부 주소의 쿼리(period·date·filter·category)를 읽는다. 없거나 잘못된 값은 기본값(월·오늘·전체·분류 없음). */
export function parseLedgerQuery(get: (key: string) => string | null, today: string): { period: Period; anchor: string; filter: LedgerFilter; category: string } {
  const rawP = (get("period") ?? "").trim();
  const period = PERIOD_ALIAS[rawP] ?? PERIOD_ALIAS[rawP.toLowerCase()] ?? "월";
  const rawDate = (get("date") ?? "").trim();
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) && !Number.isNaN(Date.parse(rawDate)) ? rawDate : today;
  const rawF = (get("filter") ?? "").trim();
  const filter = FILTER_ALIAS[rawF] ?? FILTER_ALIAS[rawF.toLowerCase()] ?? "전체";
  const category = (get("category") ?? "").trim().slice(0, LEDGER_CATEGORY_MAX);
  return { period, anchor, filter, category };
}

/**
 * 장부 분류 필터. 「식자재」는 손익 계산(isFood)과 같은 기준(매입·식자재·주류·음료·원재료)으로 묶고,
 * 「인건비」는 분류에 인건비가 들어간 지출, 그 밖에는 분류 이름이 같거나 포함되는 지출이다. 매출 행은 분류 필터에서 빠진다.
 */
export function matchLedgerCategory(t: Pick<Tx, "type" | "category">, category: string): boolean {
  const c = category.trim();
  if (!c) return true;
  if (t.type === "매출") return false;
  const cat = t.category || "";
  if (c === "식자재") return isFood(t as Tx);
  if (c === "인건비") return cat.includes("인건비");
  return cat === c || cat.includes(c);
}

/** buildHomeKpi 가 기간 요약에서 읽는 값(Summary 의 부분집합). */
export interface HomeKpiSummary {
  sales: number; profit: number; labor: number; food: number; otherExpense: number; fixed: number; fee: number;
}

export interface HomeKpiInput {
  today: string;
  /** [from, to] 기간의 장부·인건비 추정 요약(페이지에서 summarize() 로 넘긴다). */
  summaryOf: (from: string, to: string) => HomeKpiSummary;
  /** 그 달(YYYY-MM)의 POS 월별종합 실매출. 기록이 없으면 null. */
  posMonthNetOf?: (month: string) => number | null;
}

export interface HomeKpiCard {
  key: "yesterday" | "week" | "month";
  label: string; // "어제 실매출" · "이번 주" · "이번 달"
  rangeLabel: string; // "12월 25일 금요일" · "12.21~12.26" · "12.1~12.26"
  sales: number;
  profit: number; // 남은 돈(추정) = 매출 − 나간 돈(인건비 추정·고정비 포함)
  hasSales: boolean;
  comparePct: number | null;
  compareLabel: string; // "전주 대비" · "전월 대비"
  compareSub: string; // "지난주 같은 요일보다" · "전주 같은 기간보다" · "전월 같은 기간보다"
  href: string;
  source: "tx" | "pos";
}

export interface HomeKpiCosts { labor: number; food: number; spend: number }
export interface HomeKpiCostHrefs { labor: string; food: string; spend: string }
export interface HomeKpiResult {
  yesterday: HomeKpiCard;
  week: HomeKpiCard;
  month: HomeKpiCard;
  costs: HomeKpiCosts; // 이번 달 나간 돈: 인건비 · 식자재 · 지출(전체)
  costHrefs: HomeKpiCostHrefs;
  ranges: HomeKpiRanges;
}

/** 홈 「어제 · 이번 주 · 이번 달」 3대 핵심 지표를 계산한다. */
export function buildHomeKpi(i: HomeKpiInput): HomeKpiResult {
  const r = homeKpiRanges(i.today);
  const posOf = (month: string) => i.posMonthNetOf?.(month) ?? null;

  // ── 어제(완결) ──
  const y = i.summaryOf(r.yesterday, r.yesterday);
  const yPrev = i.summaryOf(r.yesterdayPrev, r.yesterdayPrev);

  // ── 이번 주(월~오늘) vs 전주 같은 기간(월~같은 요일) ──
  const w = i.summaryOf(r.weekFrom, r.weekTo);
  const wPrev = i.summaryOf(r.prevWeekFrom, r.prevWeekTo);

  // ── 이번 달(1일~오늘) ──
  const mRaw = i.summaryOf(r.monthFrom, r.monthTo);
  const mCurMonth = r.monthFrom.slice(0, 7), mPrevMonth = r.prevMonthFrom.slice(0, 7);
  const mPos = posOf(mCurMonth);
  const mPosOk = mPos != null && mPos > 0;
  const mSales = mPosOk ? mPos! : mRaw.sales;
  const mProfit = mPosOk ? mSales - (mRaw.sales - mRaw.profit) : mRaw.profit;
  const prevPos = posOf(mPrevMonth);
  let mPrevSales: number; let mCompareSub: string;
  if (mPosOk && prevPos != null && prevPos > 0) {
    // 둘 다 POS 월별종합이 있으면 대시보드 월 KPI 와 같은 기준(월별 합계)으로 비교한다.
    mPrevSales = prevPos; mCompareSub = "전월 월별 합계보다";
  } else {
    mPrevSales = i.summaryOf(r.prevMonthFrom, r.prevMonthTo).sales; mCompareSub = "전월 같은 기간보다";
  }

  const yesterday: HomeKpiCard = {
    key: "yesterday", label: "어제 실매출", rangeLabel: dateLabelKo(r.yesterday),
    sales: y.sales, profit: y.profit, hasSales: y.sales > 0,
    comparePct: pctChange(y.sales, yPrev.sales), compareLabel: "전주 대비", compareSub: "지난주 같은 요일보다",
    href: ledgerHref({ period: "일", date: r.yesterday, filter: "전체" }), source: "tx",
  };
  const week: HomeKpiCard = {
    key: "week", label: "이번 주", rangeLabel: `${mdDot(r.weekFrom)}~${mdDot(r.weekTo)}`,
    sales: w.sales, profit: w.profit, hasSales: w.sales > 0,
    comparePct: pctChange(w.sales, wPrev.sales), compareLabel: "전주 대비", compareSub: "전주 같은 기간보다",
    href: ledgerHref({ period: "주", date: r.weekTo, filter: "전체" }), source: "tx",
  };
  const month: HomeKpiCard = {
    key: "month", label: "이번 달", rangeLabel: `${mdDot(r.monthFrom)}~${mdDot(r.monthTo)}`,
    sales: mSales, profit: mProfit, hasSales: mSales > 0,
    comparePct: pctChange(mSales, mPrevSales), compareLabel: "전월 대비", compareSub: mCompareSub,
    href: ledgerHref({ period: "월", date: r.monthTo, filter: "전체" }), source: mPosOk ? "pos" : "tx",
  };

  const spend = Math.max(0, mSales - mProfit);
  return {
    yesterday, week, month,
    costs: { labor: mRaw.labor, food: mRaw.food, spend },
    costHrefs: {
      labor: ledgerHref({ period: "월", date: i.today, filter: "매입·지출", category: "인건비" }),
      food: ledgerHref({ period: "월", date: i.today, filter: "매입·지출", category: "식자재" }),
      spend: ledgerHref({ period: "월", date: i.today, filter: "매입·지출" }),
    },
    ranges: r,
  };
}
