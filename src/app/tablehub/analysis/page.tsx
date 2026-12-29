"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useTh } from "@th/lib/store";
import { Empty, PageHead, Seg } from "@th/components/ui";
import { LedgerOnly } from "@th/components/LedgerOnly";
import { STORES, storeName } from "@th/lib/stores";
import { addDays, man } from "@th/lib/finance";
import { cashOff } from "@th/lib/close";
import { cashSummary, hourlySales, weekdaySales } from "@th/lib/insight";
import { PosMonthPanel } from "@th/components/PosMonthPanel";
import { MenuSalesPanel } from "@th/components/MenuSalesPanel";
import { HourlySalesPanel } from "@th/components/HourlySalesPanel";
import { PosExcelImport, type PosExcelImportHandle, type PosImported } from "@th/components/PosExcelImport";
import { RedpenDiagnosticTrigger } from "@th/components/RedpenDiagnostic";
import { ANALYSIS_DEFAULT_TAB, ANALYSIS_TABS, ANALYSIS_TAB_LABEL, analysisPosState, analysisTabFromQuery, initialAnalysisTab, type AnalysisTab } from "@th/lib/analysis";
import type { CashCount, PosHourly, PosMonth, Tx } from "@th/lib/types";
import { signedWonText, wonText } from "@th/lib/kpiLabels";

const RANGES = [{ v: "28", l: "최근 4주" }, { v: "56", l: "최근 8주" }, { v: "84", l: "최근 12주" }] as const;
const TABS = ANALYSIS_TABS;
// 탭 줄에는 사장님 말로 표시한다(「월별 종합(POS)」 → 「이번 달 마감」). 내부 값·주소는 그대로.
const TAB_OPTIONS = TABS.map((t) => ({ v: t, l: ANALYSIS_TAB_LABEL[t] }));
type Tab = AnalysisTab;

export default function AnalysisPage() { return <LedgerOnly><Analysis /></LedgerOnly>; }

function Analysis() {
  const th = useTh();
  const [range, setRange] = useState<(typeof RANGES)[number]["v"]>("56");
  const to = addDays(th.today, -1), from = addDays(th.today, -Number(range));
  const txs = th.all<Tx>("tx");
  const posMonths = th.all<PosMonth>("posmonth");
  const stores = STORES.filter((s) => th.storeIds.includes(s.id));
  const ids = stores.map((s) => s.id);
  // FirstPOS 시간대별 매출(poshourly)이 있으면 「요일·시간대」의 빈 시각 안내 대신 「시간대별」 탭으로 보내 준다.
  const hasPosHourly = th.all<PosHourly>("poshourly").some((r) => ids.includes(r.storeId));
  // posmonth 는 있는데 기간 안 일별 매출(tx) 날이 5일 미만이면 「요일·시간대」 평균이 비어 있다(sparseDaily).
  const posState = analysisPosState({ posMonths, txs, storeIds: ids, from, to });
  // 첫 진입 기본 탭: ?tab= 쿼리가 있으면 그 탭, 없으면 sparseDaily 일 때 「월별 종합(POS)」.
  // (Shell 이 준비된 뒤에 그리므로 window 는 처음 한 번만 읽는다)
  const [tab, setTab] = useState<Tab>(() => {
    if (typeof window === "undefined") return ANALYSIS_DEFAULT_TAB;
    return initialAnalysisTab(new URLSearchParams(window.location.search).get("tab"), { posMonths, txs, storeIds: ids, from, to });
  });
  // 같은 화면에서 링크로 ?tab= 이 바뀌면 그 탭으로 맞춘다(예: ?tab=posmonth 로 들어온 대시보드 링크).
  useEffect(() => {
    const next = analysisTabFromQuery(new URLSearchParams(window.location.search).get("tab"));
    if (next) setTab(next);
  }, []);

  const excelRef = useRef<PosExcelImportHandle>(null);
  function handleImported(r: PosImported) {
    // 월별종합은 월별 종합(POS) 탭, 일자별 매출은 요일·시간대 탭에 바로 보여 준다.
    if (r.kind === "monthly") setTab("월별 종합(POS)");
    else setTab("요일·시간대");
  }

  const dows = weekdaySales(txs, ids, from, to);
  const dowPeak = Math.max(1, ...dows.map((d) => d.avg));
  const open = dows.filter((d) => d.days > 0);
  const best = open.length ? open.reduce((a, b) => (b.avg > a.avg ? b : a)) : null;
  const worst = open.length > 1 ? open.reduce((a, b) => (b.avg < a.avg ? b : a)) : null;
  const hs = hourlySales(txs, ids, from, to);
  const hourPeak = Math.max(1, ...hs.hours.map((h) => h.total));
  const top3 = [...hs.hours].sort((a, b) => b.total - a.total).slice(0, 3).filter((h) => h.total > 0);
  const perStore = stores.map((s) => ({ s, d: weekdaySales(txs, [s.id], from, to) }));
  // 매장별 매출 구성: 기간 비중과 주별 누적(7일 단위, 최근 주가 오른쪽).
  const salesOf = (id: string, f: string, t: string) => txs.filter((x) => x.type === "매출" && x.storeId === id && x.date >= f && x.date <= t).reduce((a, x) => a + x.amount, 0);
  const mixTotal = stores.map((s) => ({ s, v: salesOf(s.id, from, to) }));
  const mixSum = mixTotal.reduce((a, x) => a + x.v, 0);
  const weeks = Array.from({ length: Math.ceil(Number(range) / 7) }, (_, i) => { const wt = addDays(to, -7 * i), wf = addDays(wt, -6); return { label: `${Number(wf.slice(5, 7))}/${Number(wf.slice(8))}`, parts: stores.map((s) => ({ s, v: salesOf(s.id, wf, wt) })) }; }).reverse()
    .filter((w, i, all) => all.slice(0, i + 1).some((x) => x.parts.some((p) => p.v > 0)));
  const weekPeak = Math.max(1, ...weeks.map((w) => w.parts.reduce((a, p) => a + p.v, 0)));
  const pctOf = (v: number) => (mixSum ? Math.round((v / mixSum) * 1000) / 10 : 0);

  const counts = th.all<CashCount>("cashcount").filter((c) => ids.includes(c.storeId) && c.date >= from && c.date <= th.today).sort((a, b) => b.date.localeCompare(a.date));
  const byStore = cashSummary(counts, (c) => c.storeId);
  const byWho = cashSummary(counts, (c) => c.createdBy || "기록자 미상");

  return (
    <>
      <PageHead eyebrow="SALES ANALYSIS" title="매출 분석" lead={`${from} — ${to} · 언제 매출이 몰리는지, 월별 흐름은 어떤지, 현금이 어디서 어긋나는지 봅니다. 요일·시간대·현금은 일별 장부 기준, 「이번 달 마감」은 POS 원본 기준입니다.`}>
        {tab === "요일·시간대" && <Seg value={range} options={RANGES as unknown as { v: typeof range; l: string }[]} onChange={setRange} />}
      </PageHead>

      {/* 새는 돈 3초 빨간펜 진단서 — 지난달 장부에서 기준을 넘긴 비중과 월 누수 추정을 빨간펜으로 짚는다 */}
      <div className="th-rp-banner">
        <div>
          <b>새는 돈 3초 빨간펜 진단서</b>
          <div className="sub">지난달 장부에서 기준을 넘긴 인건비·식자재·마케팅·임대 비중과 월 누수 추정을 빨간펜 세 줄로 짚어 드립니다.</div>
        </div>
        <RedpenDiagnosticTrigger label="빨간펜 진단서 열기" className="th-btn sm pri" />
      </div>

      {/* 매출 분석 상단: 탭 + POS 엑셀 올리기 하나(월별종합·일자별 매출 자동 인식) */}
      <div className="th-analbar">
        <Seg value={tab} options={TAB_OPTIONS} onChange={setTab} />
        <PosExcelImport ref={excelRef} onDone={handleImported} />
      </div>

      {tab === "시간대별" && (
        <>
          <div className="th-card" style={{ marginBottom: 12, padding: "12px 16px" }}>
            <div className="th-row" style={{ border: 0, padding: 0 }}>
              <div className="grow">
                <span className="th-strong">시간대별 매출 자동 수신</span>
                <div className="th-muted th-small">퍼스트포스 PC 예약 작업(<code>scripts/firstpos-sync</code>)이 당일매출상세현황(000183)의 영수 시각을 시간대별로 묶어 보내면 00~23시 막대와 피크타임이 자동으로 채워집니다.</div>
              </div>
              <Link href="/tablehub/settings?tab=pos" className="th-btn sm">연동 설정·주소</Link>
            </div>
          </div>
          <HourlySalesPanel />
        </>
      )}

      {tab === "월별 종합(POS)" && (
        <>
          <div className="th-card" style={{ marginBottom: 12, padding: "12px 16px" }}>
            <div className="th-row" style={{ border: 0, padding: 0 }}>
              <div className="grow">
                <span className="th-strong">POS 자동 연동 안내(실시간 API 수신)</span>
                <div className="th-muted th-small">PC 예약 작업(<code>scripts/firstpos-sync</code>)이 매일 일별·월별·메뉴별 매출을 보내면 이 탭과 장부에 자동으로 반영됩니다.</div>
              </div>
              <Link href="/tablehub/settings?tab=pos" className="th-btn sm">연동 설정·주소</Link>
            </div>
          </div>
          <PosMonthPanel />
        </>
      )}

      {tab === "메뉴별 판매량" && (
        <>
          <div className="th-card" style={{ marginBottom: 12, padding: "12px 16px" }}>
            <div className="th-row" style={{ border: 0, padding: 0 }}>
              <div className="grow">
                <span className="th-strong">메뉴별 판매 자동 수신</span>
                <div className="th-muted th-small">퍼스트포스 PC 예약 작업(<code>scripts/firstpos-sync</code>)이 매일 메뉴별 판매를 보내면 이 탭에 순위·매출 비중이 자동으로 쌓입니다.</div>
              </div>
              <Link href="/tablehub/settings?tab=pos" className="th-btn sm">연동 설정·주소</Link>
            </div>
          </div>
          <MenuSalesPanel />
        </>
      )}

      {tab === "요일·시간대" && (
        <>
          {posState.sparseDaily && (
            <div className="th-poshint" role="status">
              <p className="th-poshint-t">「이번 달 마감」만 등록되어 있어 요일·시간대 평균이 비어 있습니다. FirstPOS 일자별·시간대별 엑셀을 올리면 자동으로 채워집니다.</p>
              <div className="th-actions">
                <button className="th-btn sm" onClick={() => setTab("월별 종합(POS)")}>이번 달 마감 보기 →</button>
                <button className="th-btn sm pri" onClick={() => excelRef.current?.open()}>엑셀 올리기</button>
              </div>
            </div>
          )}

          {stores.length > 1 && mixSum > 0 && (
            <div className="th-card th-mix">
              <div className="th-cardhead"><div><h2>매장별 매출 구성</h2><div className="th-muted th-small">기간 합계 {man(mixSum)}원 · 막대 하나가 7일</div></div></div>
              <div className="th-mixbar" role="img" aria-label="매장별 매출 비중">{mixTotal.filter((x) => x.v > 0).map((x) => <i key={x.s.id} className={`sc-${x.s.id}`} style={{ width: `${pctOf(x.v)}%` }} />)}</div>
              <div className="th-mixleg">{mixTotal.map((x) => <div key={x.s.id}><span><i className={`th-sdot sc-${x.s.id}`} />{x.s.name}</span><b>{man(x.v)}원</b><em>{pctOf(x.v)}%</em></div>)}</div>
              <div className="th-weekcols">
                {weeks.map((w) => { const tot = w.parts.reduce((a, p) => a + p.v, 0); return (
                  <div key={w.label} title={`${w.label}부터 7일 · ${man(tot)}원`}>
                    <span className="v">{tot ? man(tot) : ""}</span>
                    <span className="col" style={{ height: `${(tot / weekPeak) * 100}%` }}>{w.parts.filter((p) => p.v > 0).map((p) => <i key={p.s.id} className={`sc-${p.s.id}`} style={{ flexGrow: p.v }} />)}</span>
                    <span className="k">{w.label}</span>
                  </div>
                ); })}
              </div>
            </div>
          )}

          <div className="th-grid c2">
            <div className="th-card">
              <div className="th-cardhead"><div><h2>요일별 평균 매출</h2><div className="th-muted th-small">매출 기록이 있는 날만 평균에 넣습니다</div></div></div>
              {!open.length ? <div className="th-empty">기간 내 매출이 없습니다</div> : (
                <>
                  <div className="th-hbars">
                    {dows.map((d) => (
                      <div key={d.dow} className={d === best ? "best" : d === worst ? "worst" : ""}>
                        <span className="k">{d.dow}</span>
                        <span className="track"><i style={{ width: `${(d.avg / dowPeak) * 100}%` }} /></span>
                        <b>{d.days ? `${man(d.avg)}원` : "기록 없음"}</b>
                        <em>{d.days ? `${d.days}일` : ""}</em>
                      </div>
                    ))}
                  </div>
                  {best && worst && best !== worst && worst.avg > 0 && <p className="th-small th-muted" style={{ marginTop: 10 }}>가장 높은 {best.dow}요일은 가장 낮은 {worst.dow}요일의 {(Math.round((best.avg / worst.avg) * 10) / 10).toFixed(1)}배입니다. 근무표 인원을 이 차이에 맞춰 보세요.</p>}
                </>
              )}
            </div>
            <div className="th-card">
              <div className="th-cardhead"><div><h2>시간대별 매출</h2><div className="th-muted th-small">시각이 적힌 매출만 집계 · 전체 매출의 {hs.coverage}%</div></div></div>
              {!hs.hours.length ? (
                <div className="th-empty">시각이 적힌 매출이 없습니다.<br />포스 연동이나 파일 가져오기로 들어온 매출에는 시각이 붙습니다. <Link href="/tablehub/settings?tab=pos" className="th-strong">포스 연동</Link>
                  {hasPosHourly && <div style={{ marginTop: 10 }}><button type="button" className="th-btn sm pri" onClick={() => setTab("시간대별")}>FirstPOS 시간대별 매출 보기 →</button></div>}
                </div>
              ) : (
                <>
                  <div className="th-hbars hours">
                    {hs.hours.map((h) => (
                      <div key={h.hour} className={top3.includes(h) ? "best" : ""}>
                        <span className="k">{h.hour}시</span>
                        <span className="track"><i style={{ width: `${(h.total / hourPeak) * 100}%` }} /></span>
                        <b>{man(h.total)}원</b>
                        <em>{h.count}건</em>
                      </div>
                    ))}
                  </div>
                  {hs.coverage < 50 && <p className="th-small th-muted" style={{ marginTop: 10 }}>시각이 있는 매출이 절반에 못 미쳐 참고용입니다. 일 마감으로 적은 매출에는 시각이 없습니다.</p>}
                </>
              )}
            </div>
          </div>

          {stores.length > 1 && (
            <div className="th-card">
              <div className="th-cardhead"><h2>매장 × 요일 평균 매출</h2><span className="th-muted th-small">매장마다 가장 높은 요일을 진하게, 가장 낮은 요일을 붉게 표시</span></div>
              <div className="th-tablewrap">
                <table className="th-dowtable">
                  <thead><tr><th>매장</th>{dows.map((d) => <th key={d.dow} className="num">{d.dow}</th>)}</tr></thead>
                  <tbody>
                    {perStore.map(({ s, d }) => {
                      const on = d.filter((x) => x.days > 0);
                      const hi = on.length ? Math.max(...on.map((x) => x.avg)) : -1, lo = on.length > 1 ? Math.min(...on.map((x) => x.avg)) : -1;
                      return <tr key={s.id}><td className="th-strong"><i className={`th-sdot sc-${s.id}`} />{s.name}</td>{d.map((x) => <td key={x.dow} className={`num ${x.days && x.avg === hi ? "th-strong" : ""} ${x.days && x.avg === lo && lo !== hi ? "th-neg" : ""}`}>{x.days ? man(x.avg) : <span className="th-muted">—</span>}</td>)}</tr>;
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {tab === "현금 시재" && (
        counts.length === 0 ? (
          <div className="th-card"><Empty>현금 시재 기록이 없습니다.<br />매입·매출의 「일 매출 마감」에서 준비금과 센 금액을 적으면 여기에 쌓입니다.</Empty><div style={{ textAlign: "center", marginTop: 12 }}><Link className="th-btn pri" href={`/tablehub/ledger?close=${th.today}`}>오늘 마감 입력</Link></div></div>
        ) : (
          <>
            <div className="th-grid c2">
              {[{ title: "매장별", rows: byStore, name: (k: string) => <><i className={`th-sdot sc-${k}`} />{storeName(k as never)}</> }, { title: "기록자별", rows: byWho, name: (k: string) => <>{k}</> }].map((g) => (
                <div className="th-card" key={g.title}>
                  <div className="th-cardhead"><h2>{g.title}</h2><span className="th-muted th-small">1만원 이상 차액이 많은 순</span></div>
                  <div className="th-tablewrap">
                    <table>
                      <thead><tr><th>{g.title.replace("별", "")}</th><th className="num">기록</th><th className="num">1만원↑</th><th className="num">부족</th><th className="num">남음</th><th className="num">합계</th></tr></thead>
                      <tbody>
                        {g.rows.map((r) => <tr key={r.key}><td className="th-strong">{g.name(r.key)}</td><td className="num">{r.count}</td><td className={`num ${r.off ? "th-neg th-strong" : ""}`}>{r.off}</td><td className="num">{r.short ? wonText(-r.short) : "0원"}</td><td className="num">{r.over ? `+${wonText(r.over)}` : "0원"}</td><td className={`num ${r.net < 0 ? "th-neg" : ""}`}>{signedWonText(r.net)}</td></tr>)}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
            <div className="th-card">
              <div className="th-cardhead"><h2>기록 내역</h2><span className="th-muted th-small">{counts.length}건</span></div>
              <div className="th-mcards">
                {counts.map((c) => (
                  <Link className="th-mcard th-cmpcard" key={c.id} href={`/tablehub/ledger?close=${c.date}&store=${c.storeId}`}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span className="th-strong">{c.date.slice(5).replace("-", "/")} · {storeName(c.storeId)}</span><b className={cashOff(c) ? "th-neg" : ""}>{c.diff === 0 ? "차액 없음" : signedWonText(c.diff)}</b></div>
                    <div className="th-muted th-small">센 금액 {wonText(c.counted)} · 있어야 할 금액 {wonText(c.expected)}{c.createdBy ? ` · ${c.createdBy}` : ""}{c.memo ? ` · ${c.memo}` : ""}</div>
                  </Link>
                ))}
              </div>
              <div className="th-tablewrap th-desk">
                <table>
                  <thead><tr><th>날짜</th><th>매장</th><th className="num">준비금</th><th className="num">현금 매출</th><th className="num">센 금액</th><th className="num">차액</th><th>기록자</th><th>사유</th></tr></thead>
                  <tbody>
                    {counts.map((c) => <tr key={c.id}><td><Link href={`/tablehub/ledger?close=${c.date}&store=${c.storeId}`} style={{ textDecoration: "underline" }}>{c.date}</Link></td><td>{storeName(c.storeId)}</td><td className="num">{wonText(c.float)}</td><td className="num">{wonText(c.cashSales)}</td><td className="num">{wonText(c.counted)}</td><td className={`num ${cashOff(c) ? "th-neg th-strong" : ""}`}>{signedWonText(c.diff)}</td><td className="th-muted">{c.createdBy ?? ""}</td><td className="th-muted">{c.memo ?? ""}</td></tr>)}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )
      )}
    </>
  );
}
