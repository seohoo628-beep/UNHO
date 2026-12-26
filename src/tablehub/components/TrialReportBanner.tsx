"use client";

// 대시보드 상단 「체험 계정 배너」 — 로그인한 계정의 구독 상태를 읽어,
// 무료 체험이 D-5 이내(25일 차~)거나 끝났을 때만 30일 성과 리포트 카드를 강조해 보여 준다.
// CTA(「월 19,900원 구독 계속하기」)는 /tablehub/billing 으로 연결된다. 네이티브 앱 안에서는 결제 문구를 숨긴다.
import React, { useEffect, useMemo, useState } from "react";
import { useTh } from "../lib/store";
import { isNativeInBrowser } from "../lib/billing/nativeGuard";
import type { BillingView } from "../lib/billing/view";
import { buildTrialReport } from "../lib/billing/trialReport";
import { TrialReportCard } from "./TrialReportCard";

export function TrialReportBanner() {
  const th = useTh();
  const [view, setView] = useState<BillingView | null>(null);
  const [native, setNative] = useState(false);

  useEffect(() => { if (isNativeInBrowser()) setNative(true); }, []);

  useEffect(() => {
    if (!th.ready || th.mode !== "live") return;
    let alive = true;
    fetch("/api/tablehub/billing/subscription", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive && j?.ok) setView(j.data as BillingView); })
      .catch(() => { /* 구독 정보를 못 읽으면 배너를 띄우지 않는다 */ });
    return () => { alive = false; };
  }, [th.ready, th.mode]);

  const report = useMemo(() => {
    if (th.mode !== "live" || !view) return null;
    if (view.phase !== "trial" && view.phase !== "trial_expired") return null;
    return buildTrialReport({
      records: th.records, stores: th.stores, today: th.today,
      trialStartedAt: view.trialStartedAt, trialEndsAt: view.trialEndsAt,
      nowIso: new Date().toISOString(), ended: view.phase === "trial_expired",
    });
  }, [th.mode, th.records, th.stores, th.today, view]);

  if (!report || !report.emphasized) return null;
  return (
    <div className="th-trial-banner">
      <TrialReportCard report={report} native={native} continueHref="/tablehub/billing" />
    </div>
  );
}
