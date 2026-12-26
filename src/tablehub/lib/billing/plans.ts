// 테이블허브 요금제·날짜 계산(순수 함수). 2026-12-26 대표님 확정: 베타 30일 무료 체험 → 매장당 월 19,900원.
import type { PlanId } from "./types";

export const TRIAL_DAYS = 30;
/** 월 정기결제 금액(원). 매장 1곳 기준, 부가세 포함. */
export const MONTHLY_PRICE_KRW = 19900;
/**
 * 공시 빌링 수수료율(카드 빌링 3.23%, **VAT 별도** — 포트원 V2 + 토스페이먼츠 신모듈 채널).
 * 19,900원 기준: 수수료 642.8원 + 수수료 부가세 64.3원 = 707.1원 → 실질 실수령 약 19,193원.
 * (부가세를 빼고 계산한 값은 쓰지 않는다.)
 */
export const BILLING_FEE_RATE = 0.0323;
export const BILLING_FEE_VAT_RATE = 0.1;
/** 월 19,900원 구독 1건의 실질 실수령액(원) — 표시·주석 기준값 */
export const MONTHLY_NET_PROCEEDS_KRW = estimateNetProceeds(MONTHLY_PRICE_KRW);
export const DAY_MS = 86400000;

/** 결제 금액(부가세 포함)에서 빌링 수수료(3.23%)와 그 부가세(10%)를 뗀 실수령액. */
export function estimateNetProceeds(grossKrw: number, feeRate = BILLING_FEE_RATE): number {
  const fee = grossKrw * feeRate;
  return Math.round(grossKrw - fee * (1 + BILLING_FEE_VAT_RATE));
}

export interface PlanInfo {
  id: PlanId;
  name: string;
  /** 월 요금(원). 체험은 0 */
  priceKrw: number;
  /** 표시용 기간 문구 */
  period: string;
  /** 짧은 설명 */
  summary: string;
  features: string[];
}

export const PLANS: Record<PlanId, PlanInfo> = {
  trial: {
    id: "trial",
    name: "무료 체험",
    priceKrw: 0,
    period: "30일",
    summary: "가입 후 30일 동안 모든 기능을 무료로 써 봅니다. 체험 기간에는 결제되지 않습니다.",
    features: ["가입 즉시 30일 무료", "카드 등록 없이 시작", "체험 중 해지해도 비용 없음"],
  },
  monthly_19900: {
    id: "monthly_19900",
    name: "매장 플랜",
    priceKrw: MONTHLY_PRICE_KRW,
    period: "월",
    summary: "매장 1곳 기준 월 19,900원. 카드 자동결제로 매달 같은 날 결제되고, 언제든 해지할 수 있습니다.",
    features: ["장부·영수증 사진 인식·매출 분석", "손익·고정비·식자재 원가", "근태·급여·예약·체크리스트·포스 연동", "다음 결제일 전 해지 시 위약금 0원"],
  },
};

export function formatKrw(n: number): string {
  return `${Math.round(n).toLocaleString("ko-KR")}원`;
}

/** 가격 표시 문구. 예: "19,900원 / 월" */
export function priceLabelOf(plan: PlanInfo): string {
  if (plan.priceKrw === 0) return "무료";
  return `${formatKrw(plan.priceKrw)} / ${plan.period}`;
}

export function toMs(iso: string | null | undefined): number {
  if (!iso) return NaN;
  return Date.parse(iso);
}

export function addDaysIso(iso: string, days: number): string {
  return new Date(toMs(iso) + days * DAY_MS).toISOString();
}

/** 달력 기준으로 n개월 뒤(같은 시각). 1월 31일 + 1개월처럼 없는 날짜는 그 달 마지막 날로 맞춘다. */
export function addMonthsIso(iso: string, months: number): string {
  const d = new Date(iso);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const day = d.getUTCDate();
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(day, lastDay), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds())).toISOString();
}

/** 체험 종료 시각 = 시작 + 30일 */
export function trialEndsAt(startIso: string): string {
  return addDaysIso(startIso, TRIAL_DAYS);
}

/** 종료까지 남은 일수(올림, 최소 0). 예: 29일 3시간 남음 → 30 */
export function remainingDays(untilIso: string | null | undefined, nowIso: string): number {
  const end = toMs(untilIso);
  const now = toMs(nowIso);
  if (!Number.isFinite(end) || !Number.isFinite(now)) return 0;
  const diff = end - now;
  if (diff <= 0) return 0;
  return Math.ceil(diff / DAY_MS);
}

/** 'YYYY.MM.DD' 표시(Asia/Seoul). */
export function formatKstDate(iso: string | null | undefined): string {
  const t = toMs(iso);
  if (!Number.isFinite(t)) return "—";
  const parts = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(t));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}.${get("month")}.${get("day")}`;
}

/** 'YYYY년 M월 D일(요일)' 표시(Asia/Seoul). */
export function formatKstDateLong(iso: string | null | undefined): string {
  const t = toMs(iso);
  if (!Number.isFinite(t)) return "—";
  return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", weekday: "short" }).format(new Date(t));
}
