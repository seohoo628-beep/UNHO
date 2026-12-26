"use client";

// 「30일 무료 체험 성과 리포트」 전환 카드 — 보여 주기만 하는 컴포넌트.
// · 숫자는 buildTrialReport 가 실제 기록에서 센 건수만 받는다(가짜 절감액·하드코딩 금액 없음).
// · D-5 이내(25일 차~) 또는 체험 종료일 때 강조 스타일 + 「월 19,900원 구독 계속하기」 CTA.
// · Apple/Google 네이티브 웹뷰(native)에서는 결제 유도·가격 문구를 그리지 않는다(billingUiPolicy).
import React from "react";
import Link from "next/link";
import { billingUiPolicy } from "../lib/billing/nativeGuard";
import { formatKrw, MONTHLY_PRICE_KRW } from "../lib/billing/plans";
import { TRIAL_EMPHASIS_DAY, TRIAL_EMPHASIS_DAYS_LEFT, type TrialReport } from "../lib/billing/trialReport";

export interface TrialReportCardProps {
  report: TrialReport;
  /** 네이티브 앱 래퍼(x-tablehub-native / Capacitor UA) 안인지 */
  native: boolean;
  /** 구독 시작(카드 등록)을 바로 여는 버튼. 없으면 continueHref 링크로 보여 준다. */
  onContinue?: () => void;
  continueHref?: string;
  continueDisabled?: boolean;
}

const n = (v: number) => v.toLocaleString("ko-KR");

export function TrialReportCard({ report, native, onContinue, continueHref, continueDisabled }: TrialReportCardProps) {
  const policy = billingUiPolicy(native);
  const m = report.metrics;
  const badge = report.ended ? "체험 종료" : `체험 ${report.trialDay}일 차 · D-${report.daysLeft}`;
  const title = report.ended
    ? "무료 체험이 끝났습니다"
    : report.emphasized
      ? `무료 체험 D-${report.daysLeft} · 지금까지의 기록`
      : "지금까지 이만큼 기록됐어요";
  const ctaText = policy.showCheckout ? `월 ${formatKrw(MONTHLY_PRICE_KRW)} 구독 계속하기` : null;

  return (
    <section className={`th-card th-trial${report.emphasized ? " emphasis" : ""}`} aria-label="30일 무료 체험 성과 리포트" data-emphasis={report.emphasized ? "1" : "0"}>
      <div className="th-trial-top">
        <span className="th-eyebrow">30일 성과 리포트</span>
        <span className={`th-tag ${report.ended ? "warn" : report.emphasized ? "bad" : ""}`}>{badge}</span>
      </div>
      <h2>{title}</h2>
      <p className="th-trial-lead">체험 기간 동안 테이블허브에 실제로 쌓인 기록만 셌습니다.</p>

      {!report.hasRecords ? (
        <div className="th-empty">아직 쌓인 기록이 없습니다. 영수증 1장만 찍어도 여기에 바로 쌓입니다.</div>
      ) : (
        <dl className="th-trial-grid">
          <div className="wide">
            <dt>등록한 영수증·장부</dt>
            <dd><b>{n(m.ledgerCount)}</b>건<small>영수증 사진 {n(m.receiptCount)}건</small></dd>
          </div>
          <div className="wide">
            <dt>자동 집계</dt>
            <dd><b>{n(m.salesCount)}</b>건 매출 · <b>{n(m.laborCount)}</b>건 인건비 · <b>{n(m.fixedCount)}</b>건 고정비</dd>
          </div>
          <div>
            <dt>빨간펜 경고</dt>
            <dd><b>{n(m.redpenCount)}</b>건</dd>
          </div>
          <div>
            <dt>만료 임박 서류</dt>
            <dd><b>{n(m.expiringDocs)}</b>건</dd>
          </div>
          <div className="wide">
            <dt>작성한 서류</dt>
            <dd>근로계약서 <b>{n(m.contractCount)}</b>건 · 급여명세서 <b>{n(m.payslipCount)}</b>건</dd>
          </div>
        </dl>
      )}

      {report.emphasized && policy.showCheckout && ctaText && (
        <div className="th-trial-cta">
          {continueHref ? (
            <Link className="th-btn pri th-trial-ctabtn" href={continueHref}>{ctaText}</Link>
          ) : (
            <button type="button" className="th-btn pri th-trial-ctabtn" onClick={onContinue} disabled={continueDisabled}>{ctaText}</button>
          )}
          <span className="th-small th-muted">
            {report.ended ? "카드를 등록하면 바로 이어서 쓸 수 있습니다." : "체험이 끝나기 전에 카드를 등록하면 끊김 없이 이어서 쓸 수 있습니다."}
          </span>
        </div>
      )}
      {report.emphasized && !policy.showCheckout && policy.showManageNotice && (
        <div className="th-managenote">
          <b>구독 상태는 웹 계정에서 관리됩니다.</b>
          <span>앱은 로그인과 매장 운영 기능만 제공합니다.</span>
        </div>
      )}
      {!report.emphasized && (
        <p className="th-small th-muted th-trial-note">체험 {TRIAL_EMPHASIS_DAY}일 차(D-{TRIAL_EMPHASIS_DAYS_LEFT} 이내)부터 구독 안내가 여기에 표시됩니다.</p>
      )}
    </section>
  );
}
