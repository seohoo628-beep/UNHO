"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTh } from "@th/lib/store";
import { MonthBars, PageHead } from "@th/components/ui";
import { LedgerOnly } from "@th/components/LedgerOnly";
import { STORES, storeName } from "@th/lib/stores";
import { channelMix, daysInMonth, monthlySales, pnlRows, salesSplit, storeCompare, summarize } from "@th/lib/finance";
import { estimateLaborWithLedger } from "@th/lib/payroll";
import { cashOff, missingCloses } from "@th/lib/close";
import type { Attendance, CashCount, FixedCost, Shift, Staff, StoreId, Tx } from "@th/lib/types";
import { optRateText } from "@th/lib/kpiLabels";

const won = (n: number) => n.toLocaleString("ko-KR");
const prevMonth = (m: string) => { const [y, mo] = m.split("-").map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`; };

function Report() {
  const th = useTh();
  const qs = useSearchParams();
  const cur = th.today.slice(0, 7);
  const q = qs.get("month") ?? "";
  // 기본은 지난달(마감이 끝난 달). 주소에 달이 있으면 그 달.
  const [month, setMonth] = useState(/^\d{4}-\d{2}$/.test(q) && q <= cur ? q : prevMonth(cur));
  const last = `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
  const partial = month === cur;
  const from = `${month}-01`, to = partial ? th.today : last;
  const stores = STORES.filter((s) => th.storeIds.includes(s.id));
  const ids = stores.map((s) => s.id);
  const txs = th.all<Tx>("tx");
  const labor = (s: StoreId, f: string, t: string) => estimateLaborWithLedger(txs, s, th.all<Staff>("staff").filter((x) => x.storeId === s), th.all<Attendance>("attendance"), th.all<Shift>("shift"), f, t, daysInMonth);
  const sumOf = (list: StoreId[], f = from, t = to) => summarize({ txs, fixed: th.all<FixedCost>("fixed"), from: f, to: t, storeIds: list, laborByStore: Object.fromEntries(list.map((s) => [s, labor(s, f, t)])) });
  const sum = sumOf(ids);
  const pm = prevMonth(month);
  const prev = sumOf(ids, `${pm}-01`, `${pm}-${String(daysInMonth(pm)).padStart(2, "0")}`);
  const mom = !partial && prev.sales > 0 ? Math.round(((sum.sales - prev.sales) / prev.sales) * 1000) / 10 : null;
  const rows = pnlRows(sum);
  const cmp = storeCompare(stores.map((s) => ({ storeId: s.id, sum: sumOf([s.id]) }))).sort((a, b) => b.sales - a.sales);
  const mix = channelMix(sum.byChannel);
  const split = salesSplit(txs, ids, from, to);
  const share = (v: number) => (split.total > 0 ? Math.round((v / split.total) * 1000) / 10 : 0);
  const months = monthlySales(txs, ids, month, 6);
  const shown = months.slice(Math.max(0, months.findIndex((m) => m.sales > 0 || m.expense > 0)));
  const days = new Set(txs.filter((t) => t.type === "매출" && ids.includes(t.storeId) && t.date >= from && t.date <= to).map((t) => t.date)).size;
  // 그 달 안에서 매출을 적지 않은 날과 현금 차액.
  const after = new Date(to + "T00:00:00Z"); if (!partial) after.setUTCDate(after.getUTCDate() + 1);
  const miss = missingCloses(txs, ids, after.toISOString().slice(0, 10), 31).map((m) => ({ ...m, dates: m.dates.filter((d) => d >= from && d <= to) })).filter((m) => m.dates.length);
  const cash = th.all<CashCount>("cashcount").filter((c) => ids.includes(c.storeId) && c.date >= from && c.date <= to);
  const cashBad = cash.filter(cashOff);
  const cashNet = cash.reduce((a, c) => a + c.diff, 0);
  const [y, mo] = month.split("-").map(Number);

  return (
    <>
      <PageHead eyebrow="MONTHLY REPORT" title="월 마감 보고서" lead="한 달 실적을 한 장으로 정리합니다. 인쇄 창에서 「PDF로 저장」을 고르면 파일로 남습니다.">
        <input className="th-input" type="month" value={month} max={cur} onChange={(e) => e.target.value && setMonth(e.target.value)} style={{ width: 150 }} aria-label="보고 월" />
        <Link className="th-btn" href="/tablehub/pnl">손익으로</Link>
        <button className="th-btn pri" onClick={() => window.print()}>인쇄·PDF 저장</button>
      </PageHead>

      <article className="th-report">
        <header>
          <div>
            <div className="th-eyebrow">TABLEHUB · MONTHLY CLOSING</div>
            <h2>{y}년 {mo}월 마감 보고서</h2>
            <p>{stores.map((s) => s.name).join(" · ")}</p>
          </div>
          <div className="meta">{from} — {to}<br />작성 {th.today}{partial && <><br /><b>진행 중인 달 · 오늘까지 누적</b></>}</div>
        </header>

        {sum.sales === 0 && sum.food + sum.otherExpense === 0 ? <div className="th-empty">이 달에는 장부 기록이 없습니다</div> : (
          <>
            <section className="kpis">
              <div><span>총매출</span><b>{won(sum.sales)}원</b><em>{mom == null ? (partial ? "전월 대비는 월말에 확정" : "전월 기록 없음") : `전월 대비 ${mom > 0 ? "+" : ""}${mom}%`}</em></div>
              <div><span>영업이익(추정)</span><b className={sum.profit < 0 ? "neg" : ""}>{won(sum.profit)}원</b><em>이익률 {sum.profitRate}%</em></div>
              <div><span>원가율 · 인건비율</span><b>{sum.costRate}% · {sum.laborRate}%</b><em>배달 수수료율 {sum.feeRate}%</em></div>
              <div><span>영업일 · 일평균 매출</span><b>{days}일 · {won(days ? Math.round(sum.sales / days) : 0)}원</b><em>매출 기록이 있는 날 기준</em></div>
            </section>

            <div className="cols">
              <section>
                <h3>손익</h3>
                <table><tbody>
                  {rows.map((r) => <tr key={r.label} className={r.strong ? "strong" : ""}><td>{r.label}</td><td className="num">{won(r.amount)}</td><td className="num sub">{optRateText(r.rate)}</td></tr>)}
                </tbody></table>
              </section>
              <section>
                <h3>매장별 실적</h3>
                <table>
                  <thead><tr><th>매장</th><th className="num">매출</th><th className="num">원가율</th><th className="num">인건비율</th><th className="num">이익률</th></tr></thead>
                  <tbody>
                    {cmp.map((r) => (
                      <tr key={r.storeId}><td><i className={`th-sdot sc-${r.storeId}`} />{storeName(r.storeId)}</td>
                        {r.sales === 0 ? <td colSpan={4} className="sub">기록 없음</td> : <><td className="num">{won(r.sales)}</td><td className={`num ${r.worst.includes("costRate") ? "neg" : ""}`}>{r.costRate}%</td><td className={`num ${r.worst.includes("laborRate") ? "neg" : ""}`}>{r.laborRate}%</td><td className={`num ${r.worst.includes("profitRate") ? "neg" : ""}`}>{r.profitRate}%</td></>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </div>

            <div className="cols">
              <section>
                <h3>채널별 매출</h3>
                <table><tbody>
                  {mix.map((m) => <tr key={m.channel}><td>{m.channel}</td><td className="num">{won(m.amount)}</td><td className="num sub">{m.share}%</td></tr>)}
                </tbody></table>
              </section>
              <section>
                <h3>홀·배달, 결제수단</h3>
                <table><tbody>
                  <tr><td>홀·포장</td><td className="num">{won(split.hall)}</td><td className="num sub">{share(split.hall)}%</td></tr>
                  <tr><td>배달</td><td className="num">{won(split.delivery)}</td><td className="num sub">{share(split.delivery)}%</td></tr>
                  {(["카드", "현금", "배달앱", "기타"] as const).map((k) => <tr key={k} className="light"><td>결제 · {k}</td><td className="num">{won(split.pay[k])}</td><td className="num sub">{share(split.pay[k])}%</td></tr>)}
                </tbody></table>
              </section>
            </div>

            <section>
              <h3>최근 {shown.length}개월 매출 추이</h3>
              <MonthBars data={shown} current={partial ? month : "-"} />
            </section>

            <section>
              <h3>점검 사항</h3>
              <ul className="checks">
                {miss.length === 0 ? <li>매출 미입력일 없음</li> : miss.map((m) => <li key={m.storeId} className="neg">{storeName(m.storeId)} 매출 미입력 {m.dates.length}일 ({m.dates.map((d) => Number(d.slice(8))).join(", ")}일)</li>)}
                {cash.length === 0 ? <li>현금 시재 기록 없음</li> : <li className={cashBad.length ? "neg" : ""}>현금 시재 {cash.length}회 기록 · 1만원 이상 차액 {cashBad.length}회 · 차액 합계 {cashNet > 0 ? "+" : ""}{won(cashNet)}원</li>}
                {sum.feeEstimated && <li>배달 수수료 일부는 설정한 수수료율로 추정한 값입니다</li>}
                {sum.laborEstimated && <li>인건비 일부는 근무표로 추정한 값입니다</li>}
                {sum.nonOpCount > 0 && <li>비영업 출금 {sum.nonOpCount}건 · {won(sum.nonOpAmount)}원은 영업손익에서 제외했습니다</li>}
                {sum.fixedSkipped > 0 && <li>장부에 실제 고정비성 지출이 있는 달의 고정비 추정 {won(sum.fixedSkipped)}원은 이중 합산을 막기 위해 더하지 않았습니다</li>}
              </ul>
            </section>
          </>
        )}
        <footer>장부에 입력·가져오기 한 기록 기준의 추정치입니다. 세금과 등록하지 않은 비용은 포함하지 않습니다.</footer>
      </article>
    </>
  );
}

export default function Page() { return <LedgerOnly><Suspense><Report /></Suspense></LedgerOnly>; }
