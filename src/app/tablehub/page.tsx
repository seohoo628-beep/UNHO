"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useTh } from "@th/lib/store";
import { Delta, Kpi, LineChart, MonthBars, Seg } from "@th/components/ui";
import { CaptureShare } from "@th/components/Capture";
import { ClosingReceiptTrigger } from "@th/components/ClosingReceiptCard";
import { RedpenDiagnosticTrigger } from "@th/components/RedpenDiagnostic";
import { RedpenAutoPopup } from "@th/components/RedpenAutoPopup";
import { LedgerLocked } from "@th/components/LedgerOnly";
import { ComplianceAlertBanner } from "@th/components/ComplianceAlert";
import { HomeSnapshot } from "@th/components/HomeSnapshot";
import { TrialReportBanner } from "@th/components/TrialReportBanner";
import "./billing/trial-report.css";
import { PosMonthSummaryCard } from "@th/components/PosMonthSummaryCard";
import { STORES, storeName } from "@th/lib/stores";
import { addDays, channelMix, dailySales, daysInMonth, detectAlerts, man, monthlySales, periodRange, salesSplit, rangeDays, summarize, targetStatus, type Period } from "@th/lib/finance";
import { monthlySalesWithPos, posChannelList, posDailyCoverage, posPeriodCoverage, posPeriodTotals, posSalesSplit, previousPeriodBase, withPosSales, type PosPeriodKind } from "@th/lib/posMonth";
import { estimateLaborWithLedger } from "@th/lib/payroll";
import { expiringSoon } from "@th/lib/inventory";
import { completion } from "@th/lib/checklist";
import { cashOff, missingCloses } from "@th/lib/close";
import { daySplit, targetPace } from "@th/lib/insight";
import { dateLabelKo, hasStoreData, sameWeekdayLastWeek, wowPct } from "@th/lib/homeSnapshot";
import { buildHomeKpi } from "@th/lib/homeKpi";
import { numText, rateText } from "@th/lib/kpiLabels";
import type { Attendance, CashCount, CheckItem, FixedCost, Ingredient, PosMonth, Reservation, Shift, Staff, StoreId, Tx } from "@th/lib/types";

const PERIODS: Period[] = ["월", "주", "일", "년"];
const svg = (d: React.ReactNode) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{d}</svg>;
const ICON = {
  wallet: svg(<><path d="M4 7a2 2 0 0 1 2-2h11v4" /><path d="M4 7v10a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H6a2 2 0 0 1-2-2Z" /><path d="M16 14h.5" /></>),
  receipt: svg(<><path d="M6 3h12v18l-3-2-3 2-3-2-3 2Z" /><path d="M9 8h6M9 12h6" /></>),
  trend: svg(<><path d="m4 16 5-5 4 4 7-8" /><path d="M15 7h5v5" /></>),
  store: svg(<><path d="M4 10h16l-1.2-5H5.2Z" /><path d="M5 10v9h14v-9" /><path d="M10 19v-5h4v5" /></>),
  calendar: svg(<><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4M16 3v4M4 10h16" /></>),
};

export default function Dashboard() {
  const th = useTh();
  // 장부(매출·비용·이익·차트)는 대표 권한(owner·master)만 본다(2026-12-29). 대표가 아니면 장부 숫자를 그리지 않는다.
  const canLedger = th.can.ledger;
  const [period, setPeriod] = useState<Period>("월");
  // 비영업 출금(대출원리금/이자·계좌간/내부이체·개인/기타출금·법인카드 결제)은 기본으로 영업손익에서 뺀다.
  const [includeNonOp, setIncludeNonOp] = useState(false);
  const txs = th.all<Tx>("tx");
  const { from, to } = periodRange(period, th.today);
  const names = useMemo(() => Object.fromEntries(STORES.map((s) => [s.id, s.name])), []);

  // 장부에 실제 인건비 지출이 있는 달은 급여 추정치를 더하지 않는다(이중 합산 방지).
  const laborOf = (ids: StoreId[], f: string, t: string) => Object.fromEntries(ids.map((s) => [s, estimateLaborWithLedger(txs, s, th.all<Staff>("staff").filter((x) => x.storeId === s), th.all<Attendance>("attendance"), th.all<Shift>("shift"), f, t, daysInMonth)]));
  const posRecords = th.of<PosMonth>("posmonth");
  const posKind: PosPeriodKind | null = period === "월" || period === "년" ? period : null;
  // 월·년 기간에 POS 월별 원본(posmonth)이 있으면 매출 KPI 는 tx 에 더하지 않고 POS 실매출을 그대로 쓴다(이중 합산 금지).
  // 단, 선택한 매장 범위를 POS 기록이 모두 덮을 때만 쓴다 — 일부 매장만 POS 기록이 있으면 POS 매출과 장부 지출의 범위가 달라져 원가율이 왜곡되므로 장부(tx) 기준으로 표시한다.
  const posRaw = posKind ? posPeriodTotals(posRecords, th.storeIds, posKind, th.today) : null;
  const posCov = posKind ? posPeriodCoverage(posRecords, th.storeIds, posKind, th.today) : null;
  const posPartial = !!posRaw && !!posCov && !posCov.full;
  const pos = posRaw && posCov?.full ? posRaw : null;
  const sumInput = { txs, fixed: th.all<FixedCost>("fixed"), includeNonOperating: includeNonOp };
  const raw = summarize({ ...sumInput, from, to, storeIds: th.storeIds, laborByStore: laborOf(th.storeIds, from, to) });
  const sum = pos ? withPosSales(raw, pos.net) : raw;
  // 일·주 기간에는 POS 월 합계만 있어 장부 매출이 월 POS 기대치에 크게 모자라면(일별 POS 미연동) 이익·이익률을 산출하지 않는다.
  const dailyCov = posKind ? null : posDailyCoverage(posRecords, th.storeIds, from, to, th.today, txs);
  const posGap = !!dailyCov?.gap;
  const span = rangeDays(from, to);
  const prev = summarize({ ...sumInput, fixed: [], from: addDays(from, -span), to: addDays(from, -1), storeIds: th.storeIds });
  // 비용·이익 비교는 직전 기간도 인건비·고정비를 똑같이 넣어 계산한다.
  const pFrom = addDays(from, -span), pTo = addDays(from, -1);
  let prevFull = summarize({ ...sumInput, from: pFrom, to: pTo, storeIds: th.storeIds, laborByStore: laborOf(th.storeIds, pFrom, pTo) });
  let prevPos: ReturnType<typeof posPeriodTotals> = null;
  if (posKind) {
    const pb = previousPeriodBase(posKind, th.today);
    // 직진 기간도 선택한 매장 범위를 POS 기록이 모두 덮을 때만 POS 기준으로 비교한다.
    const prevCov = posPeriodCoverage(posRecords, th.storeIds, posKind, pb);
    prevPos = prevCov.full ? posPeriodTotals(posRecords, th.storeIds, posKind, pb) : null;
    if (prevPos) {
      const pr = periodRange(period, pb);
      prevFull = withPosSales(summarize({ ...sumInput, from: pr.from, to: pr.to, storeIds: th.storeIds, laborByStore: laborOf(th.storeIds, pr.from, pr.to) }), prevPos.net);
    }
  }
  const diff = pos ? (prevPos ? pos.diff : null) : (prev.sales > 0 ? Math.round(((sum.sales - prev.sales) / prev.sales) * 1000) / 10 : null);
  const pct = (a: number, b: number) => (prevFull.sales > 0 && b !== 0 ? Math.round(((a - b) / Math.abs(b)) * 1000) / 10 : null);
  const costDiff = pct(sum.sales - sum.profit, prevFull.sales - prevFull.profit);
  const profitDiff = pos && !prevPos ? null : pct(sum.profit, prevFull.profit);
  const days7 = Array.from({ length: 7 }, (_, i) => addDays(th.today, i - 6));
  const daily = days7.map((d) => summarize({ ...sumInput, from: d, to: d, storeIds: th.storeIds, laborByStore: laborOf(th.storeIds, d, d) }));
  const resvDaily = days7.map((d) => th.of<Reservation>("reservation").filter((r) => r.date === d && r.status === "확정").length);

  const yesterday = addDays(th.today, -1);
  // 어제「매출 미입력」은 아래 missingCloses(최근 7일) 한 줄로만 알린다 — 같은 날짜가 두 줄로 겹치지 않게 detectAlerts 의 미입력 문구는 뺀다.
  // 그 달이 POS 월별 종합(posmonth)에 있으면(posRecords) 일별 매출 미입력으로 보지 않는다.
  const alerts = [...detectAlerts(txs, th.storeIds.map(th.settings), yesterday, names, posRecords).filter((a) => !a.text.includes("입력되지 않았습니다")),
    ...detectAlerts(txs, th.storeIds.map(th.settings), th.today, names, posRecords).filter((a) => a.text.includes("낮음"))];
  const expiring = expiringSoon(th.of<Ingredient>("ingredient"), th.today);
  const low = th.of<Ingredient>("ingredient").filter((i) => i.stock < i.safety);

  const missing = missingCloses(txs, th.storeIds, th.today, 7, posRecords);
  const cashBad = th.of<CashCount>("cashcount").filter((c) => c.date >= addDays(th.today, -7) && cashOff(c)).sort((a, b) => b.date.localeCompare(a.date));
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  // 그 매장의 이번 달 POS 월별 종합(원본). 있으면 목표 진행·월말 예상을 tx 대신 POS 실매출·영업일수로 계산한다.
  const posMonthOf = (s: StoreId) => posRecords.find((r) => r.storeId === s && r.month === th.today.slice(0, 7)) ?? null;
  const paceOf = (s: StoreId) => { const pm = posMonthOf(s); const tg = th.settings(s); return targetPace(txs, s, th.today, tg.dailyTarget, pm ? { net: pm.net, businessDays: pm.businessDays } : null, tg.monthlyTarget); };
  const paceBad = Number(th.today.slice(8, 10)) >= 8 ? th.storeIds.map((s) => ({ s, p: paceOf(s) })).filter((x) => x.p.behind && (x.p.forecast ?? 0) < x.p.monthTarget * 0.9) : [];
  // 급한 것(빨강)을 먼저: 매출 급감·재고 부족·현금 부족. 나머지(노랑)는 소비기한·미입력·목표·원가율.
  const items: { key: string; lv: "bad" | "warn"; body: React.ReactNode }[] = [
    ...alerts.filter((a) => a.text.includes("낮음")).map((a, i) => ({ key: `drop-${i}`, lv: "bad" as const, body: <span>{a.text}</span> })),
    ...(low.length ? [{ key: "low", lv: "bad" as const, body: <><span>안전재고 미만 {low.length}개 품목: {low.slice(0, 4).map((i) => i.name).join(", ")}</span> <Link href="/tablehub/inventory" className="th-strong">발주 제안 보기</Link></> }] : []),
    ...cashBad.map((c) => ({ key: c.id, lv: (c.diff < 0 ? "bad" : "warn") as "bad" | "warn", body: <><span>{names[c.storeId]} {md(c.date)} 현금 {c.diff > 0 ? "남음" : "부족"} {Math.abs(c.diff).toLocaleString("ko-KR")}원{c.memo ? ` · ${c.memo}` : " · 사유 없음"}</span> <Link href={`/tablehub/ledger?close=${c.date}&store=${c.storeId}`} className="th-strong">확인</Link></> })),
    ...(expiring.length ? [{ key: "exp", lv: "warn" as const, body: <span>소비기한 3일 이내 {expiring.length}개 품목: {expiring.slice(0, 4).map((i) => i.name).join(", ")}</span> }] : []),
    ...missing.map((m) => ({ key: `miss-${m.storeId}`, lv: "warn" as const, body: <><span>{names[m.storeId]} 매출 미입력 {m.dates.length}일: {m.dates.map(md).join(", ")}</span> <Link href={`/tablehub/ledger?close=${m.dates[m.dates.length - 1]}&store=${m.storeId}`} className="th-strong">마감 입력</Link></> })),
    ...paceBad.map(({ s, p }) => ({ key: `pace-${s}`, lv: "warn" as const, body: <><span>{names[s]} 월 목표 미달 예상: 월말 {man(p.forecast ?? 0)}원 / 목표 {man(p.monthTarget)}원 · 남은 {p.left}일 하루 {man(p.needPerDay)}원 필요{p.source === "pos" ? " (POS 원본 기준)" : ""}</span> <Link href="/tablehub/analysis" className="th-strong">분석</Link></> })),
    ...alerts.filter((a) => !a.text.includes("낮음")).map((a, i) => ({ key: `al-${i}`, lv: "warn" as const, body: <span>{a.text}</span> })),
  ];
  const badN = items.filter((x) => x.lv === "bad").length;

  const chart = dailySales(txs, th.storeIds, addDays(th.today, -6), th.today);
  const peak = Math.max(1, ...chart.map((c) => Math.max(c.sales, c.expense)));
  const resv = th.of<Reservation>("reservation").filter((r) => r.date === th.today && r.status === "확정").sort((a, b) => a.time.localeCompare(b.time));
  const checks = th.of<CheckItem>("checkItem").filter((c) => c.date === th.today);
  const comp = completion(checks);
  const mix = pos ? posChannelList(pos) : channelMix(sum.byChannel);
  const months = monthlySalesWithPos(monthlySales(txs, th.storeIds, th.today.slice(0, 7), 12), posRecords, th.storeIds);
  const monthsShown = months.slice(Math.max(0, months.findIndex((m) => m.sales > 0 || m.expense > 0)));
  const split = pos ? posSalesSplit(pos) : salesSplit(txs, th.storeIds, from, to);
  const share = (v: number) => (split.total > 0 ? Math.round((v / split.total) * 1000) / 10 : 0);

  const noLoc = th.storeIds.filter((s) => th.settings(s).lat == null);
  const noTel = th.storeIds.filter((s) => !th.settings(s).ownerPhones?.trim());

  // 홈 최상단 「어제 · 이번 주 · 이번 달」 3대 핵심 지표(모바일) — 각 카드에 매출 · 진짜 남은 돈(추정) · 전주/전월 대비 %.
  // 숫자는 장부(tx)·인건비 추정에서 계산하고, 이번 달은 POS 월별종합이 있으면 POS 실매출을 쓴다(이중 합산 없음).
  const todaySum = daily[6];
  const lastWeekSum = summarize({ ...sumInput, fixed: [], from: sameWeekdayLastWeek(th.today), to: sameWeekdayLastWeek(th.today), storeIds: th.storeIds });
  const kpi = buildHomeKpi({
    today: th.today,
    summaryOf: (f, t) => summarize({ ...sumInput, from: f, to: t, storeIds: th.storeIds, laborByStore: laborOf(th.storeIds, f, t) }),
    posMonthNetOf: (month) => {
      const base = `${month}-01`;
      // POS 기록이 선택한 매장 범위를 모두 덮는 달만 POS 실매출을 쓴다(일부 매장만 POS 면 장부 매출로 계산).
      if (!posPeriodCoverage(posRecords, th.storeIds, "월", base).full) return null;
      const r = posPeriodTotals(posRecords, th.storeIds, "월", base);
      return r ? r.net : null;
    },
  });
  const snapshot = {
    dateLabel: dateLabelKo(th.today),
    todaySales: todaySum.sales,
    todayProfit: todaySum.profit,
    hasTodaySales: todaySum.salesCount > 0 && todaySum.sales > 0,
    lastWeekSales: lastWeekSum.sales,
    wowDiff: wowPct(todaySum.sales, lastWeekSum.sales),
    hasAnyData: hasStoreData(txs, posRecords, th.storeIds),
    kpi,
  };
  const setup = th.mode === "live" && th.can.settings ? [
    noLoc.length ? { text: `매장 위치 미등록 ${noLoc.length}곳`, sub: `${noLoc.map((s) => names[s]).join(", ")} · 등록해야 직원이 출퇴근을 기록할 수 있습니다`, href: "/tablehub/settings?tab=loc", cta: "위치 등록" } : null,
    noTel.length ? { text: `알림 받을 번호 미등록 ${noTel.length}곳`, sub: `${noTel.map((s) => names[s]).join(", ")} · 예약·가입 신청 문자를 받을 번호입니다`, href: "/tablehub/settings", cta: "번호 등록" } : null,
    !th.sms ? { text: "문자 발송 설정 없음", sub: "솔라피 키·발신번호가 없어 예약 접수 문자와 아침 리포트가 나가지 않습니다", href: "/tablehub/settings", cta: "안내 보기" } : null,
  ].filter((x): x is { text: string; sub: string; href: string; cta: string } => !!x) : [];

  return (
    <>
      {/* 체험 계정 배너: 무료 체험이 D-5 이내(25일 차~)거나 끝났을 때만 30일 성과 리포트 카드를 강조해 맨 위에 보여 준다. */}
      {canLedger && <TrialReportBanner />}
      {/* 조건부 1회 자동 팝업 — 첫 진입·새 달·새 빨간펜 항목이 생겼을 때만. 기존 버튼으로 언제든 다시 열 수 있다. */}
      {canLedger && <RedpenAutoPopup />}
      {/* 서류 만료(보건증·영업신고증·위생교육) D-30 이하·만료가 있을 때만 맨 위에 compact 배지로 강조 */}
      <ComplianceAlertBanner />
      {canLedger ? <HomeSnapshot {...snapshot} /> : <LedgerLocked showHome={false} note="장부·매출 요약은 대표 권한만 열람할 수 있습니다. 오늘 할 일·예약·체크리스트는 아래에서 그대로 쓸 수 있습니다." />}
      <div className="th-hero">
        <div className="th-eyebrow">YOUR DAILY OPERATIONS, BEAUTIFULLY CONNECTED</div>
        <h1>매장의 오늘을 한눈에.</h1>
        <p>작은 기록이 모여, 더 좋은 매장의 내일을 만듭니다.</p>
        <div className="th-heroline th-actions">
          {canLedger && <Seg value={period} options={PERIODS} onChange={setPeriod} />}
          {canLedger && <ClosingReceiptTrigger />}
          {canLedger && <RedpenDiagnosticTrigger />}
          <CaptureShare name="대시보드" />
          {canLedger && <Link className="th-btn pri" href="/tablehub/ledger?import=1">매출 가져오기</Link>}
        </div>
        <div className="th-heroline"><b>{th.storeIds.length === 1 ? storeName(th.storeIds[0]) : th.scope === "all" ? "전체 매장" : storeName(th.scope)}</b>{canLedger && <span className="th-meta">{period}간 · {from === to ? from : `${from} — ${to}`} · 기준일 {th.today}</span>}</div>
      </div>

      {/* 기록이 하나도 없는 새 매장에는 목표 미달 같은 경고를 띄우지 않는다(위 시작 안내로 충분). */}
      {canLedger && snapshot.hasAnyData && items.length > 0 && (
        <div className="th-card" style={{ marginBottom: 16 }}>
          <div className="th-cardhead"><h2>확인이 필요한 항목</h2><span className="th-actions">{badN > 0 && <span className="th-tag bad">긴급 {badN}</span>}<span className="th-tag warn">{items.length}건</span></span></div>
          <div className="th-alerts">
            {items.map((x) => <div key={x.key} className={`th-alert ${x.lv}`}>{x.body}</div>)}
          </div>
        </div>
      )}

      {/* POS 월별 원본(FirstPOS 월별종합) 요약 — 일 주간일 때도 첫 화면에서 연간·당월 매출이 바로 보이게 확인 항목 바로 아래에 둡니다. */}
      {canLedger && <PosMonthSummaryCard />}

      {setup.length > 0 && (
        <div className="th-card th-setup" data-nocapture="">
          <div className="th-cardhead"><h2>먼저 끝낼 설정 {setup.length}건</h2><span className="th-muted th-small">끝내면 이 안내는 사라집니다</span></div>
          <div className="th-list">{setup.map((x) => <div className="th-row" key={x.text}><div className="grow"><span className="th-strong">{x.text}</span><div className="th-muted th-small">{x.sub}</div></div><Link className="th-btn sm" href={x.href}>{x.cta}</Link></div>)}</div>
        </div>
      )}
      <div className="th-grid c4">
        {canLedger && (<>
        <Kpi lead icon={ICON.wallet} label="총 매출"
          badge={posGap ? <span className="th-tag warn" style={{ background: "var(--warn-bg)", color: "var(--warn)" }}>일별 POS 미연동</span> : pos ? <span className="th-tag">POS 원본 반영</span> : posPartial ? <span className="th-tag">장부 기준</span> : undefined}
          value={numText(sum.sales)} unit="원"
          sub={posGap ? <>월 합계 {man(dailyCov!.posNet)}원 (POS) · 일별 매출 입력 필요</> : pos ? <><Delta v={diff} /> · {pos.label} POS 월별종합</> : <><Delta v={diff} />{posPartial ? ` · POS 기록 ${posCov!.posStores.length}/${th.storeIds.length}개 매장만 · 장부 기준` : ""}</>}
          spark={pos || posGap ? undefined : daily.map((d) => d.sales)} />
        <Kpi icon={ICON.receipt} label="총 비용(추정)" value={numText(sum.sales - sum.profit)} unit="원"
          sub={posGap ? <>장부 지출 기준 · 식자재 원가율 보류</> : <><Delta v={costDiff} bad="up" /> · 식자재 원가율 {rateText(sum.costRate, sum.sales)}{pos ? " · 지출은 장부 기준" : ""}</>}
          spark={pos || posGap ? undefined : daily.map((d) => d.sales - d.profit)} />
        <Kpi icon={ICON.trend} label="영업이익(추정)" value={posGap ? "산출 보류" : numText(sum.profit)} unit={posGap ? undefined : "원"} tone={posGap ? undefined : sum.profit >= 0 ? "pos" : "neg"}
          sub={posGap ? <>일별 매출 미입력 · 입력하면 산출합니다</> : <><Delta v={profitDiff} /> · 영업이익률 {rateText(sum.profitRate, sum.sales)}</>}
          spark={pos || posGap ? undefined : daily.map((d) => d.profit)} />
        </>)}
        <Kpi icon={ICON.calendar} label="오늘의 예약" value={String(resv.length)} unit="건" sub={`예약 인원 ${resv.reduce((a, r) => a + r.party, 0)}명 · 확정 기준`} spark={resvDaily} />
      </div>

      {canLedger && (raw.fixedSkipped > 0 || raw.nonOpCount > 0) && (
        <div className="th-card th-small" style={{ marginTop: 16, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
          {raw.fixedSkipped > 0 && (
            <div className="th-muted">고정비 추정 {raw.fixedSkipped.toLocaleString("ko-KR")}원은 장부의 실제 임대료·관리비·공과금 지출과 겹쳐 더하지 않았습니다(이중 합산 방지).</div>
          )}
          {raw.nonOpCount > 0 && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <span>비영업 출금 <b className="th-strong">{raw.nonOpCount}건 · {raw.nonOpAmount.toLocaleString("ko-KR")}원</b> {includeNonOp ? "포함" : "제외"}</span>
              <button type="button" className="th-btn sm" aria-pressed={includeNonOp} onClick={() => setIncludeNonOp((v) => !v)}>{includeNonOp ? "제외하기" : "포함해 보기"}</button>
            </div>
          )}
        </div>
      )}

      {canLedger && (
      <div className="th-grid c2">
        <div className="th-card">
          <div className="th-cardhead"><div><h2>매출 흐름</h2><div className="th-muted th-small">최근 7일 매출과 지출을 비교해 보세요.</div></div><span className="th-legend"><span><i />매출</span><span><i className="e" />매입·지출</span></span></div>
          <LineChart data={chart} />
          <div className="th-small th-muted" style={{ display: "flex", justifyContent: "space-between", marginTop: 10, gap: 10, flexWrap: "wrap" }}><span>{posGap ? "일별 POS 미연동 · 장부에 입력한 매출만 표시" : "입력·가져오기 한 장부 기준"}</span><Link href="/tablehub/ledger" style={{ color: "var(--ink)" }}>장부 자세히 보기 →</Link></div>
        </div>
        <div className="th-card">
          <div className="th-cardhead"><h2>채널별 매출</h2><span className="th-muted th-small">{pos ? "POS 원본 · 기간 합계" : "기간 합계"}</span></div>
          {mix.length === 0 ? <div className="th-empty">기간 내 매출이 없습니다</div> : mix.map((m) => (
            <div key={m.channel} style={{ marginBottom: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><span>{m.channel}</span><span className="th-muted">{m.amount.toLocaleString("ko-KR")}원 · {m.share}%</span></div>
              <div className="th-bar"><i style={{ width: `${m.share}%` }} /></div>
            </div>
          ))}
        </div>
      </div>
      )}

      {canLedger && (
      <div className="th-grid c2">
        <div className="th-card">
          <div className="th-cardhead"><div><h2>월별 매출 추이</h2><div className="th-muted th-small">최근 {monthsShown.length}개월 · 아래 숫자는 전월 대비{monthsShown.some((m) => m.pos) ? " · POS 원본이 있는 달은 POS 실매출" : ""}</div></div><Link className="th-small" href="/tablehub/pnl" style={{ color: "var(--ink)" }}>손익 보기 →</Link></div>
          {monthsShown.every((m) => m.sales === 0) ? <div className="th-empty">아직 매출 기록이 없습니다</div> : <MonthBars data={monthsShown} current={th.today.slice(0, 7)} />}
          <div className="th-small th-muted" style={{ marginTop: 8 }}>이번 달은 오늘까지의 누적이라 전월 대비를 표시하지 않습니다.</div>
        </div>
        <div className="th-card">
          <div className="th-cardhead"><h2>홀·배달, 결제수단</h2><span className="th-muted th-small">{pos ? "POS 원본 · 기간 합계" : "기간 합계"}</span></div>
          {split.total === 0 ? <div className="th-empty">기간 내 매출이 없습니다</div> : (
            <>
              <div className="th-split"><i style={{ width: `${share(split.hall)}%` }} /><i className="b" style={{ width: `${share(split.delivery)}%` }} /></div>
              <div className="th-splitleg">
                <div><span><i />홀·포장</span><b>{split.hall.toLocaleString("ko-KR")}원</b><em>{share(split.hall)}%</em></div>
                <div><span><i className="b" />배달</span><b>{split.delivery.toLocaleString("ko-KR")}원</b><em>{share(split.delivery)}%</em></div>
              </div>
              <div className="th-paygrid">
                {(["카드", "현금", "배달앱", "기타"] as const).map((k) => <div key={k}><span>{k}</span><b>{split.pay[k].toLocaleString("ko-KR")}</b><em>{share(split.pay[k])}%</em></div>)}
              </div>
              <div className="th-small th-muted" style={{ marginTop: 8 }}>{pos ? "POS 월별종합의 채널·결제수단 구분 기준입니다." : "결제수단은 입력·가져온 자료에 적힌 값 기준입니다. 「일 매출 마감」으로 적으면 카드·현금이 정확히 나뉩니다."}</div>
            </>
          )}
        </div>
      </div>
      )}

      {canLedger && (<>
      <div className="th-sectitle"><h2>우리 매장<span>{th.storeIds.length}곳 · 기간 매출과 목표 달성</span></h2>{th.can.settings && <Link className="th-small" href="/tablehub/settings">목표 설정 →</Link>}</div>
      <div style={{ marginBottom: 16 }}>
        <div className="th-grid c4">
          {STORES.filter((s) => th.storeIds.includes(s.id)).map((s) => {
            const st = th.settings(s.id);
            const pm = posMonthOf(s.id);
            const t = targetStatus(txs, s.id, th.today, st.dailyTarget, pm ? { net: pm.net, businessDays: pm.businessDays } : null, st.monthlyTarget);
            const pace = paceOf(s.id);
            const storePos = posKind ? posPeriodTotals(posRecords, [s.id], posKind, th.today) : null;
            const scov = posKind ? null : posDailyCoverage(posRecords, [s.id], from, to, th.today, txs);
            const ps = summarize({ ...sumInput, fixed: [], from, to, storeIds: [s.id] });
            const storeSales = storePos ? storePos.net : ps.sales;
            return (
              <div key={s.id} className={`th-card th-store sc-${s.id}`}>
                <div className="top"><div className={`th-mark m-${s.id}`}>{s.mark}</div><span className="arrow" aria-hidden="true">↗</span></div>
                <div className="en">{s.en}</div>
                <div className="nm">{s.name}</div>
                <div className="th-muted th-small">{s.concept}</div>
                <div className="foot"><span className="th-muted th-small">기간 매출{storePos ? " · POS 원본" : scov?.gap ? " · 일별 POS 미연동" : ""}</span><b>{storeSales.toLocaleString("ko-KR")}<small className="th-muted" style={{ fontSize: 12, fontWeight: 400 }}> 원</small></b></div>
                {scov?.gap && <div className="th-small th-muted">월 POS 합계 {man(scov.posNet)}원 · 일별 매출 입력 필요</div>}
                {st.dailyTarget > 0 || (st.monthlyTarget ?? 0) > 0 ? (
                  <>
                    <div className="th-small th-muted" style={{ display: "flex", justifyContent: "space-between" }}><span>오늘 {t.rate}%</span><span>월 누적 {t.monthRate}%</span></div>
                    <div className={`th-bar${t.rate >= 100 ? " good" : ""}`}><i style={{ width: `${Math.min(100, t.rate)}%` }} /></div>
                    {(st.targetHall || st.targetDelivery) ? (() => { const d = daySplit(txs, s.id, th.today); const r = (v: number, tg?: number) => (tg ? `${Math.round((v / tg) * 100)}%` : "—"); return <div className="th-small th-muted" style={{ marginTop: 4 }}>오늘 홀 {man(d.hall)}/{man(st.targetHall ?? 0)} ({r(d.hall, st.targetHall)}) · 배달 {man(d.delivery)}/{man(st.targetDelivery ?? 0)} ({r(d.delivery, st.targetDelivery)})</div>; })() : null}
                    <div className="th-small th-muted" style={{ marginTop: 4 }}>월말 예상 {pace.forecast == null ? "—" : `${man(pace.forecast)}원`} / 목표 {man(pace.monthTarget)}원</div>
                    {pace.behind && <div className="th-pace">이 속도면 목표에 {man(pace.monthTarget - (pace.forecast ?? 0))}원 모자랍니다 · 남은 {pace.left}일 하루 {man(pace.needPerDay)}원 필요</div>}
                    {!pace.behind && pace.forecast != null && pace.gap === 0 && <div className="th-pace good">이번 달 목표 달성</div>}
                  </>
                ) : <div className="th-small th-muted" style={{ marginTop: 6 }}>일 매출 목표 미설정</div>}
              </div>
            );
          })}
        </div>
      </div>
      </>)}

      <Link href="/tablehub/channels" className="th-card th-hub">
        <span className="ico" aria-hidden="true">{ICON.store}</span>
        <span className="grow"><b>흩어진 채널, 한곳에서 간편하게.</b><span className="th-muted th-small">배달부터 예약, 플레이스와 SNS까지 바로 연결하세요.</span></span>
        <span className="th-btn sm">채널 허브 ↗</span>
      </Link>

      <div className="th-grid c2">
        <div className="th-card">
          <div className="th-cardhead"><h2>오늘의 할 일</h2><span className="th-muted th-small">{comp.done} / {comp.total} 완료</span></div>
          {checks.length === 0 ? <div className="th-empty">오늘 등록된 업무가 없습니다</div> : (
            <div className="th-list">
              {checks.slice(0, 6).map((c) => (
                <div className="th-row" key={c.id}>
                  <div className="grow" style={{ textDecoration: c.done ? "line-through" : "none", color: c.done ? "var(--sub)" : undefined }}>{c.title}<div className="th-muted th-small">{storeName(c.storeId)}</div></div>
                  {c.priority && !c.done && <span className="th-tag warn">우선</span>}
                  {c.done && <span className="th-tag good">완료</span>}
                </div>
              ))}
            </div>
          )}
          <div style={{ marginTop: 10 }}><Link className="th-btn sm" href="/tablehub/checklist">전체 체크리스트</Link></div>
        </div>
        <div className="th-card">
          <div className="th-cardhead"><h2>오늘 예약</h2><span className="th-muted th-small">{resv.length}건 · {resv.reduce((a, r) => a + r.party, 0)}명</span></div>
          {resv.length === 0 ? <div className="th-empty">오늘 확정된 예약이 없습니다</div> : (
            <div className="th-list">
              {resv.slice(0, 6).map((r) => (
                <div className="th-row" key={r.id}>
                  <b style={{ width: 48 }}>{r.time}</b>
                  <div className="grow">{r.name[0]}○○ {r.party}명<div className="th-muted th-small">{storeName(r.storeId)}</div></div>
                  <span className="th-tag">{r.channel}</span>
                </div>
              ))}
            </div>
          )}
          <div style={{ marginTop: 10 }}><Link className="th-btn sm" href="/tablehub/reservations">예약 전체 보기</Link></div>
        </div>
      </div>
    </>
  );
}
