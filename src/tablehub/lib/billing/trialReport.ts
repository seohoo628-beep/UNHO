// 「30일 무료 체험 성과 리포트」 계산(순수 함수).
// 실제 기록(th_records)에서 센 건수만 쓴다 — 가짜 절감액·하드코딩된 금액은 만들지 않는다.
// · 등록한 영수증·장부(tx) 건수 / 자동 집계한 매출·인건비·고정비 건수 / 빨간펜 경고 건수
// · 작성한 근로계약서·급여명세서 건수 / 만료 임박 서류(보건증·근로계약, 30일 이내·만료 포함) 건수
import { DAY_MS, TRIAL_DAYS, remainingDays } from "./plans";
import { daysInMonth } from "../finance";
import { docAlerts, estimateLaborWithLedger } from "../payroll";
import { buildRedpenFromLedger, monthRange } from "../redpen";
import { STORES } from "../stores";
import type { AnyRecord, Attendance, FixedCost, PosMonth, Shift, Staff, StoreId, StoreSettings, Tx } from "../types";

/** 체험 D-5 이내(25일 차~)부터 전환 안내를 강조한다. */
export const TRIAL_EMPHASIS_DAY = 25;
export const TRIAL_EMPHASIS_DAYS_LEFT = 5;
/** 만료 임박 서류 기준(일). */
export const DOC_EXPIRY_WINDOW_DAYS = 30;

export interface TrialReportMetrics {
  /** 등록한 장부·영수증 건수(거래 tx 전체) */
  ledgerCount: number;
  /** 그중 영수증 사진·영수증 입력으로 등록한 건수 */
  receiptCount: number;
  /** 자동 집계한 매출 기록 건수(매출 tx + POS 월별종합) */
  salesCount: number;
  /** POS 월별 자동 집계 개월 수 */
  posMonthCount: number;
  /** 인건비 자동 집계에 쓰인 근태·근무표 기록 건수 */
  laborCount: number;
  /** 고정비 항목 수 */
  fixedCount: number;
  /** 빨간펜 경고 건수(최근 완료된 달의 기준 초과 항목) */
  redpenCount: number;
  /** 교부 완료한 근로계약서 건수 */
  contractCount: number;
  /** 발행한 급여명세서 건수(직원×귀속월) */
  payslipCount: number;
  /** 만료 임박 서류 건수(보건증·근로계약, 30일 이내·만료 포함) */
  expiringDocs: number;
}

export interface TrialReport {
  /** 체험 며칠째(1~30). 종료됐으면 30 */
  trialDay: number;
  /** 종료까지 남은 일수 */
  daysLeft: number;
  /** D-5 이내(25일 차~) 또는 체험 종료 → 강조 스타일·전환 CTA */
  emphasized: boolean;
  ended: boolean;
  /** 셀 수 있는 기록이 하나라도 있는지 */
  hasRecords: boolean;
  metrics: TrialReportMetrics;
}

export interface TrialReportInput {
  records: readonly AnyRecord[];
  stores: readonly StoreId[];
  today: string; // YYYY-MM-DD (KST)
  trialStartedAt: string; // ISO
  trialEndsAt: string; // ISO
  nowIso: string;
  ended: boolean; // phase === "trial_expired"
}

const EMPTY_METRICS: TrialReportMetrics = {
  ledgerCount: 0, receiptCount: 0, salesCount: 0, posMonthCount: 0, laborCount: 0, fixedCount: 0,
  redpenCount: 0, contractCount: 0, payslipCount: 0, expiringDocs: 0,
};

function storeNameOf(storeId: StoreId, recs: readonly AnyRecord[]): string {
  const st = recs.find((r) => r.kind === "settings" && r.storeId === storeId) as StoreSettings | undefined;
  return st?.storeName?.trim() || STORES.find((s) => s.id === storeId)?.name || String(storeId);
}

/** 빨간펜 진단에 쓸 「가장 최근에 끝난 달」. 그 달에 기록이 없으면 더 이전 달은 보지 않는다. */
function redpenMonthOf(storeId: StoreId, txs: readonly Tx[], posMonths: readonly PosMonth[], today: string): string | null {
  const curMonth = today.slice(0, 7);
  const months = new Set<string>();
  for (const t of txs) if (t.date <= today) months.add(t.date.slice(0, 7));
  for (const p of posMonths) if (p.net > 0 && p.month <= curMonth) months.add(p.month);
  const completed = [...months].filter((m) => m < curMonth).sort().reverse();
  if (completed.length) return completed[0];
  const any = [...months].sort().reverse();
  return any[0] ?? null;
}

function redpenCountOf(recs: readonly AnyRecord[], stores: readonly StoreId[], today: string): number {
  let count = 0;
  for (const storeId of stores) {
    const mine = recs.filter((r) => r.storeId === storeId);
    const txs = mine.filter((r) => r.kind === "tx") as Tx[];
    const fixed = mine.filter((r) => r.kind === "fixed") as FixedCost[];
    const posMonths = mine.filter((r) => r.kind === "posmonth") as PosMonth[];
    const month = redpenMonthOf(storeId, txs, posMonths, today);
    if (!month) continue;
    const staff = mine.filter((r) => r.kind === "staff") as Staff[];
    const attendance = mine.filter((r) => r.kind === "attendance") as Attendance[];
    const shifts = mine.filter((r) => r.kind === "shift") as Shift[];
    const { from, to } = monthRange(month);
    const laborEstimate = estimateLaborWithLedger(txs, storeId, staff, attendance, shifts, from, to, daysInMonth);
    const posNet = posMonths.find((p) => p.month === month)?.net ?? null;
    const d = buildRedpenFromLedger({ storeId, storeName: storeNameOf(storeId, recs), month, txs, fixed, laborEstimate, posNet });
    if (!d.hasData) continue;
    count += d.items.filter((it) => it.level === "red").length;
  }
  return count;
}

/** 체험 기간·등급(D-5 이내 강조)과 실제 기록 기반 성과 건수를 계산한다. */
export function buildTrialReport(i: TrialReportInput): TrialReport {
  const allowed = new Set<string>(i.stores);
  const recs = i.records.filter((r) => allowed.has(r.storeId));

  const daysLeft = remainingDays(i.trialEndsAt, i.nowIso);
  const started = Date.parse(i.trialStartedAt);
  const now = Date.parse(i.nowIso);
  const elapsedDays = Number.isFinite(started) && Number.isFinite(now) ? Math.floor((now - started) / DAY_MS) : 0;
  const trialDay = i.ended ? TRIAL_DAYS : Math.min(TRIAL_DAYS, Math.max(1, elapsedDays + 1));
  const emphasized = i.ended || trialDay >= TRIAL_EMPHASIS_DAY || daysLeft <= TRIAL_EMPHASIS_DAYS_LEFT;

  if (!recs.length) {
    return { trialDay, daysLeft, emphasized, ended: i.ended, hasRecords: false, metrics: { ...EMPTY_METRICS } };
  }

  const txs = recs.filter((r) => r.kind === "tx") as Tx[];
  const posMonths = recs.filter((r) => r.kind === "posmonth" && r.net > 0) as PosMonth[];
  const staff = recs.filter((r) => r.kind === "staff") as Staff[];

  const ledgerCount = txs.length;
  const receiptCount = txs.filter((t) => !!t.photo || (t.memo ?? "").includes("영수증")).length;
  const salesCount = txs.filter((t) => t.type === "매출").length + posMonths.length;
  const posMonthCount = posMonths.length;
  const laborCount = recs.filter((r) => r.kind === "attendance" || r.kind === "shift").length;
  const fixedCount = recs.filter((r) => r.kind === "fixed").length;
  const contractCount = staff.filter((s) => !!s.contractIssuedAt).length;
  const payslipCount = staff.reduce((a, s) => a + Object.keys(s.payslips ?? {}).length, 0);
  const expiringDocs = docAlerts(staff, i.today, DOC_EXPIRY_WINDOW_DAYS).length;
  const redpenCount = redpenCountOf(recs, i.stores, i.today);

  const metrics: TrialReportMetrics = {
    ledgerCount, receiptCount, salesCount, posMonthCount, laborCount, fixedCount,
    redpenCount, contractCount, payslipCount, expiringDocs,
  };
  const hasRecords = ledgerCount + salesCount + laborCount + fixedCount + contractCount + payslipCount + expiringDocs > 0;
  return { trialDay, daysLeft, emphasized, ended: i.ended, hasRecords, metrics };
}
