// 요금제 카드(표시 전용). 앱(네이티브)에서는 billingUiPolicy 로 통째로 숨긴다 — 가격·결제 유도 문구가 DOM 에도 남지 않는다.
import React from "react";
import { billingUiPolicy, featuresFor, priceTextFor, checkoutCtaFor } from "../lib/billing/nativeGuard";
import type { PlanInfo } from "../lib/billing/plans";

export interface PlanCardProps {
  plan: PlanInfo;
  native: boolean;
  recommended?: boolean;
  /** 버튼 문구(웹에서만). 없으면 기본 "카드 등록하고 구독 시작" */
  ctaLabel?: string | null;
  ctaDisabled?: boolean;
  ctaBusy?: boolean;
  onCta?: () => void;
}

export function PlanCard({ plan, native, recommended, ctaLabel, ctaDisabled, ctaBusy, onCta }: PlanCardProps) {
  const policy = billingUiPolicy(native);
  if (!policy.showPlanCards) return null;
  const price = priceTextFor(plan, native);
  const cta = policy.showCheckout && ctaLabel !== "" ? ctaLabel ?? checkoutCtaFor(native) : null;
  return (
    <div className={`th-card th-plan${recommended ? " rec" : ""}`} data-plan={plan.id}>
      <div className="th-plan-top">
        <div>
          <div className="th-eyebrow">{recommended ? "RECOMMENDED" : "FREE TRIAL"}</div>
          <h2>{plan.name}</h2>
        </div>
        {recommended && <span className="th-tag dark">추천</span>}
      </div>
      {price && (
        <div className="th-plan-price">
          {price.replace(/ \/ .*$/, "")}
          {plan.period && plan.priceKrw > 0 && <small> / {plan.period}</small>}
        </div>
      )}
      <p className="th-plan-sum">{plan.summary}</p>
      <ul className="th-plan-feats">
        {featuresFor(plan, native).map((f) => <li key={f}>{f}</li>)}
      </ul>
      {cta && (
        <button type="button" className="th-btn gold th-plan-cta" disabled={ctaDisabled || ctaBusy} onClick={onCta}>
          {ctaBusy ? "여는 중…" : cta}
        </button>
      )}
    </div>
  );
}
