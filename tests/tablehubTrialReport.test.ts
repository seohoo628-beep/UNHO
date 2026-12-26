// 30일 무료 체험 「성과 리포트」 전환 카드 (2026-12-26 대표 지시 유료화 5번).
// · 실제 기록에서 센 건수만 표시한다(가짜 절감액·하드코딩 금액 없음).
// · D-5 이내(25일 차~) 또는 체험 종료 시 강조 + 「월 19,900원 구독 계속하기」 CTA.
// · Apple/Google 네이티브 웹뷰(x-tablehub-native)에서는 결제 유도·가격 문구를 숨긴다(PR #247 심사 가드 유지).
import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { buildTrialReport, DOC_EXPIRY_WINDOW_DAYS, TRIAL_EMPHASIS_DAY } from "../src/tablehub/lib/billing/trialReport";
import { TrialReportCard } from "../src/tablehub/components/TrialReportCard";
import type { AnyRecord, StoreId } from "../src/tablehub/lib/types";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const TODAY = "2026-12-26";
const START = "2026-12-01T00:00:00.000Z";
const ENDS = "2026-12-31T00:00:00.000Z";
const STORES: StoreId[] = ["black"];

function fixture(): AnyRecord[] {
  const r: AnyRecord[] = [];
  // 이번 달 장부 3건(매출 2 · 매입 1). 첫 매출은 영수증 사진으로 등록.
  r.push({ id: "tx1", kind: "tx", storeId: "black", date: "2026-12-20", type: "매출", amount: 5_000_000, category: "매장 매출", memo: "영수증 사진 입력", photo: "photo-1.jpg" } as AnyRecord);
  r.push({ id: "tx2", kind: "tx", storeId: "black", date: "2026-12-21", type: "매출", amount: 3_000_000, category: "매장 매출" } as AnyRecord);
  r.push({ id: "tx3", kind: "tx", storeId: "black", date: "2026-12-22", type: "매입", amount: 2_000_000, category: "식자재" } as AnyRecord);
  // 지난달(2026-11) — 빨간펜 경고 3건(식자재 40% · 인건비 36% · 임대 12%)
  r.push({ id: "tx4", kind: "tx", storeId: "black", date: "2026-11-10", type: "매출", amount: 10_000_000, category: "매장 매출" } as AnyRecord);
  r.push({ id: "tx5", kind: "tx", storeId: "black", date: "2026-11-12", type: "매입", amount: 4_000_000, category: "식자재" } as AnyRecord);
  r.push({ id: "tx6", kind: "tx", storeId: "black", date: "2026-11-15", type: "지출", amount: 3_600_000, category: "인건비" } as AnyRecord);
  r.push({ id: "tx7", kind: "tx", storeId: "black", date: "2026-11-20", type: "지출", amount: 1_200_000, category: "임대료" } as AnyRecord);
  r.push({ id: "pm1", kind: "posmonth", storeId: "black", month: "2026-11", source: "firstpos", businessDays: 25, gross: 11_000_000, discount: 1_000_000, net: 10_000_000, count: 500, avgTicket: 20000, supply: 9_090_909, vat: 909_091, payment: { total: 10_000_000, cash: 0, cashReceipt: 0, card: 10_000_000, other: 0 }, channel: { hall: 10_000_000, takeout: 0, delivery: 0 } } as AnyRecord);
  // 근태 2 · 근무표 3
  for (let i = 1; i <= 2; i++) r.push({ id: `at-${i}`, kind: "attendance", storeId: "black", staffId: "st-1", staffName: "직원A", date: `2026-12-1${i}`, inAt: `2026-12-1${i}T09:00:00.000Z`, outAt: `2026-12-1${i}T18:00:00.000Z`, verify: "검증됨" } as AnyRecord);
  for (let i = 1; i <= 3; i++) r.push({ id: `sh-${i}`, kind: "shift", storeId: "black", staffId: "st-1", date: `2026-12-2${i}`, start: "17:00", end: "23:00" } as AnyRecord);
  // 고정비 2
  r.push({ id: "fx-1", kind: "fixed", storeId: "black", name: "임대료", category: "임대료", monthly: 3_000_000 } as AnyRecord);
  r.push({ id: "fx-2", kind: "fixed", storeId: "black", name: "관리비", category: "관리비", monthly: 500_000 } as AnyRecord);
  // 직원 2: A = 근로계약서 교부 완료 + 급여명세서 2장 + 보건증 10일 뒤 만료 / B = 근로계약 6일 전 종료(활성)
  r.push({ id: "st-1", kind: "staff", storeId: "black", name: "직원A", role: "홀", wageType: "시급", wage: 11000, active: true, contractIssuedAt: "2026-12-01T00:00:00.000Z", payslips: { "2026-11": { issuedAt: "2026-12-10T00:00:00.000Z" }, "2026-12": { issuedAt: "2026-12-20T00:00:00.000Z" } }, healthCertExpiry: "2027-01-05" } as AnyRecord);
  r.push({ id: "st-2", kind: "staff", storeId: "black", name: "직원B", role: "주방", wageType: "월급", wage: 3200000, active: true, contractEnd: "2026-12-20" } as AnyRecord);
  // 다른 매장(접근 매장 목록에 없으면 세지 않는다)
  r.push({ id: "other-1", kind: "tx", storeId: "daewoon", date: "2026-12-20", type: "매출", amount: 9_999_999, category: "매장 매출" } as AnyRecord);
  return r;
}

const baseInput = { records: fixture(), stores: STORES, today: TODAY, trialStartedAt: START, trialEndsAt: ENDS };

test("성과 건수: 실제 기록에서만 세고, 접근 매장(STORES) 밖 기록은 무시한다", () => {
  const rep = buildTrialReport({ ...baseInput, nowIso: "2026-12-10T00:00:00.000Z", ended: false });
  assert.equal(rep.hasRecords, true);
  const m = rep.metrics;
  assert.equal(m.ledgerCount, 7); // black 장부 7건(다른 매장 tx 1건 제외)
  assert.equal(m.receiptCount, 1); // 영수증 사진으로 등록한 1건
  assert.equal(m.salesCount, 4); // 매출 tx 3건(이번 달 2 + 지난달 1) + POS 월별 1건
  assert.equal(m.posMonthCount, 1);
  assert.equal(m.laborCount, 5); // 근태 2 + 근무표 3
  assert.equal(m.fixedCount, 2);
  assert.equal(m.redpenCount, 3); // 지난달: 식자재 40% · 인건비 36% · 임대 12%
  assert.equal(m.contractCount, 1); // 교부 완료 근로계약서 1건
  assert.equal(m.payslipCount, 2); // 급여명세서 2장
  assert.equal(m.expiringDocs, 2); // 보건증(D-10) + 근로계약 종료(6일 전) — 30일 이내
  assert.equal(DOC_EXPIRY_WINDOW_DAYS, 30);
});

test("기록이 없으면 0건 그대로(가짜 숫자를 만들지 않는다)", () => {
  const rep = buildTrialReport({ records: [], stores: STORES, today: TODAY, trialStartedAt: START, trialEndsAt: ENDS, nowIso: "2026-12-10T00:00:00.000Z", ended: false });
  assert.equal(rep.hasRecords, false);
  for (const [k, v] of Object.entries(rep.metrics)) assert.equal(v, 0, k);
});

test("체험 일차·강조: 25일 차(D-5 이내)부터 강조, 그 전에는 강조하지 않는다", () => {
  assert.equal(TRIAL_EMPHASIS_DAY, 25);
  const early = buildTrialReport({ ...baseInput, nowIso: "2026-12-05T00:00:00.000Z", ended: false });
  assert.equal(early.trialDay, 5);
  assert.equal(early.daysLeft, 26);
  assert.equal(early.emphasized, false);
  assert.equal(early.ended, false);

  const day24 = buildTrialReport({ ...baseInput, nowIso: "2026-12-24T00:00:00.000Z", ended: false });
  assert.equal(day24.trialDay, 24);
  assert.equal(day24.emphasized, false);

  const day25 = buildTrialReport({ ...baseInput, nowIso: "2026-12-25T00:00:00.000Z", ended: false });
  assert.equal(day25.trialDay, 25);
  assert.equal(day25.daysLeft, 6);
  assert.equal(day25.emphasized, true);

  const d3 = buildTrialReport({ ...baseInput, nowIso: "2026-12-28T00:00:00.000Z", ended: false });
  assert.equal(d3.daysLeft, 3);
  assert.equal(d3.emphasized, true);

  const ended = buildTrialReport({ ...baseInput, nowIso: "2027-01-02T00:00:00.000Z", ended: true });
  assert.equal(ended.ended, true);
  assert.equal(ended.emphasized, true);
  assert.equal(ended.trialDay, 30);
  assert.equal(ended.daysLeft, 0);
});

test("카드 렌더(웹 · 강조): 「월 19,900원 구독 계속하기」 CTA와 실제 건수가 보인다", () => {
  const rep = buildTrialReport({ ...baseInput, nowIso: "2026-12-28T00:00:00.000Z", ended: false });
  const html = renderToStaticMarkup(React.createElement(TrialReportCard, { report: rep, native: false, onContinue: () => {} }));
  assert.ok(html.includes("30일 성과 리포트"));
  assert.ok(html.includes("무료 체험 D-3"));
  assert.ok(html.includes("등록한 영수증·장부"));
  assert.ok(html.includes("<b>7</b>건"));
  assert.ok(html.includes("영수증 사진 1건"));
  assert.ok(html.includes("<b>4</b>건 매출 · <b>5</b>건 인건비 · <b>2</b>건 고정비"));
  assert.ok(html.includes("근로계약서 <b>1</b>건 · 급여명세서 <b>2</b>건"));
  assert.ok(html.includes("빨간펜 경고"));
  assert.ok(html.includes("만료 임박 서류"));
  assert.ok(html.includes("월 19,900원 구독 계속하기"));
  assert.ok(html.includes('data-emphasis="1"'));
  assert.ok(html.includes("<button"));
  // 배너용: 링크 CTA 로 /tablehub/billing 연결
  const link = renderToStaticMarkup(React.createElement(TrialReportCard, { report: rep, native: false, continueHref: "/tablehub/billing" }));
  assert.ok(link.includes('href="/tablehub/billing"'));
  assert.ok(link.includes("월 19,900원 구독 계속하기"));
});

test("카드 렌더(웹 · 체험 초반): 강조·CTA 없이 성과만 보여 준다", () => {
  const rep = buildTrialReport({ ...baseInput, nowIso: "2026-12-05T00:00:00.000Z", ended: false });
  const html = renderToStaticMarkup(React.createElement(TrialReportCard, { report: rep, native: false, onContinue: () => {} }));
  assert.ok(html.includes("30일 성과 리포트"));
  assert.ok(html.includes("체험 5일 차 · D-26"));
  assert.ok(!html.includes("구독 계속하기"));
  assert.ok(!html.includes("19,900"));
  assert.ok(html.includes('data-emphasis="0"'));
});

test("카드 렌더(네이티브 앱): 가격·결제 유도 문구가 DOM 에 아예 없다(PR #247 스토어 심사 가드)", () => {
  const rep = buildTrialReport({ ...baseInput, nowIso: "2026-12-28T00:00:00.000Z", ended: false });
  const html = renderToStaticMarkup(React.createElement(TrialReportCard, { report: rep, native: true, onContinue: () => {} }));
  assert.ok(!html.includes("19,900"));
  assert.ok(!html.includes("구독 계속하기"));
  assert.ok(!html.includes("<button"));
  assert.ok(!/원 구독/.test(html));
  assert.ok(html.includes("웹 계정에서 관리됩니다"));
  assert.ok(html.includes("30일 성과 리포트"));
  // 종료 상태도 마찬가지
  const ended = buildTrialReport({ ...baseInput, nowIso: "2027-01-02T00:00:00.000Z", ended: true });
  const htmlEnded = renderToStaticMarkup(React.createElement(TrialReportCard, { report: ended, native: true }));
  assert.ok(!htmlEnded.includes("19,900") && !htmlEnded.includes("구독 계속하기"));
});

test("기록 0건 카드: 안내 문구만 보여 준다", () => {
  const rep = buildTrialReport({ records: [], stores: STORES, today: TODAY, trialStartedAt: START, trialEndsAt: ENDS, nowIso: "2026-12-28T00:00:00.000Z", ended: false });
  const html = renderToStaticMarkup(React.createElement(TrialReportCard, { report: rep, native: false, onContinue: () => {} }));
  assert.ok(html.includes("아직 쌓인 기록이 없습니다"));
  assert.ok(!html.includes("등록한 영수증·장부"));
});

test("소스 배선: /tablehub/billing 상단 카드 + 대시보드 배너(체험 D-5 이내·종료 시) · native 정책 경유 · 가짜 금액 없음", () => {
  const client = src("../src/tablehub/components/BillingClient.tsx");
  assert.ok(client.includes('from "./TrialReportCard"'));
  assert.ok(client.includes("buildTrialReport({"));
  assert.ok(client.includes('view.phase !== "trial" && view.phase !== "trial_expired"'));
  assert.ok(client.includes("<TrialReportCard"));
  assert.ok(client.includes("native={native}"));
  assert.ok(client.includes('onContinue={() => void startCheckout()}'));
  assert.ok(client.includes("continueDisabled={!view.checkout.available || !view.canManage"));
  // billing 페이지가 카드 스타일을 싣는다
  assert.ok(src("../src/app/tablehub/billing/page.tsx").includes('import "./trial-report.css"'));
  // 대시보드 상단 배너
  const dash = src("../src/app/tablehub/page.tsx");
  assert.ok(dash.includes("TrialReportBanner"));
  assert.ok(dash.includes('import "./billing/trial-report.css"'));
  const banner = src("../src/tablehub/components/TrialReportBanner.tsx");
  assert.ok(banner.includes('fetch("/api/tablehub/billing/subscription"'));
  assert.ok(banner.includes('continueHref="/tablehub/billing"'));
  assert.ok(banner.includes('view.phase !== "trial" && view.phase !== "trial_expired"'));
  assert.ok(banner.includes("if (!report || !report.emphasized) return null;"));
  assert.ok(banner.includes("isNativeInBrowser()"));
  // 카드 컴포넌트는 billingUiPolicy 로 네이티브를 거른다
  const card = src("../src/tablehub/components/TrialReportCard.tsx");
  assert.ok(card.includes("billingUiPolicy(native)"));
  assert.ok(card.includes("policy.showCheckout"));
  assert.ok(card.includes("policy.showManageNotice"));
  // 계산 라이브러리에는 하드코딩한 절감액·금액·가격이 없다
  const lib = src("../src/tablehub/lib/billing/trialReport.ts");
  const libCode = lib.replace(/\/\/.*$/gm, "");
  assert.ok(!/절감|19,?900|원 구독/.test(libCode));
  assert.ok(lib.includes("docAlerts("));
  assert.ok(lib.includes("buildRedpenFromLedger("));
});
