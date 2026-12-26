// 「새는 돈 3초 빨간펜 진단서」 계산(순수 함수).
// 한 달 장부에서 매출 대비 비중이 기준선을 넘은 항목(빨간펜)과 월 누수 추정 금액,
// 상위 3개 누수 포인트·1줄 실행 처방을 만든다.
// · 모든 숫자는 장부(tx)·고정비(fixed)·인건비 추정·POS 월별 실매출에서만 계산한다.
// · 계산할 수 없으면(매출 0·지출 기록 없음) 추정하지 않고 「계산 불가」로 둔다.
// · 기준선은 외식업 참고 범위(가설)이며 확정된 업계 기준이 아니다.

import { daysInMonth, isFixedLikeExpense, isNonOperatingTx, summarize } from "./finance";
import { withPosSales } from "./posMonth";
import type { FixedCost, StoreId, Tx } from "./types";

export type RedpenKey = "labor" | "food" | "marketing" | "rent" | "profit";
export type RedpenLevel = "red" | "ok" | "na";

export interface RedpenRule {
  key: Exclude<RedpenKey, "profit">;
  label: string;
  benchmarkPct: number; // 기준선(%)
  basis: string; // 기준선 근거 한 줄
  action: string; // 기준을 넘었을 때 1줄 실행 처방
}

// 기준선(가설): 인건비 30%↑·임대 10%↑ = 빨간펜(진단서 스펙 §3), 식자재는 외식업 통상 원가율 30~35%의 상한,
// 마케팅·플랫폼은 권장 투자율 5~7%의 상한.
export const REDPEN_RULES: readonly RedpenRule[] = [
  {
    key: "labor", label: "인건비", benchmarkPct: 30,
    basis: "외식업 참고 상한 30%",
    action: "매출 낮은 요일 근무 시간부터 급여표에서 줄여 보세요.",
  },
  {
    key: "food", label: "식자재", benchmarkPct: 35,
    basis: "외식업 통상 원가율 30~35%의 상한",
    action: "지출 큰 거래처 세 곳에 견적을 받아 단가를 비교하세요.",
  },
  {
    key: "marketing", label: "마케팅·플랫폼", benchmarkPct: 7,
    basis: "권장 마케팅 투자율 5~7%의 상한",
    action: "효과 없는 광고·플랫폼 지출부터 끄거나 줄여 보세요.",
  },
  {
    key: "rent", label: "임대·관리비", benchmarkPct: 10,
    basis: "외식업 참고 상한 10%",
    action: "안 쓰는 렌탈·방역 항목은 관리비 명세서에서 해지하세요.",
  },
];

export const REDPEN_PROFIT_RULE = {
  key: "profit" as const,
  label: "영업이익률",
  benchmarkPct: 0, // 이보다 낮으면(적자) 빨간펜
  basis: "기준 0% (적자)",
  action: "이번 주에는 인건비·식자재 중 한 항목만 골라 다음 달 목표를 정해 보세요.",
};

export interface RedpenAmounts {
  sales: number; // 매출
  labor: number; // 인건비(장부 + 추정)
  food: number; // 식자재·주류
  marketing: number; // 마케팅·플랫폼(+배달 수수료)
  rent: number; // 임대·관리비
  profit: number; // 영업이익
  expenseTotal?: number; // 영업 비용 합계(기록 유무 판단용). 없으면 profit 로 역산
}

export interface RedpenItem {
  key: RedpenKey;
  label: string;
  amount: number; // 이번 달 금액(원)
  ratioPct: number; // 매출 대비 비중(%, 소수 1자리)
  benchmarkPct: number; // 기준선(%)
  gapPct: number; // 비중 − 기준선 (%p, 소수 1자리)
  level: RedpenLevel;
  leak: number; // 기준선을 넘어 더 나간 금액(원). 영업이익률 항목은 0
  action: string; // 1줄 실행 처방
  basis: string;
  sentence: string; // 화면용 한 줄 요약
}

export interface RedpenDiagnostic {
  storeName: string;
  month: string; // YYYY-MM
  periodLabel: string; // "2026년 11월"
  sales: number;
  profit: number;
  profitRate: number;
  expenseTotal: number;
  items: RedpenItem[]; // 인건비·식자재·마케팅·임대·영업이익률 순
  reds: RedpenItem[]; // 빨간펜 그은 비용 항목 (누수 큰 순)
  top3: RedpenItem[]; // 상위 3개 누수 포인트
  rest: RedpenItem[]; // top3 에 들지 않은 나머지(진단 순서 그대로)
  totalLeak: number; // 확인된 샐 수 있는 돈 = 빨간펜 비용 항목의 초과 금액 합
  hasData: boolean;
  naReason: string | null;
}

const pct1 = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** "2026-11" → "2026년 11월" */
export function monthLabelKo(month: string): string {
  return `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월`;
}

/** "YYYY-MM-DD" → 그 전 달 "YYYY-MM" */
export function prevMonthOf(date: string): string {
  const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7));
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/** 월의 첫날과 마지막 날. */
export function monthRange(month: string): { from: string; to: string } {
  return { from: `${month}-01`, to: `${month}-${String(daysInMonth(month)).padStart(2, "0")}` };
}

/**
 * 금액만으로 빨간펜 진단서를 만든다.
 * 기준선을 넘은 비용 항목(인건비·식자재·마케팅·임대)에 빨간펜을 긋고,
 * 초과 금액 = 금액 − 매출 × 기준선% 를 월 누수 추정으로 계산한다.
 * 영업이익률은 0% 미만(적자)이면 빨간펜으로 표시만 하고 누수 합에는 넣지 않는다(비용 초과와 이중 계산 방지).
 */
export function diagnoseRedpen(args: { storeName: string; month: string; amounts: RedpenAmounts }): RedpenDiagnostic {
  const { storeName, month, amounts } = args;
  const sales = amounts.sales;
  const expenseTotal = amounts.expenseTotal ?? sales - amounts.profit;
  const hasData = sales > 0 && expenseTotal > 0;
  const naReason = hasData ? null : sales <= 0 ? "이 달 매출 기록이 없어 계산할 수 없습니다." : "이 달 지출 기록이 없어 계산할 수 없습니다.";

  const costItems: RedpenItem[] = REDPEN_RULES.map((r) => {
    const amount = r.key === "labor" ? amounts.labor : r.key === "food" ? amounts.food : r.key === "marketing" ? amounts.marketing : amounts.rent;
    if (!hasData) {
      return { key: r.key, label: r.label, amount, ratioPct: 0, benchmarkPct: r.benchmarkPct, gapPct: 0, level: "na", leak: 0, action: r.action, basis: r.basis, sentence: `${r.label} 계산 불가` };
    }
    const ratioPct = pct1(amount, sales);
    const level: RedpenLevel = ratioPct >= r.benchmarkPct ? "red" : "ok";
    const gapPct = round1(ratioPct - r.benchmarkPct);
    const leak = level === "red" ? Math.max(0, Math.round(amount - (sales * r.benchmarkPct) / 100)) : 0;
    const sentence = level === "red"
      ? `${r.label} ${ratioPct}% · 기준 ${r.benchmarkPct}%보다 ${gapPct}%p 높음`
      : `${r.label} ${ratioPct}% · 기준 ${r.benchmarkPct}% 이내`;
    return { key: r.key, label: r.label, amount, ratioPct, benchmarkPct: r.benchmarkPct, gapPct, level, leak, action: r.action, basis: r.basis, sentence };
  });

  const profitRate = hasData ? pct1(amounts.profit, sales) : 0;
  const profitRed = hasData && profitRate < REDPEN_PROFIT_RULE.benchmarkPct;
  const profitItem: RedpenItem = {
    key: "profit", label: REDPEN_PROFIT_RULE.label, amount: amounts.profit, ratioPct: profitRate,
    benchmarkPct: REDPEN_PROFIT_RULE.benchmarkPct, gapPct: hasData ? round1(profitRate - REDPEN_PROFIT_RULE.benchmarkPct) : 0,
    level: !hasData ? "na" : profitRed ? "red" : "ok", leak: 0,
    action: REDPEN_PROFIT_RULE.action, basis: REDPEN_PROFIT_RULE.basis,
    sentence: !hasData ? "영업이익률 계산 불가" : profitRed ? `영업이익률 ${profitRate}% · 적자` : `영업이익률 ${profitRate}% · 기준 0% 이상`,
  };

  const items = [...costItems, profitItem];
  const reds = costItems.filter((i) => i.level === "red").sort((a, b) => b.leak - a.leak || b.gapPct - a.gapPct || a.label.localeCompare(b.label));
  const top3 = reds.filter((i) => i.leak > 0).slice(0, 3);
  const topKeys = new Set(top3.map((i) => i.key));
  const rest = items.filter((i) => !topKeys.has(i.key));
  const totalLeak = costItems.reduce((a, i) => a + i.leak, 0);

  return {
    storeName, month, periodLabel: monthLabelKo(month), sales, profit: amounts.profit, profitRate,
    expenseTotal, items, reds, top3, rest, totalLeak, hasData, naReason,
  };
}

const MARKETING_RE = /(마케팅|플랫폼|광고)/;
const RENT_RE = /(임대|월세|관리비)/;

export interface RedpenLedgerInput {
  storeId: StoreId;
  storeName: string;
  month: string; // YYYY-MM
  txs: readonly Tx[];
  fixed: readonly FixedCost[];
  laborEstimate?: { amount: number; estimated: boolean }; // estimateLaborWithLedger 결과
  posNet?: number | null; // POS 월별 실매출. 있으면 매출로 쓴다(장부 매출과 이중 합산하지 않음)
}

/**
 * 테이블허브 장부(매출·지출 tx, 고정비, 인건비 추정, POS 월별 실매출)에서 한 달 빨간펜 진단서를 만든다.
 * 손익·인건비·식자재는 summarize() 와 같은 규칙을 쓰고, 마케팅·플랫폼과 임대·관리비만 분류로 따로 더한다.
 */
export function buildRedpenFromLedger(p: RedpenLedgerInput): RedpenDiagnostic {
  const { from, to } = monthRange(p.month);
  const txs = p.txs as Tx[];
  let sum = summarize({
    txs, fixed: p.fixed as FixedCost[], from, to, storeIds: [p.storeId],
    laborByStore: p.laborEstimate ? { [p.storeId]: p.laborEstimate } : undefined,
  });
  if (p.posNet && p.posNet > 0) sum = withPosSales(sum, p.posNet);

  const inRange = p.txs.filter((t) => t.storeId === p.storeId && t.date >= from && t.date <= to && t.type !== "매출" && !isNonOperatingTx(t));
  // 마케팅·플랫폼: 분류가 마케팅/플랫폼인 지출 + 배달 수수료
  const marketing = inRange.filter((t) => MARKETING_RE.test(t.category || "")).reduce((a, t) => a + t.amount, 0) + sum.fee;
  // 임대·관리비: 장부의 임대료/관리비 지출 + (같은 달 고정비성 지출이 없으면) 고정비 월액
  const rentTx = inRange.filter((t) => RENT_RE.test(t.category || "")).reduce((a, t) => a + t.amount, 0);
  const ledgerFixed = p.txs.some((t) => t.storeId === p.storeId && t.date.slice(0, 7) === p.month && isFixedLikeExpense(t));
  const rentFixed = ledgerFixed ? 0 : p.fixed.filter((f) => f.storeId === p.storeId && (RENT_RE.test(f.category || "") || RENT_RE.test(f.name || ""))).reduce((a, f) => a + f.monthly, 0);

  return diagnoseRedpen({
    storeName: p.storeName, month: p.month,
    amounts: { sales: sum.sales, labor: sum.labor, food: sum.food, marketing, rent: rentTx + rentFixed, profit: sum.profit, expenseTotal: sum.sales - sum.profit },
  });
}

export const formatWon = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;

/** 카톡 등에 붙여 넣을 빨간펜 진단서 요약 문구. */
export function redpenText(d: RedpenDiagnostic): string {
  const lines: string[] = [`[지난달 빨간펜 진단서] ${d.storeName} · ${d.periodLabel}`];
  if (!d.hasData) {
    lines.push(d.naReason ?? "이 달은 계산할 수 없습니다.");
    return lines.join("\n");
  }
  lines.push(`확인된 샐 수 있는 돈: 월 ${formatWon(d.totalLeak)}`);
  d.top3.forEach((it, i) => {
    lines.push(`${i + 1}. ${it.sentence} — 월 ${formatWon(it.leak)} 초과`);
    lines.push(`   처방: ${it.action}`);
  });
  const rest = d.rest.map((it) => it.sentence).join(" · ");
  if (rest) lines.push(`나머지: ${rest}`);
  lines.push(`원본: 장부 ${d.month} · 테이블허브`);
  return lines.join("\n");
}
