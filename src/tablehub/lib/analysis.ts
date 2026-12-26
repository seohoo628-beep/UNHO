// 매출 분석(/tablehub/analysis) 탭 선택·스마트 기본 탭·빈 상태 안내를 정하는 순수 함수.
import type { PosMonth, StoreId, Tx } from "./types";

export type AnalysisTab = "요일·시간대" | "시간대별" | "월별 종합(POS)" | "메뉴별 판매량" | "현금 시재";
export const ANALYSIS_TABS: readonly AnalysisTab[] = ["요일·시간대", "시간대별", "월별 종합(POS)", "메뉴별 판매량", "현금 시재"];
// 화면에 보여 주는 탭 이름(사장님 말). 내부 값(ANALYSIS_POS_TAB 등)과 주소(?tab=posmonth)는 그대로 두고 표시만 바꾼다.
export const ANALYSIS_TAB_LABEL: Record<AnalysisTab, string> = {
  "요일·시간대": "요일·시간대",
  "시간대별": "시간대별",
  "월별 종합(POS)": "이번 달 마감",
  "메뉴별 판매량": "메뉴별 판매량",
  "현금 시재": "현금 시재",
};
export const ANALYSIS_DEFAULT_TAB: AnalysisTab = "요일·시간대";
export const ANALYSIS_HOURLY_TAB: AnalysisTab = "시간대별";
export const ANALYSIS_POS_TAB: AnalysisTab = "월별 종합(POS)";
export const ANALYSIS_MENU_TAB: AnalysisTab = "메뉴별 판매량";
export const ANALYSIS_CASH_TAB: AnalysisTab = "현금 시재";

/** 이 기간의 요일·시간대 평균을 낼 만큼 일별 매출(tx) 기록이 있는지 보는 기준. 이보다 적으면 비어 있다고 본다. */
export const ANALYSIS_POS_MIN_DAILY_DAYS = 5;

/** 쿼리 ?tab= 값 → 탭. 모르는 값이면 null(쿼리가 없는 것과 같게 본다). */
export function analysisTabFromQuery(q: string | null | undefined): AnalysisTab | null {
  const s = String(q ?? "").trim().toLowerCase();
  if (!s) return null;
  if (s === "posmonth" || s === "monthly" || s === "pos" || s === "month" || s === "월별종합" || s === "월별종합(pos)") return ANALYSIS_POS_TAB;
  if (s === "dow" || s === "weekday" || s === "dowhour" || s === "hour" || s === "time" || s === "요일시간대" || s === "요일·시간대") return ANALYSIS_DEFAULT_TAB;
  if (s === "hourly" || s === "poshourly" || s === "hour-sales" || s === "hoursales" || s === "timeband" || s === "시간대" || s === "시간대별" || s === "시간대별 매출" || s === "시간대별매출") return ANALYSIS_HOURLY_TAB;
  if (s === "menu" || s === "menus" || s === "menusale" || s === "menusales" || s === "menu-sales" || s === "메뉴" || s === "메뉴별" || s === "메뉴별판매" || s === "메뉴별판매량" || s === "메뉴별 판매량") return ANALYSIS_MENU_TAB;
  if (s === "cash" || s === "cashcount" || s === "현금시재") return ANALYSIS_CASH_TAB;
  return null;
}

/** 기간(from~to) 안에 매출 기록(tx)이 있는 날의 수(날짜만 셈). */
export function dailySalesDayCount(txs: readonly Tx[], storeIds: readonly StoreId[], from: string, to: string): number {
  const days = new Set<string>();
  for (const t of txs) if (t.type === "매출" && storeIds.includes(t.storeId) && t.date >= from && t.date <= to) days.add(t.date);
  return days.size;
}

/** 매장 범위에 POS 월별 종합(posmonth) 기록이 있는지. */
export function hasPosMonthRecord(records: readonly PosMonth[], storeIds: readonly StoreId[]): boolean {
  return records.some((r) => storeIds.includes(r.storeId) && r.net > 0);
}

export interface AnalysisPosState {
  hasPosMonth: boolean; // 매장 범위에 posmonth 가 있다
  dailyDays: number; // 기간 안 일별 매출(tx) 기록 날 수
  sparseDaily: boolean; // posmonth 는 있는데 일별 tx 가 5일 미만 → 요일·시간대 평균이 비어 있음
}

/** 매출 분석의 스마트 기본 탭·안내 배너 판단. */
export function analysisPosState(p: {
  posMonths: readonly PosMonth[];
  txs: readonly Tx[];
  storeIds: readonly StoreId[];
  from: string;
  to: string;
}): AnalysisPosState {
  const hasPosMonth = hasPosMonthRecord(p.posMonths, p.storeIds);
  const dailyDays = dailySalesDayCount(p.txs, p.storeIds, p.from, p.to);
  return { hasPosMonth, dailyDays, sparseDaily: hasPosMonth && dailyDays < ANALYSIS_POS_MIN_DAILY_DAYS };
}

/**
 * /tablehub/analysis 첫 진입의 기본 탭.
 *  · ?tab= 쿼리가 있으면 그 탭(명시적으로 누르면 그대로 이동)
 *  · 쿼리가 없고 posmonth 가 있으며 기간 내 일별 매출(tx) 날이 5일 미만이면 「월별 종합(POS)」
 *  · 그 밖에는 「요일·시간대」
 */
export function initialAnalysisTab(
  query: string | null | undefined,
  p: { posMonths: readonly PosMonth[]; txs: readonly Tx[]; storeIds: readonly StoreId[]; from: string; to: string },
): AnalysisTab {
  const fromQuery = analysisTabFromQuery(query);
  if (fromQuery) return fromQuery;
  return analysisPosState(p).sparseDaily ? ANALYSIS_POS_TAB : ANALYSIS_DEFAULT_TAB;
}

/**
 * POS 엑셀 업로더·월별 종합(POS) 패널이 처음 고르는 매장.
 *  · 특정 매장을 보고 있으면 그 매장
 *  · 「전체 매장」이면 posmonth 기록이 있는 첫 매장(없으면 첫 매장) — 전체 매장으로 들어와도 빈 화면이 아니라 데이터가 보이게
 */
export function defaultPosStore(
  scope: string,
  stores: readonly StoreId[],
  storeIds: readonly StoreId[],
  posMonths: readonly PosMonth[],
): StoreId {
  if (scope !== "all" && (storeIds as readonly string[]).includes(scope)) return scope as StoreId;
  const withPos = posMonths.find((r) => storeIds.includes(r.storeId) && r.net > 0);
  if (withPos) return withPos.storeId;
  return storeIds[0] ?? stores[0] ?? "daewoon";
}
