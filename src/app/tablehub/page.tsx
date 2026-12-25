"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useTh } from "@th/lib/store";
import { Kpi, LineChart, MonthBars, Seg } from "@th/components/ui";
import { CaptureShare } from "@th/components/Capture";
import { STORES, storeName } from "@th/lib/stores";
import { addDays, channelMix, dailySales, daysInMonth, detectAlerts, man, monthlySales, periodRange, salesSplit, rangeDays, summarize, targetStatus, type Period } from "@th/lib/finance";
import { estimateLabor } from "@th/lib/payroll";
import { expiringSoon } from "@th/lib/inventory";
import { completion } from "@th/lib/checklist";
import { cashOff, missingCloses } from "@th/lib/close";
import { daySplit, targetPace } from "@th/lib/insight";
import type { Attendance, CashCount, CheckItem, FixedCost, Ingredient, Reservation, Shift, Staff, StoreId, Tx } from "@th/lib/types";

const PERIODS: Period[] = ["일", "주", "월", "년"];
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
  const [period, setPeriod] = useState<Period>("일");
  const txs = th.all<Tx>("tx");
  const { from, to } = periodRange(period, th.today);
  const names = useMemo(() => Object.fromEntries(STORES.map((s) => [s.id, s.name])), []);

  const laborOf = (ids: StoreId[], f: string, t: string) => Object.fromEntries(ids.map((s) => [s, estimateLabor(th.all<Staff>("staff").filter((x) => x.storeId === s), th.all<Attendance>("attendance"), th.all<Shift>("shift"), f, t, daysInMonth)]));
  const sum = summarize({ txs, fixed: th.all<FixedCost>("fixed"), from, to, storeIds: th.storeIds, laborByStore: laborOf(th.storeIds, from, to) });
  const span = rangeDays(from, to);
  const prev = summarize({ txs, fixed: [], from: addDays(from, -span), to: addDays(from, -1), storeIds: th.storeIds });
  const diff = prev.sales > 0 ? Math.round(((sum.sales - prev.sales) / prev.sales) * 1000) / 10 : null;

  const yesterday = addDays(th.today, -1);
  const alerts = [...detectAlerts(txs, th.storeIds.map(th.settings), yesterday, names),
    ...detectAlerts(txs, th.storeIds.map(th.settings), th.today, names).filter((a) => a.text.includes("낮음"))];
  const expiring = expiringSoon(th.of<Ingredient>("ingredient"), th.today);
  const low = th.of<Ingredient>("ingredient").filter((i) => i.stock < i.safety);

  const missing = missingCloses(txs, th.storeIds, th.today, 7);
  const cashBad = th.of<CashCount>("cashcount").filter((c) => c.date >= addDays(th.today, -7) && cashOff(c)).sort((a, b) => b.date.localeCompare(a.date));
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  const paceBad = Number(th.today.slice(8, 10)) >= 8 ? th.storeIds.map((s) => ({ s, p: targetPace(txs, s, th.today, th.settings(s).dailyTarget) })).filter((x) => x.p.behind && (x.p.forecast ?? 0) < x.p.monthTarget * 0.9) : [];
  const extra = missing.length + cashBad.length + paceBad.length;

  const chart = dailySales(txs, th.storeIds, addDays(th.today, -6), th.today);
  const peak = Math.max(1, ...chart.map((c) => Math.max(c.sales, c.expense)));
  const resv = th.of<Reservation>("reservation").filter((r) => r.date === th.today && r.status === "확정").sort((a, b) => a.time.localeCompare(b.time));
  const checks = th.of<CheckItem>("checkItem").filter((c) => c.date === th.today);
  const comp = completion(checks);
  const mix = channelMix(sum.byChannel);
  const months = monthlySales(txs, th.storeIds, th.today.slice(0, 7), 12);
  const monthsShown = months.slice(Math.max(0, months.findIndex((m) => m.sales > 0 || m.expense > 0)));
  const split = salesSplit(txs, th.storeIds, from, to);
  const share = (v: number) => (split.total > 0 ? Math.round((v / split.total) * 1000) / 10 : 0);

  const noLoc = th.storeIds.filter((s) => th.settings(s).lat == null);
  const noTel = th.storeIds.filter((s) => !th.settings(s).ownerPhones?.trim());
  const setup = th.mode === "live" && th.can.settings ? [
    noLoc.length ? { text: `매장 위치 미등록 ${noLoc.length}곳`, sub: `${noLoc.map((s) => names[s]).join(", ")} · 등록해야 직원이 출퇴근을 기록할 수 있습니다`, href: "/tablehub/settings?tab=loc", cta: "위치 등록" } : null,
    noTel.length ? { text: `알림 받을 번호 미등록 ${noTel.length}곳`, sub: `${noTel.map((s) => names[s]).join(", ")} · 예약·가입 신청 문자를 받을 번호입니다`, href: "/tablehub/settings", cta: "번호 등록" } : null,
    !th.sms ? { text: "문자 발송 설정 없음", sub: "솔라피 키·발신번호가 없어 예약 접수 문자와 아침 리포트가 나가지 않습니다", href: "/tablehub/settings", cta: "안내 보기" } : null,
  ].filter((x): x is { text: string; sub: string; href: string; cta: string } => !!x) : [];

  return (
    <>
      <div className="th-hero">
        <div className="th-eyebrow">YOUR DAILY OPERATIONS, BEAUTIFULLY CONNECTED</div>
        <h1>매장의 오늘을 한눈에.</h1>
        <p>작은 기록이 모여, 더 좋은 매장의 내일을 만듭니다.</p>
        <div className="th-heroline th-actions">
          <Seg value={period} options={PERIODS} onChange={setPeriod} />
          <CaptureShare name="대시보드" />
          <Link className="th-btn pri" href="/tablehub/ledger?import=1">매출 가져오기</Link>
        </div>
        <div className="th-heroline"><b>{th.storeIds.length === 1 ? storeName(th.storeIds[0]) : th.scope === "all" ? "전체 매장" : storeName(th.scope)}</b><span className="th-meta">{period}간 · {from === to ? from : `${from} — ${to}`} · 기준일 {th.today}</span></div>
      </div>

      {(alerts.length > 0 || expiring.length > 0 || low.length > 0 || extra > 0) && (
        <div className="th-card" style={{ marginBottom: 16 }}>
          <div className="th-cardhead"><h2>확인이 필요한 항목</h2><span className="th-tag warn">{alerts.length + extra + (expiring.length ? 1 : 0) + (low.length ? 1 : 0)}건</span></div>
          <div className="th-alerts">
            {missing.map((m) => (
              <div key={`miss-${m.storeId}`} className="th-alert"><span>{names[m.storeId]} 매출 미입력 {m.dates.length}일: {m.dates.map(md).join(", ")}</span> <Link href={`/tablehub/ledger?close=${m.dates[m.dates.length - 1]}&store=${m.storeId}`} className="th-strong">마감 입력</Link></div>
            ))}
            {cashBad.map((c) => (
              <div key={c.id} className="th-alert"><span>{names[c.storeId]} {md(c.date)} 현금 {c.diff > 0 ? "남음" : "부족"} {Math.abs(c.diff).toLocaleString("ko-KR")}원{c.memo ? ` · ${c.memo}` : " · 사유 없음"}</span> <Link href={`/tablehub/ledger?close=${c.date}&store=${c.storeId}`} className="th-strong">확인</Link></div>
            ))}
            {paceBad.map(({ s, p }) => <div key={`pace-${s}`} className="th-alert"><span>{names[s]} 월 목표 미달 예상: 월말 {man(p.forecast ?? 0)}원 / 목표 {man(p.monthTarget)}원 · 남은 {p.left}일 하루 {man(p.needPerDay)}원 필요</span> <Link href="/tablehub/analysis" className="th-strong">분석</Link></div>)}
            {alerts.map((a, i) => <div key={i} className="th-alert">{a.text}</div>)}
            {low.length > 0 && <div className="th-alert">안전재고 미만 {low.length}개 품목: {low.slice(0, 4).map((i) => i.name).join(", ")} <Link href="/tablehub/inventory" className="th-strong">발주 제안 보기</Link></div>}
            {expiring.length > 0 && <div className="th-alert">소비기한 3일 이내 {expiring.length}개 품목: {expiring.slice(0, 4).map((i) => i.name).join(", ")}</div>}
          </div>
        </div>
      )}

      {setup.length > 0 && (
        <div className="th-card th-setup" data-nocapture="">
          <div className="th-cardhead"><h2>먼저 끝낼 설정 {setup.length}건</h2><span className="th-muted th-small">끝내면 이 안내는 사라집니다</span></div>
          <div className="th-list">{setup.map((x) => <div className="th-row" key={x.text}><div className="grow"><span className="th-strong">{x.text}</span><div className="th-muted th-small">{x.sub}</div></div><Link className="th-btn sm" href={x.href}>{x.cta}</Link></div>)}</div>
        </div>
      )}
      <div className="th-grid c4">
        <Kpi lead icon={ICON.wallet} label="총 매출" value={sum.sales.toLocaleString("ko-KR")} unit="원" sub={diff == null ? "직전 기간 자료 없음" : <span className={diff >= 0 ? "th-pos" : "th-neg"}>직전 기간 대비 {diff >= 0 ? "+" : ""}{diff}%</span>} />
        <Kpi icon={ICON.receipt} label="총 비용(추정)" value={(sum.sales - sum.profit).toLocaleString("ko-KR")} unit="원" sub={`매입·수수료·인건비·고정비 · 원가율 ${sum.costRate.toFixed(1)}%`} />
        <Kpi icon={ICON.trend} label="영업이익(추정)" value={sum.profit.toLocaleString("ko-KR")} unit="원" tone={sum.profit >= 0 ? "pos" : "neg"} sub={`이익률 ${sum.profitRate}% · 세금 미반영`} />
        <Kpi icon={ICON.calendar} label="오늘의 예약" value={String(resv.length)} unit="건" sub={`예약 인원 ${resv.reduce((a, r) => a + r.party, 0)}명 · 확정 기준`} />
      </div>

      <div className="th-grid c2">
        <div className="th-card">
          <div className="th-cardhead"><div><h2>매출 흐름</h2><div className="th-muted th-small">최근 7일 매출과 지출을 비교해 보세요.</div></div><span className="th-legend"><span><i />매출</span><span><i className="e" />매입·지출</span></span></div>
          <LineChart data={chart} />
          <div className="th-small th-muted" style={{ display: "flex", justifyContent: "space-between", marginTop: 10, gap: 10, flexWrap: "wrap" }}><span>입력·가져오기 한 장부 기준</span><Link href="/tablehub/ledger" style={{ color: "var(--ink)" }}>장부 자세히 보기 →</Link></div>
        </div>
        <div className="th-card">
          <div className="th-cardhead"><h2>채널별 매출</h2><span className="th-muted th-small">기간 합계</span></div>
          {mix.length === 0 ? <div className="th-empty">기간 내 매출이 없습니다</div> : mix.map((m) => (
            <div key={m.channel} style={{ marginBottom: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><span>{m.channel}</span><span className="th-muted">{m.amount.toLocaleString("ko-KR")}원 · {m.share}%</span></div>
              <div className="th-bar"><i style={{ width: `${m.share}%` }} /></div>
            </div>
          ))}
        </div>
      </div>

      <div className="th-grid c2">
        <div className="th-card">
          <div className="th-cardhead"><div><h2>월별 매출 추이</h2><div className="th-muted th-small">최근 {monthsShown.length}개월 · 아래 숫자는 전월 대비</div></div><Link className="th-small" href="/tablehub/pnl" style={{ color: "var(--ink)" }}>손익 보기 →</Link></div>
          {monthsShown.every((m) => m.sales === 0) ? <div className="th-empty">아직 매출 기록이 없습니다</div> : <MonthBars data={monthsShown} current={th.today.slice(0, 7)} />}
          <div className="th-small th-muted" style={{ marginTop: 8 }}>이번 달은 오늘까지의 누적이라 전월 대비를 표시하지 않습니다.</div>
        </div>
        <div className="th-card">
          <div className="th-cardhead"><h2>홀·배달, 결제수단</h2><span className="th-muted th-small">기간 합계</span></div>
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
              <div className="th-small th-muted" style={{ marginTop: 8 }}>결제수단은 입력·가져온 자료에 적힌 값 기준입니다. 「일 매출 마감」으로 적으면 카드·현금이 정확히 나뉩니다.</div>
            </>
          )}
        </div>
      </div>

      <div className="th-sectitle"><h2>우리 매장<span>{th.storeIds.length}곳 · 기간 매출과 목표 달성</span></h2>{th.can.settings && <Link className="th-small" href="/tablehub/settings">목표 설정 →</Link>}</div>
      <div style={{ marginBottom: 16 }}>
        <div className="th-grid c4">
          {STORES.filter((s) => th.storeIds.includes(s.id)).map((s) => {
            const st = th.settings(s.id);
            const t = targetStatus(txs, s.id, th.today, st.dailyTarget);
            const pace = targetPace(txs, s.id, th.today, st.dailyTarget);
            const ps = summarize({ txs, fixed: [], from, to, storeIds: [s.id] });
            return (
              <div key={s.id} className="th-card th-store">
                <div className="top"><div className={`th-mark m-${s.id}`}>{s.mark}</div><span className="arrow" aria-hidden="true">↗</span></div>
                <div className="en">{s.en}</div>
                <div className="nm">{s.name}</div>
                <div className="th-muted th-small">{s.concept}</div>
                <div className="foot"><span className="th-muted th-small">기간 매출</span><b>{ps.sales.toLocaleString("ko-KR")}<small className="th-muted" style={{ fontSize: 12, fontWeight: 400 }}> 원</small></b></div>
                {st.dailyTarget > 0 ? (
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
