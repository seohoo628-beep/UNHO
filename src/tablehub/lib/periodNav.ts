// 장부 「돈 들어온 것·나간 것」 기간 탐색기(이전/다음 화살표 · 날짜·월·연도 바로 선택) — 순수 함수.
// 기간 기준일(anchor, YYYY-MM-DD)을 옮기면 기존 periodRange(period, anchor) 가 from·to 를 그대로 다시 계산해
// 목록 필터·합계·POS 월별 실매출이 함께 움직인다.
import { addDays, periodRange, type Period } from "./finance";

/** 기간 탐색기가 고를 수 있는 첫 날. 월·연도 선택 목록도 이 해 1월부터 시작한다. */
export const PERIOD_NAV_MIN_DATE = "2025-01-01";
export const PERIOD_NAV_MIN_YEAR = 2025;

const pad = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM" 달을 n개월 옮긴다. */
export function shiftMonthKey(month: string, n: number): string {
  const [y, m] = month.slice(0, 7).split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

/**
 * 기간 단위로 기준일(anchor, YYYY-MM-DD)을 dir(-1 이전 · +1 다음)만큼 옮긴다.
 * 일 → ±1일 · 주 → ±7일 · 월 → 그 달 1일 · 년 → 그 해 1월 1일.
 */
export function shiftAnchor(period: Period, anchor: string, dir: -1 | 1): string {
  if (period === "일") return addDays(anchor, dir);
  if (period === "주") return addDays(anchor, dir * 7);
  if (period === "월") return `${shiftMonthKey(anchor, dir)}-01`;
  return `${Number(anchor.slice(0, 4)) + dir}-01-01`;
}

export interface PeriodNavAvailability {
  /** 2025년 1월 이전으로 가지 않는다. */
  canPrev: boolean;
  /** 오늘 이후의 기간으로 가지 않는다. */
  canNext: boolean;
}

/** 이전/다음 화살표를 켤 수 있는지. 다음은 옮긴 기간의 시작일이 오늘을 넘으면 막는다(미래 월·년 비활성). */
export function navAvailability(period: Period, anchor: string, today: string): PeriodNavAvailability {
  const prev = periodRange(period, shiftAnchor(period, anchor, -1));
  const next = periodRange(period, shiftAnchor(period, anchor, 1));
  return { canPrev: prev.from >= PERIOD_NAV_MIN_DATE, canNext: next.from <= today };
}

/** 지금 보고 있는 기간이 오늘이 속한 기간인지 — 아니면 「이번 달」·「올해」·「오늘」 바로가기를 보여 준다. */
export function isCurrentPeriod(period: Period, anchor: string, today: string): boolean {
  const cur = periodRange(period, anchor);
  const now = periodRange(period, today);
  return cur.from === now.from && cur.to === now.to;
}

/** 오늘로 돌아가는 바로가기 이름. */
export function currentPeriodLabel(period: Period): string {
  return period === "일" ? "오늘" : period === "주" ? "이번 주" : period === "월" ? "이번 달" : "올해";
}

export interface PeriodOption {
  value: string;
  label: string; // "2026년 12월" · "2026년"
}

/**
 * 월 선택 목록(최신 달이 맨 위) — 2025년 1월 ~ 오늘 달.
 * 주소로 들어온 기준일이 그보다 앞이면 그 달까지 목록에 넣어 선택값이 비지 않게 한다.
 */
export function monthOptions(today: string, anchor?: string): PeriodOption[] {
  const nowMonth = today.slice(0, 7);
  const floor = `${PERIOD_NAV_MIN_YEAR}-01`;
  const anchorMonth = anchor && /^\d{4}-\d{2}/.test(anchor) ? anchor.slice(0, 7) : nowMonth;
  const stop = anchorMonth < floor ? anchorMonth : floor;
  const out: PeriodOption[] = [];
  for (let m = nowMonth; m >= stop; m = shiftMonthKey(m, -1)) {
    out.push({ value: m, label: `${m.slice(0, 4)}년 ${Number(m.slice(5, 7))}월` });
  }
  return out;
}

/** 연도 선택 목록(올해가 맨 위) — 2025년 ~ 올해. 기준일이 그보다 앞이면 그 해까지 넣는다. */
export function yearOptions(today: string, anchor?: string): PeriodOption[] {
  const nowYear = Number(today.slice(0, 4));
  const anchorYear = anchor ? Number(anchor.slice(0, 4)) : nowYear;
  const stop = anchorYear && anchorYear < PERIOD_NAV_MIN_YEAR ? anchorYear : PERIOD_NAV_MIN_YEAR;
  const out: PeriodOption[] = [];
  for (let y = nowYear; y >= stop; y--) out.push({ value: String(y), label: `${y}년` });
  return out;
}
