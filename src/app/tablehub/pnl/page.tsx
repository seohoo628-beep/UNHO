"use client";

import { useState } from "react";
import { useTh, uid } from "@th/lib/store";
import { Empty, Field, PageHead, StoreSelect, download, useDefaultStore } from "@th/components/ui";
import { STORES, storeName } from "@th/lib/stores";
import { daysInMonth, pnlRows, summarize } from "@th/lib/finance";
import { estimateLabor } from "@th/lib/payroll";
import { toCsv } from "@th/lib/importer";
import type { Attendance, FixedCost, Shift, Staff, StoreId, Tx } from "@th/lib/types";

export default function Pnl() {
  const th = useTh();
  const [month, setMonth] = useState(th.today.slice(0, 7));
  const from = `${month}-01`;
  const to = month === th.today.slice(0, 7) ? th.today : `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
  const stores = STORES.filter((s) => th.storeIds.includes(s.id));
  const labor = (s: StoreId) => estimateLabor(th.all<Staff>("staff").filter((x) => x.storeId === s), th.all<Attendance>("attendance"), th.all<Shift>("shift"), from, to, daysInMonth);
  const sumOf = (ids: StoreId[]) => summarize({ txs: th.all<Tx>("tx"), fixed: th.all<FixedCost>("fixed"), from, to, storeIds: ids, laborByStore: Object.fromEntries(ids.map((s) => [s, labor(s)])) });
  const cols = [...stores.map((s) => ({ name: s.name, rows: pnlRows(sumOf([s.id])) })), ...(stores.length > 1 ? [{ name: "합계", rows: pnlRows(sumOf(stores.map((s) => s.id))) }] : [])];
  const labels = cols[0]?.rows.map((r) => r.label) ?? [];
  const fixed = th.of<FixedCost>("fixed");
  const [f, setF] = useState({ storeId: useDefaultStore(), name: "", category: "임대료", monthly: "" });

  function exportCsv() {
    download(`테이블허브_손익_${month}.csv`, toCsv([["항목", ...cols.flatMap((c) => [c.name, `${c.name} 비율(%)`])], ...labels.map((l, i) => [l, ...cols.flatMap((c) => [c.rows[i].amount, c.rows[i].rate])])]));
  }
  async function addFixed() {
    const monthly = Number(f.monthly.replace(/[^\d]/g, ""));
    if (!f.name.trim() || !monthly) return th.toast("항목 이름과 월 금액을 입력해 주세요.", true);
    if (await th.save({ id: uid("fx"), kind: "fixed", storeId: f.storeId, name: f.name.trim(), category: f.category, monthly })) setF({ ...f, name: "", monthly: "" });
  }

  return (
    <>
      <PageHead eyebrow="PROFIT & LOSS" title="손익·고정비" lead={`${from} — ${to} · 매출에서 수수료·원가·인건비·고정비를 뺀 영업이익(추정)입니다.`}>
        <input className="th-input" type="month" value={month} max={th.today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} style={{ width: 150 }} />
        <button className="th-btn" onClick={exportCsv}>CSV 내보내기</button>
        <button className="th-btn" onClick={() => window.print()}>인쇄</button>
      </PageHead>

      <div className="th-mcards th-pnlm">
        {cols.map((c) => (
          <div className="th-card" key={c.name}>
            <div className="th-cardhead"><h2>{c.name}</h2></div>
            {c.rows.map((r) => (
              <div className={`th-pnlrow ${r.strong ? "strong" : ""}`} key={r.label}>
                <span>{r.label}</span>
                <span className={r.label.startsWith("영업이익") ? (r.amount >= 0 ? "th-pos" : "th-neg") : ""}>{r.amount.toLocaleString("ko-KR")}<em>{r.rate}%</em></span>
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
                  {cols.map((c) => { const r = c.rows[i]; return <td key={c.name} className={`num ${r.strong ? "th-strong" : ""} ${l.startsWith("영업이익") ? (r.amount >= 0 ? "th-pos" : "th-neg") : ""}`}>{r.amount.toLocaleString("ko-KR")}<div className="th-muted th-small">{r.rate}%</div></td>; })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="th-small th-muted" style={{ marginTop: 10 }}>인건비는 근태 기록 기준이며, 근태가 없는 시급 직원은 근무표로 추정합니다. 장부에 「인건비」로 등록한 지출도 더합니다. 세금과 등록하지 않은 비용은 빠져 있습니다.</p>
      </div>

      <div className="th-card">
        <div className="th-cardhead"><h2>월 고정비</h2><span className="th-muted th-small">일·주 화면에는 일할 계산해 반영합니다</span></div>
        <div className="th-form" style={{ marginBottom: 12 }}>
          <Field label="매장"><StoreSelect value={f.storeId} onChange={(storeId) => setF({ ...f, storeId })} /></Field>
          <Field label="분류"><select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{["임대료", "관리비", "리스·렌탈", "보험", "통신", "기타"].map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="항목"><input className="th-input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="월 금액(원)"><input className="th-input" inputMode="numeric" value={f.monthly} onChange={(e) => setF({ ...f, monthly: e.target.value })} /></Field>
          <button className="th-btn pri" onClick={addFixed}>추가</button>
        </div>
        {fixed.length === 0 ? <Empty>등록된 고정비가 없습니다</Empty> : (
          <><div className="th-mcards">{fixed.map((x) => (
            <div className="th-mcard" key={x.id}>
              <div className="grow"><div className="l1"><b>{x.name}</b><span className="th-tag">{x.category}</span></div><div className="l2">{storeName(x.storeId)}</div></div>
              <div className="side"><b>{x.monthly.toLocaleString("ko-KR")}</b><button className="th-btn sm ghost danger" onClick={() => th.remove(x.id)}>삭제</button></div>
            </div>
          ))}</div>
          <div className="th-tablewrap th-desk"><table>
            <thead><tr><th>매장</th><th>분류</th><th>항목</th><th className="num">월 금액</th><th /></tr></thead>
            <tbody>{fixed.map((x) => <tr key={x.id}><td>{storeName(x.storeId)}</td><td>{x.category}</td><td>{x.name}</td><td className="num">{x.monthly.toLocaleString("ko-KR")}</td><td className="num"><button className="th-btn sm ghost danger" onClick={() => th.remove(x.id)}>삭제</button></td></tr>)}</tbody>
          </table></div></>
        )}
      </div>
    </>
  );
}
