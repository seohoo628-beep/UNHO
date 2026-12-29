"use client";

import Link from "next/link";
import { useState } from "react";
import { useTh, uid } from "@th/lib/store";
import { Empty, Field, PageHead, StoreSelect, download, useDefaultStore } from "@th/components/ui";
import { WonInput } from "@th/components/WonInput";
import { LedgerOnly } from "@th/components/LedgerOnly";
import { STORES, storeName } from "@th/lib/stores";
import { daysInMonth, pnlRows, storeCompare, summarize } from "@th/lib/finance";
import { estimateLaborWithLedger } from "@th/lib/payroll";
import { toCsv } from "@th/lib/importer";
import { optRateText, rateText, wonText } from "@th/lib/kpiLabels";
import type { Attendance, FixedCost, Shift, Staff, StoreId, Tx } from "@th/lib/types";

export default function PnlPage() { return <LedgerOnly><Pnl /></LedgerOnly>; }

function Pnl() {
  const th = useTh();
  const [month, setMonth] = useState(th.today.slice(0, 7));
  const from = `${month}-01`;
  const to = month === th.today.slice(0, 7) ? th.today : `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
  const stores = STORES.filter((s) => th.storeIds.includes(s.id));
  const txs = th.all<Tx>("tx");
  const labor = (s: StoreId) => estimateLaborWithLedger(txs, s, th.all<Staff>("staff").filter((x) => x.storeId === s), th.all<Attendance>("attendance"), th.all<Shift>("shift"), from, to, daysInMonth);
  const sumOf = (ids: StoreId[]) => summarize({ txs, fixed: th.all<FixedCost>("fixed"), from, to, storeIds: ids, laborByStore: Object.fromEntries(ids.map((s) => [s, labor(s)])) });
  const total = sumOf(stores.map((s) => s.id));
  const cols = [...stores.map((s) => ({ name: s.name, rows: pnlRows(sumOf([s.id])) })), ...(stores.length > 1 ? [{ name: "합계", rows: pnlRows(sumOf(stores.map((s) => s.id))) }] : [])];
  const cmp = storeCompare(stores.map((s) => ({ storeId: s.id, sum: sumOf([s.id]) })));
  const cmpCols = [
    { key: "sales", label: "매출", fmt: (r: (typeof cmp)[number]) => wonText(r.sales) },
    { key: "costRate", label: "식자재 원가율", fmt: (r: (typeof cmp)[number]) => rateText(r.costRate, r.sales) },
    { key: "laborRate", label: "인건비율", fmt: (r: (typeof cmp)[number]) => rateText(r.laborRate, r.sales) },
    { key: "profitRate", label: "영업이익률", fmt: (r: (typeof cmp)[number]) => rateText(r.profitRate, r.sales) },
  ];
  const mark = (r: (typeof cmp)[number], k: string) => (r.worst.includes(k) ? "th-neg th-strong" : r.best.includes(k) ? "th-pos th-strong" : "");
  const labels = cols[0]?.rows.map((r) => r.label) ?? [];
  const fixed = th.of<FixedCost>("fixed");
  const [f, setF] = useState({ storeId: useDefaultStore(), name: "", category: "임대료", monthly: 0 });

  function exportCsv() {
    download(`테이블허브_손익_${month}.csv`, toCsv([["항목", ...cols.flatMap((c) => [c.name, `${c.name} 비율(%)`])], ...labels.map((l, i) => [l, ...cols.flatMap((c) => [c.rows[i].amount, c.rows[i].rate ?? ""])])]));
  }
  async function addFixed() {
    const monthly = f.monthly;
    if (!f.name.trim() || !monthly) return th.toast("항목 이름과 월 금액을 입력해 주세요.", true);
    if (await th.save({ id: uid("fx"), kind: "fixed", storeId: f.storeId, name: f.name.trim(), category: f.category, monthly })) setF({ ...f, name: "", monthly: 0 });
  }

  return (
    <>
      <PageHead eyebrow="PROFIT & LOSS" title="손익·고정비" lead={`${from} — ${to} · 일별 장부(tx) 기준입니다(POS 월별 마감은 반영하지 않음). 매출에서 수수료·식자재 원가·인건비·고정비를 뺀 영업이익(추정).`}>
        <input className="th-input" type="month" value={month} max={th.today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} style={{ width: 150 }} />
        <button className="th-btn" onClick={exportCsv}>CSV 내보내기</button>
        <button className="th-btn" onClick={() => window.print()}>인쇄</button>
        <Link className="th-btn pri" href={`/tablehub/report?month=${month}`}>월 마감 보고서</Link>
      </PageHead>

      {stores.length > 1 && (
        <div className="th-card" style={{ marginBottom: 16 }}>
          <div className="th-cardhead"><h2>매장 비교</h2><span className="th-muted th-small"><span className="th-pos">초록</span> 가장 좋음 · <span className="th-neg">빨강</span> 가장 나쁨</span></div>
          {cmp.every((r) => r.sales === 0) ? <div className="th-empty">이 달 매출 기록이 없습니다</div> : (
            <>
              <div className="th-tablewrap th-desk">
                <table>
                  <thead><tr><th>매장</th>{cmpCols.map((c) => <th key={c.key} className="num">{c.label}</th>)}<th className="num">영업이익(추정)</th></tr></thead>
                  <tbody>
                    {cmp.map((r) => (
                      <tr key={r.storeId}>
                        <td className="th-strong"><i className={`th-sdot sc-${r.storeId}`} />{storeName(r.storeId)}</td>
                        {r.sales === 0 ? <td colSpan={5} className="th-muted">매출 기록 없음</td> : <>{cmpCols.map((c) => <td key={c.key} className={`num ${mark(r, c.key)}`}>{c.fmt(r)}</td>)}<td className={`num ${r.profit >= 0 ? "" : "th-neg"}`}>{wonText(r.profit)}</td></>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="th-mcards">
                {cmp.map((r) => (
                  <div className="th-mcard th-cmpcard" key={r.storeId}>
                    <div className="th-strong"><i className={`th-sdot sc-${r.storeId}`} />{storeName(r.storeId)}</div>
                    {r.sales === 0 ? <div className="th-muted th-small">매출 기록 없음</div> : (
                      <div className="th-cmpgrid">
                        {cmpCols.map((c) => <div key={c.key}><span>{c.label}</span><b className={mark(r, c.key)}>{c.fmt(r)}</b></div>)}
                        <div><span>영업이익</span><b className={r.profit >= 0 ? "" : "th-neg"}>{wonText(r.profit)}</b></div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      <div className="th-mcards th-pnlm">
        {cols.map((c) => (
          <div className="th-card" key={c.name}>
            <div className="th-cardhead"><h2>{c.name}</h2></div>
            {c.rows.map((r) => (
              <div className={`th-pnlrow ${r.strong ? "strong" : ""}`} key={r.label}>
                <span>{r.label}</span>
                <span className={r.label.startsWith("영업이익") ? (r.amount >= 0 ? "th-pos" : "th-neg") : ""}>{wonText(r.amount)}<em>{optRateText(r.rate)}</em></span>
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="th-card">
        <div className="th-tablewrap th-desk">
          <table>
            <thead><tr><th>항목</th>{cols.map((c) => <th key={c.name} className="num">{c.name}</th>)}</tr></thead>
            <tbody>
              {labels.map((l, i) => (
                <tr key={l}>
                  <td className={cols[0].rows[i].strong ? "th-strong" : ""}>{l}{cols[0].rows[i].note && <span className="th-muted th-small"> · {cols.some((c) => c.rows[i].note) ? cols.find((c) => c.rows[i].note)!.rows[i].note : ""}</span>}</td>
                  {cols.map((c) => { const r = c.rows[i]; return <td key={c.name} className={`num ${r.strong ? "th-strong" : ""} ${l.startsWith("영업이익") ? (r.amount >= 0 ? "th-pos" : "th-neg") : ""}`}>{wonText(r.amount)}<div className="th-muted th-small">{optRateText(r.rate)}</div></td>; })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="th-small th-muted" style={{ marginTop: 10 }}>인건비는 근태 기록 기준이며, 근태가 없는 시급 직원은 근무표로 추정합니다. 장부에 「인건비」로 등록한 지출도 더합니다(장부에 실제 인건비 지출이 있는 달은 급여 추정치를 더하지 않습니다). 세금과 등록하지 않은 비용은 빠져 있습니다. 이 화면의 매출·비율은 모두 일별 장부(tx) 기준이며, POS 월별 마감 실매출은 홈·장부의 월·년 카드에만 반영합니다.</p>
        {total.nonOpCount > 0 && <p className="th-small th-muted" style={{ marginTop: 6 }}>비영업 출금(대출원리금·이자, 계좌간·내부이체, 개인·기타출금, 법인카드 결제) {total.nonOpCount}건 · {total.nonOpAmount.toLocaleString("ko-KR")}원은 영업손익에서 제외했습니다.</p>}
        {total.fixedSkipped > 0 && <p className="th-small th-muted" style={{ marginTop: 6 }}>장부에 실제 임대료·관리비·공과금 지출이 있는 달은 고정비 추정치 {total.fixedSkipped.toLocaleString("ko-KR")}원을 더하지 않았습니다(이중 합산 방지).</p>}
      </div>

      <div className="th-card">
        <div className="th-cardhead"><h2>월 고정비</h2><span className="th-muted th-small">일·주 화면에는 하루치로 나눠 반영합니다</span></div>
        <div className="th-form" style={{ marginBottom: 12 }}>
          <Field label="매장"><StoreSelect value={f.storeId} onChange={(storeId) => setF({ ...f, storeId })} /></Field>
          <Field label="분류"><select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{["임대료", "관리비", "리스·렌탈", "보험", "통신", "기타"].map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="항목"><input className="th-input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="월 금액(원)"><WonInput className="th-input" value={f.monthly} onValueChange={(monthly) => setF({ ...f, monthly })} /></Field>
          <button className="th-btn pri" onClick={addFixed}>추가</button>
        </div>
        {fixed.length === 0 ? <Empty>등록된 고정비가 없습니다</Empty> : (
          <><div className="th-mcards">{fixed.map((x) => (
            <div className="th-mcard" key={x.id}>
              <div className="grow"><div className="l1"><b>{x.name}</b><span className="th-tag">{x.category}</span></div><div className="l2">{storeName(x.storeId)}</div></div>
              <div className="side"><b>{wonText(x.monthly)}</b><button className="th-btn sm ghost danger" onClick={() => th.remove(x.id)}>삭제</button></div>
            </div>
          ))}</div>
          <div className="th-tablewrap th-desk"><table>
            <thead><tr><th>매장</th><th>분류</th><th>항목</th><th className="num">월 금액</th><th /></tr></thead>
            <tbody>{fixed.map((x) => <tr key={x.id}><td>{storeName(x.storeId)}</td><td>{x.category}</td><td>{x.name}</td><td className="num">{wonText(x.monthly)}</td><td className="num"><button className="th-btn sm ghost danger" onClick={() => th.remove(x.id)}>삭제</button></td></tr>)}</tbody>
          </table></div></>
        )}
      </div>
    </>
  );
}
