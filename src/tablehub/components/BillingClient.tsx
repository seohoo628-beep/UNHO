"use client";

// 테이블허브 구독·결제 화면(/tablehub/billing). 모바일 390×844 기준 1열 카드로 읽히게 구성한다.
// · 웹: 무료 체험 잔여일 · 매장 플랜(월 19,900원) · 토스페이먼츠 카드 등록(빌링키) · 다음 결제일 · 결제내역 · 원클릭 해지
// · 앱(네이티브): 가격·결제 유도 문구를 숨기고 구독 상태만 보여 준다(billingUiPolicy).
import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTh } from "../lib/store";
import { PageHead, Modal } from "./ui";
import { PlanCard } from "./PlanCard";
import { TrialReportCard } from "./TrialReportCard";
import { buildTrialReport } from "../lib/billing/trialReport";
import { PLANS, formatKstDate, formatKstDateLong, formatKrw, MONTHLY_PRICE_KRW, priceLabelOf } from "../lib/billing/plans";
import { statusCopy } from "../lib/billing/status";
import { billingUiPolicy, isNativeInBrowser } from "../lib/billing/nativeGuard";
import type { PublicBillingConfig } from "../lib/billing/guard";
import type { BillingView } from "../lib/billing/view";
import type { SubscriptionRow } from "../lib/billing/types";
import { BUSINESS_INFO } from "../lib/legal";

type TossSdk = (clientKey: string) => {
  requestBillingAuth: (method: string, options: Record<string, unknown>) => Promise<void>;
};

function loadTossSdk(): Promise<TossSdk> {
  return new Promise((resolve, reject) => {
    const w = window as unknown as { TossPayments?: TossSdk };
    if (w.TossPayments) return resolve(w.TossPayments);
    const existing = document.querySelector<HTMLScriptElement>("script[data-toss-sdk]");
    const done = () => (w.TossPayments ? resolve(w.TossPayments) : reject(new Error("toss sdk unavailable")));
    if (existing) {
      existing.addEventListener("load", done);
      existing.addEventListener("error", () => reject(new Error("toss sdk load error")));
      return;
    }
    const s = document.createElement("script");
    s.src = "https://js.tosspayments.com/v1/payment";
    s.async = true;
    s.dataset.tossSdk = "1";
    s.onload = done;
    s.onerror = () => reject(new Error("toss sdk load error"));
    document.head.appendChild(s);
  });
}

type PortOneBillingKeyResponse = {
  code?: string | null;
  message?: string | null;
  billingKeyInfo?: { billingKey?: string } | null;
  billingKey?: string | null;
};
type PortOneSdk = {
  requestIssueBillingKey: (options: Record<string, unknown>) => Promise<PortOneBillingKeyResponse>;
};

/** 포트원 V2 브라우저 SDK(https://cdn.portone.io/v2/browser-sdk.js). */
function loadPortOneSdk(): Promise<PortOneSdk> {
  return new Promise((resolve, reject) => {
    const w = window as unknown as { PortOne?: PortOneSdk };
    if (w.PortOne) return resolve(w.PortOne);
    const existing = document.querySelector<HTMLScriptElement>("script[data-portone-sdk]");
    const done = () => (w.PortOne ? resolve(w.PortOne) : reject(new Error("portone sdk unavailable")));
    if (existing) {
      existing.addEventListener("load", done);
      existing.addEventListener("error", () => reject(new Error("portone sdk load error")));
      return;
    }
    const s = document.createElement("script");
    s.src = "https://cdn.portone.io/v2/browser-sdk.js";
    s.async = true;
    s.dataset.portoneSdk = "1";
    s.onload = done;
    s.onerror = () => reject(new Error("portone sdk load error"));
    document.head.appendChild(s);
  });
}

const AUTO_DEBIT_NOTICE: string[] = [
  `상품: 테이블허브 베이직(매장 1곳) · 결제 금액: 월 ${formatKrw(MONTHLY_PRICE_KRW)}(부가세 포함) · 1개월마다 같은 날 자동 결제`,
  "첫 결제일: 30일 무료 체험 종료일 다음 날. 무료 체험 기간에는 요금이 청구되지 않습니다.",
  "유료 전환 안내: 무료 체험 종료 30일 전까지 전환 일정·금액·해지 방법을 이메일·알림톡으로 안내드리고 별도 동의를 받습니다. 동의하지 않으면 요금이 청구되지 않습니다.",
  "해지: 구독 화면의 「구독 해지」 버튼으로 영업시간 외에도 언제든(24시간) 원클릭 해지할 수 있으며, 다음 결제일 전에 해지하면 위약금 0원입니다.",
  "환불: 「해지·환불 규정」에 따릅니다. 결제수단은 등록하신 신용·체크카드이며, 결제는 포트원 V2(토스페이먼츠 신모듈 채널)로 처리됩니다.",
];

const TAG_CLASS: Record<string, string> = { good: "good", warn: "warn", bad: "bad", neutral: "" };

function subFromView(v: BillingView): SubscriptionRow {
  // statusCopy 는 SubscriptionRow 모양 중 일부만 쓴다 — 뷰에서 그대로 채워 넘긴다.
  return {
    id: "", org_id: v.orgId, user_id: null, store_id: null, plan: v.plan, status: v.status,
    trial_started_at: v.trialStartedAt, trial_ends_at: v.trialEndsAt, current_period_start: v.currentPeriodStart,
    current_period_end: v.currentPeriodEnd, next_charge_at: v.nextChargeAt, customer_key: "",
    billing_key_enc: v.hasBillingKey ? "enc" : null, billing_key_fp: null,
    card_company: v.card?.company ?? null, card_last4: v.card?.last4 ?? null, card_type: v.card?.type ?? null,
    canceled_at: v.canceledAt, cancel_at_period_end: v.cancelAtPeriodEnd, cancel_reason: null,
    failed_attempts: v.failedAttempts, last_payment_at: v.lastPaymentAt, last_payment_status: v.lastPaymentStatus,
    created_at: v.trialStartedAt, updated_at: v.trialStartedAt,
  };
}

export function BillingClient({ config, nativeFromRequest }: { config: PublicBillingConfig; nativeFromRequest: boolean }) {
  const th = useTh();
  const live = th.ready && th.mode === "live";
  const [native, setNative] = useState(nativeFromRequest);
  useEffect(() => { if (!native && isNativeInBrowser()) setNative(true); }, [native]);
  const policy = billingUiPolicy(native);

  const [view, setView] = useState<BillingView | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"checkout" | "cancel" | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [flash, setFlash] = useState<{ text: string; bad: boolean } | null>(null);

  const loadView = useCallback(async () => {
    setLoading(true); setLoadError(null);
    try {
      const res = await fetch("/api/tablehub/billing/subscription", { cache: "no-store" });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) {
        setLoadError(j?.error ?? "구독 정보를 불러오지 못했습니다.");
        return;
      }
      setView(j.data as BillingView);
    } catch {
      setLoadError("구독 정보를 불러오지 못했습니다. 네트워크를 확인해 주세요.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!live) return;
    void loadView();
  }, [live, loadView]);

  // 토스 카드 등록 콜백이 ?key=registered|failed 로 돌려보낸다.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const key = p.get("key");
    if (!key) return;
    if (key === "registered") setFlash({ bad: false, text: "카드를 등록했습니다. 이제 정기결제가 준비됩니다." });
    else if (key === "failed") setFlash({ bad: true, text: `${p.get("message") ?? "카드 등록에 실패했습니다."}` });
    p.delete("key"); p.delete("code"); p.delete("message");
    const qs = p.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  }, []);

  const copy = useMemo(() => (view ? statusCopy(subFromView(view), new Date().toISOString(), { native }) : null), [view, native]);

  // 30일 무료 체험 성과 리포트: 실제 기록(th.records)에서 센 건수만 보여 준다. 체험 종료·D-5 이내면 강조 + 구독 CTA.
  // 장부·매출 기록이 들어가므로 대표 권한(owner·master)에게만 보여 준다(2026-12-29 장부 대표 권한 전용).
  const trialReport = useMemo(() => {
    if (!live || !view || !th.can.ledger) return null;
    if (view.phase !== "trial" && view.phase !== "trial_expired") return null;
    return buildTrialReport({
      records: th.records, stores: th.stores, today: th.today,
      trialStartedAt: view.trialStartedAt, trialEndsAt: view.trialEndsAt,
      nowIso: new Date().toISOString(), ended: view.phase === "trial_expired",
    });
  }, [live, view, th.records, th.stores, th.today, th.can.ledger]);

  async function startCheckout() {
    if (!view || busy) return;
    setBusy("checkout"); setFlash(null);
    try {
      const res = await fetch("/api/tablehub/billing/checkout/prepare", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) { setFlash({ bad: true, text: j?.error ?? "결제를 시작하지 못했습니다." }); return; }
      const prep = j.data as { provider: "portone" | "toss"; portone?: { storeId: string; channelKey: string } | null; clientKey?: string | null; customerKey: string };
      if (prep.provider === "portone" && prep.portone) {
        // 포트원 V2 + 토스페이먼츠(신모듈) 채널: 카드 등록창에서 받은 빌링키를 서버에 확인·저장한다.
        const PortOne = await loadPortOneSdk();
        const issued = await PortOne.requestIssueBillingKey({
          storeId: prep.portone.storeId,
          channelKey: prep.portone.channelKey,
          billingKeyMethod: "CARD",
          issueId: `thb-issue-${Date.now().toString(36)}`,
          issueName: "테이블허브 카드 등록",
          customer: { id: prep.customerKey },
        });
        const billingKey = issued?.billingKeyInfo?.billingKey ?? issued?.billingKey ?? null;
        if (issued?.code || !billingKey) {
          setFlash({ bad: true, text: issued?.message || "카드 등록이 취소되었습니다. 다시 시도해 주세요." });
          return;
        }
        const save = await fetch("/api/tablehub/billing/keys", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ billingKey }) });
        const saved = await save.json().catch(() => null);
        if (!save.ok || !saved?.ok) { setFlash({ bad: true, text: saved?.error ?? "카드 등록을 저장하지 못했습니다." }); return; }
        setView(saved.data.view as BillingView);
        setFlash({ bad: false, text: "카드를 등록했습니다. 이제 정기결제가 준비됩니다." });
        return;
      }
      const TossPayments = await loadTossSdk();
      const origin = window.location.origin;
      await TossPayments(prep.clientKey as string).requestBillingAuth("카드", {
        customerKey: prep.customerKey,
        successUrl: `${origin}/api/tablehub/billing/callback?result=success`,
        failUrl: `${origin}/api/tablehub/billing/callback?result=fail`,
      });
    } catch (e) {
      const msg = (e as { message?: string })?.message ?? "";
      setFlash({ bad: true, text: /sdk/i.test(msg) ? "결제창을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요." : msg || "결제창을 여는 중 문제가 생겼습니다." });
    } finally {
      setBusy(null);
    }
  }

  async function doCancel() {
    if (busy) return;
    setBusy("cancel");
    try {
      const res = await fetch("/api/tablehub/billing/cancel", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: "사용자 해지" }) });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) { setFlash({ bad: true, text: j?.error ?? "해지하지 못했습니다." }); return; }
      setView(j.data.view as BillingView);
      setConfirmCancel(false);
      setFlash({ bad: false, text: (j.data.note as string) ?? "구독을 해지했습니다." });
    } catch {
      setFlash({ bad: true, text: "해지하지 못했습니다. 네트워크를 확인해 주세요." });
    } finally {
      setBusy(null);
    }
  }

  const canCancel = !!view && policy.showCancelButton && view.canManage && ["trial", "trial_expired", "active", "active_due", "past_due", "payment_pending"].includes(view.phase);
  const ctaLabel = view?.hasBillingKey ? "카드 변경(다시 등록)" : "카드 등록하고 구독 시작";

  return (
    <>
      <PageHead
        eyebrow="SUBSCRIPTION"
        title="구독·결제"
        lead={native ? "구독 상태를 확인합니다." : "30일 무료 체험 뒤 매장 플랜(월 19,900원)으로 이어집니다. 카드 등록은 토스페이먼츠로 안전하게 처리합니다."}
      />
      {flash && <div className={`th-banner${flash.bad ? " bad" : ""}`} role="status">{flash.text}</div>}

      {/* 체험 모드(로그인 전): 안내 + 요금제 미리보기 */}
      {th.ready && !live && (
        <>
          <div className="th-banner">
            <b>체험 모드</b> {native ? "로그인하면 내 구독 상태를 확인할 수 있습니다." : "로그인하면 내 구독 상태를 확인하고 카드를 등록할 수 있습니다."}
            <Link href="/tablehub/join" style={{ textDecoration: "underline" }}>로그인·가입</Link>
          </div>
          {policy.showPlanCards && (
            <div className="th-grid c2">
              <PlanCard plan={PLANS.monthly_19900} native={native} recommended ctaLabel="로그인하고 무료 체험 시작" onCta={() => { window.location.href = "/tablehub/join"; }} />
              <PlanCard plan={PLANS.trial} native={native} ctaLabel="" />
            </div>
          )}
        </>
      )}

      {live && loading && !view && <div className="th-card"><div className="th-empty">구독 정보를 불러오는 중입니다…</div></div>}
      {live && loadError && !view && (
        <div className="th-card">
          <div className="th-banner bad" style={{ marginBottom: 12 }}>{loadError}</div>
          <button type="button" className="th-btn" onClick={() => void loadView()}>다시 불러오기</button>
        </div>
      )}

      {live && view && copy && (
        <>
          {/* 30일 무료 체험 성과 리포트 — 상단 전환 카드(체험 중에만). D-5 이내·종료 시 강조 + 「월 19,900원 구독 계속하기」 */}
          {trialReport && (
            <TrialReportCard
              report={trialReport}
              native={native}
              onContinue={() => void startCheckout()}
              continueDisabled={!view.checkout.available || !view.canManage || busy === "checkout"}
            />
          )}

          {/* 상태 카드 */}
          <section className={`th-card th-billhero tone-${copy.tone}`} aria-label="구독 상태">
            <div className="th-billhero-top">
              <span className={`th-tag ${TAG_CLASS[copy.tone] ?? ""}`}>{copy.badge}</span>
              {view.hasBillingKey && view.card && (
                <span className="th-billcard">{view.card.company ?? "등록 카드"}{view.card.last4 ? ` ···· ${view.card.last4}` : ""}</span>
              )}
            </div>
            <div className="th-billhero-title">{copy.title}</div>
            <p className="th-billhero-detail">{copy.detail}</p>
            <div className="th-billfacts">
              {view.phase === "trial" && (
                <>
                  <div><span>{policy.showTrialCountdown ? "남은 무료 체험" : "체험"}</span><b>D-{view.trialDaysLeft}</b></div>
                  <div><span>체험 종료일</span><b>{formatKstDate(view.trialEndsAt)}</b></div>
                  {policy.showPricing && <div><span>체험 후 요금</span><b>{priceLabelOf(PLANS.monthly_19900)}</b></div>}
                </>
              )}
              {view.phase === "active" && (
                <>
                  <div><span>요금</span><b>{policy.showPricing ? priceLabelOf(PLANS.monthly_19900) : "이용 중"}</b></div>
                  <div><span>다음 결제일</span><b>{formatKstDate(view.currentPeriodEnd)}</b></div>
                </>
              )}
              {view.phase === "trial_expired" && (
                <>
                  <div><span>체험 종료일</span><b>{formatKstDate(view.trialEndsAt)}</b></div>
                  {policy.showPricing && <div><span>이어서 이용</span><b>{priceLabelOf(PLANS.monthly_19900)}</b></div>}
                </>
              )}
              {(view.phase === "payment_pending" || view.phase === "active_due") && view.nextChargeAt && (
                <div><span>결제 예정일</span><b>{formatKstDate(view.nextChargeAt)}</b></div>
              )}
              {view.phase === "past_due" && view.nextChargeAt && (
                <div><span>재시도일</span><b>{formatKstDate(view.nextChargeAt)}</b></div>
              )}
              {view.phase === "canceled_active" && (
                <div><span>이용 가능일</span><b>{formatKstDateLong(view.currentPeriodEnd)}</b></div>
              )}
            </div>
          </section>

          {/* 요금제 (웹만) */}
          {policy.showPlanCards && (
            <PlanCard
              plan={PLANS.monthly_19900}
              native={native}
              recommended
              ctaLabel={ctaLabel}
              ctaDisabled={!view.checkout.available || !view.canManage}
              ctaBusy={busy === "checkout"}
              onCta={() => void startCheckout()}
            />
          )}

          {/* 결제 설정 안내 (웹만) */}
          {policy.showCheckout && !view.checkout.available && (
            <div className="th-banner">
              <b>테스트 모드 미설정</b> {config.encKeyConfigured ? view.checkout.notice : `${view.checkout.notice} (빌링키 암호화 키 TABLEHUB_BILLING_ENC_KEY 도 필요합니다.)`}
            </div>
          )}
          {policy.showCheckout && view.checkout.available && (
            <p className="th-small th-muted" style={{ margin: "10px 2px 0", lineHeight: 1.7 }}>
              테스트 모드입니다 — 실제로 돈이 빠져나가지 않습니다. 카드 등록 후 정기결제는 다음 결제일에 자동으로 진행되며, 다음 결제일 전에 해지하면 위약금은 0원입니다.
            </p>
          )}
          {view.checkout.available && !view.canManage && (
            <div className="th-banner">구독 시작·해지는 대표 권한 계정에서만 할 수 있습니다.</div>
          )}

          {/* 상태에 따른 동작 */}
          {canCancel && (
            <div className="th-actions" style={{ marginTop: 14 }}>
              <button type="button" className="th-btn ghost danger" onClick={() => setConfirmCancel(true)}>구독 해지</button>
              <span className="th-small th-muted">다음 결제일 전 해지 시 위약금 0원 · 이번 주기 끝까지 이용</span>
            </div>
          )}

          {policy.showManageNotice && (
            <div className="th-card th-managenote">
              <b>구독 상태는 웹 계정에서 관리됩니다.</b>
              <span>앱은 로그인과 매장 운영 기능만 제공합니다.</span>
            </div>
          )}

          {/* 결제내역 */}          <section className="th-card" style={{ marginTop: 16 }}>
            <div className="th-cardhead"><h2>결제내역</h2><span className="th-muted th-small">최근 10건</span></div>
            {view.payments.length === 0 ? (
              <div className="th-empty">아직 결제 내역이 없습니다.{policy.showPricing && view.phase === "trial" ? " 무료 체험 기간에는 결제되지 않습니다." : ""}</div>
            ) : (
              <div className="th-list">
                {view.payments.map((p, i) => (
                  <div className="th-row" key={`${p.at}-${i}`}>
                    <div className="grow">
                      <span className="th-strong">{formatKstDate(p.at)}</span>{" "}
                      <span className={`th-tag ${p.kind === "charge_succeeded" ? "good" : "bad"}`}>{p.kind === "charge_succeeded" ? "결제 완료" : "결제 실패"}</span>
                      {p.kind === "charge_failed" && p.message && <div className="th-muted th-small">{p.message}</div>}
                    </div>
                    <div className="th-strong" style={{ fontVariantNumeric: "tabular-nums" }}>{p.amount != null ? `${p.amount.toLocaleString("ko-KR")}원` : "—"}</div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {confirmCancel && (
            <Modal title="구독 해지" onClose={() => setConfirmCancel(false)}>
              <p className="th-muted" style={{ margin: "0 0 14px", lineHeight: 1.7 }}>
                해지하면 <b>다음 결제일({formatKstDate(view.currentPeriodEnd)})부터 결제되지 않습니다.</b> 이번 주기 끝까지는 그대로 이용할 수 있고, 해지 위약금은 0원입니다.
              </p>
              <div className="th-actions" style={{ justifyContent: "flex-end" }}>
                <button type="button" className="th-btn" onClick={() => setConfirmCancel(false)}>계속 이용</button>
                <button type="button" className="th-btn pri" style={{ background: "var(--bad)", borderColor: "var(--bad)" }} disabled={busy === "cancel"} onClick={() => void doCancel()}>{busy === "cancel" ? "해지 중…" : "해지하기"}</button>
              </div>
            </Modal>
          )}
        </>
      )}

      {/* 앱(네이티브): 결제 유도 없이 “구독 상태는 웹 계정에서 관리됩니다” 안내만 */}
      {policy.showManageNotice && !live && (
        <div className="th-card th-managenote">
          <b>구독 상태는 웹 계정에서 관리됩니다.</b>
          <span>앱은 로그인과 매장 운영 기능만 제공합니다.</span>
        </div>
      )}

      {/* 정기결제(자동결제) 안내 — PG·카드사·스토어 심사 필수 고지. 앱(네이티브)에서는 가격·결제 문구를 숨긴다. */}
      {policy.showPricing && (!live || (view && copy)) && (
        <section className="th-card th-notice-card" aria-label="정기결제 안내">
          <div className="th-cardhead"><h2>정기결제(자동결제) 안내</h2><span className="th-tag">PG·카드사 심사 고지</span></div>
          <ul className="th-notice-list">
            {AUTO_DEBIT_NOTICE.map((t) => <li key={t}>{t}</li>)}
          </ul>
          <p className="th-small th-muted" style={{ margin: "10px 0 0", lineHeight: 1.7 }}>
            결제창을 여실 때 위 내용을 확인하시고, 등록하신 카드로 위 금액이 매월 자동 결제되는 것에 동의해 주세요. 결제는 포트원 V2(토스페이먼츠 신모듈 채널) 테스트 채널에서만 동작합니다.
          </p>
        </section>
      )}

      {/* 법무 안내 링크 */}
      <div className="th-legal links" style={{ marginTop: 18 }}>
        <Link href="/terms">이용약관</Link>
        <span aria-hidden="true">·</span>
        <Link href="/privacy">개인정보처리방침</Link>
        <span aria-hidden="true">·</span>
        <Link href="/refund">해지·환불 규정</Link>
      </div>

      {/* 사업자 정보 푸터 — 확정 전 항목은 [확인 필요] 로 표시한다(임의 값 생성 금지·타 법인 번호 사용 금지). */}
      <footer className="th-legal-foot" aria-label="사업자 정보">
        <div className="th-legal-foot-grid">
          {BUSINESS_INFO.map((f) => <span key={f.label}><em>{f.label}</em> <b>{f.value}</b></span>)}
        </div>
        {policy.showPricing && (
          <p className="th-small th-muted" style={{ margin: "6px 0 0" }}>테이블허브 베이직(매장 1곳) · 월 {formatKrw(MONTHLY_PRICE_KRW)}(부가세 포함) · 1개월 단위 자동결제 · 첫 30일 무료 체험</p>
        )}
      </footer>
    </>
  );
}

