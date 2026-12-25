"use client";

// POS 월별 종합 매출(FirstPOS '월별종합' 엑셀) 패널 — 매출 분석 → 월별 종합(POS) 탭.
// 일별 매출(tx)과는 다른 kind(posmonth)로 저장해 12월 일자별 장부와 겹치지 않는다.
import { useRef, useState } from "react";
import { useTh } from "@th/lib/store";
import { Empty, Kpi, Modal, MonthBars } from "@th/components/ui";
import { STORES, storeName } from "@th/lib/stores";
import { man } from "@th/lib/finance";
import {
  buildPosMonthRecords, discountRate, monthsOfYear, parseFirstPosMonthly, payGap, posMonthTotals, yearsOf,
  POSMONTH_SOURCE_LABEL, type PosMonthParse,
} from "@th/lib/posMonth";
import type { Grid } from "@th/lib/importer";
import type { PosMonth, StoreId, Tx } from "@th/lib/types";

const won = (n: number) => Math.round(n).toLocaleString("ko-KR");
const pad = (n: number) => String(n).padStart(2, "0");
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

async function readGrid(file: File): Promise<Grid> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" }) as Grid;
}

export function PosMonthPanel() {
  const th = useTh();
  const def = th.scope === "all" || !th.stores.includes(th.scope) ? (th.stores[0] ?? STORES[0].id) : th.scope;
  const [pick, setPick] = useState<StoreId | null>(null);
  const storeId = pick && th.storeIds.includes(pick) ? pick : def;
  const [yearPick, setYearPick] = useState("");
  const [pending, setPending] = useState<{ fileName: string; parsed: PosMonthParse } | null>(null);
  const [uploadStore, setUploadStore] = useState<StoreId>(storeId);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const mine = th.all<PosMonth>("posmonth").filter((r) => r.storeId === storeId);
  const years = yearsOf(mine);
  const year = yearPick && (years.includes(yearPick) || yearPick === th.today.slice(0, 4)) ? yearPick : (years[0] ?? th.today.slice(0, 4));
  const months = monthsOfYear(mine, year);
  const filled = months.filter((m): m is PosMonth => !!m);
  const totals = posMonthTotals(filled);
  const paidOf = (m: PosMonth) => m.payment.total || (m.payment.cash + m.payment.cashReceipt + m.payment.card + m.payment.other);
  const gaps = filled.filter((m) => payGap(m) !== 0);

  // 같은 달 일별 매출(tx)이 있으면 나란히 보여 주되, 합계에는 더하지 않는다.
  const ledgerByMonth = new Map<string, number>();
  for (const t of th.all<Tx>("tx")) {
    if (t.type !== "매출" || t.storeId !== storeId || !t.date.startsWith(`${year}-`)) continue;
    const k = t.date.slice(0, 7);
    ledgerByMonth.set(k, (ledgerByMonth.get(k) ?? 0) + t.amount);
  }
  const overlaps = filled.filter((m) => (ledgerByMonth.get(m.month) ?? 0) > 0);

  const bars = months.map((m, i) => {
    const prev = i > 0 ? months[i - 1]?.net ?? 0 : 0;
    return { month: `${year}-${pad(i + 1)}`, sales: m?.net ?? 0, diff: prev > 0 && m ? Math.round(((m.net - prev) / prev) * 1000) / 10 : null };
  });
  const current = year === th.today.slice(0, 4) ? th.today.slice(0, 7) : "-";
  const paying = [{ l: "신용카드+현금IC", v: totals.payment.card }, { l: "단순현금", v: totals.payment.cash }, { l: "현금영수증", v: totals.payment.cashReceipt }, { l: "기타", v: totals.payment.other }];
  const channels = [{ l: "일반(홀)", v: totals.channel.hall }, { l: "포장", v: totals.channel.takeout }, { l: "배달", v: totals.channel.delivery }];

  async function onFile(f: File | undefined) {
    if (!f) return;
    try {
      const grid = await readGrid(f);
      const parsed = parseFirstPosMonthly(grid);
      if (parsed.errors.length && !parsed.months.length) { th.toast(parsed.errors[0], true); return; }
      setUploadStore(storeId);
      setPending({ fileName: f.name, parsed });
    } catch (e) { th.toast(`엑셀을 읽지 못했습니다: ${(e as Error).message}`, true); }
    finally { if (fileRef.current) fileRef.current.value = ""; }
  }

  async function savePending() {
    if (!pending || busy) return;
    setBusy(true);
    const records = buildPosMonthRecords(uploadStore, pending.parsed.months);
    const ok = await th.save(records);
    setBusy(false);
    if (!ok) return;
    th.toast(`${storeName(uploadStore)} ${pending.parsed.months.length}개월 월별 종합 매출을 저장했습니다.`);
    setPick(uploadStore);
    setYearPick(pending.parsed.months[pending.parsed.months.length - 1].month.slice(0, 4));
    setPending(null);
  }

  const yearSelect = years.length > 0 && (
    <select className="th-input" style={{ width: "auto" }} value={year} onChange={(e) => setYearPick(e.target.value)} aria-label="연도">
      {[...new Set([year, ...years])].sort().reverse().map((y) => <option key={y} value={y}>{y}년</option>)}
    </select>
  );
  const storeSelect = th.storeIds.length > 1 && (
    <select className="th-input" style={{ width: "auto" }} value={storeId} onChange={(e) => setPick(e.target.value as StoreId)} aria-label="매장">
      {STORES.filter((s) => th.storeIds.includes(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
    </select>
  );
  const uploadBtn = (
    <>
      <input ref={fileRef} type="file" accept=".xlsx,.xls" style={{ display: "none" }} onChange={(e) => onFile(e.target.files?.[0])} aria-label="FirstPOS 월별종합 엑셀 파일" />
      <button className="th-btn" onClick={() => fileRef.current?.click()}>FirstPOS 월별종합 엑셀 올리기</button>
    </>
  );

  return (
    <>
      <div className="th-actions" style={{ marginBottom: 12 }}>
        {storeSelect}
        {yearSelect}
        {uploadBtn}
      </div>

      {!filled.length ? (
        <div className="th-card">
          <Empty>
            아직 POS 월별 종합 매출이 없습니다.<br />
            FirstPOS <b>매출관리 → 월별종합</b> 엑셀을 올리면 1~12월 표와 인사이트를 보여 드립니다.<br />
            <span className="th-small">일별 장부(매출 기록)와는 따로 보관해 중복 합산되지 않습니다.</span>
          </Empty>
        </div>
      ) : (
        <>
          <div className="th-grid c4">
            <Kpi lead label={`${year}년 실매출`} value={won(totals.net)} unit="원" sub={`총매출 ${won(totals.gross)}원 · 할인 ${discountRate(totals)}%`} />
            <Kpi label="영수건수 · 객단가" value={won(totals.count)} unit="건" sub={`객단가 ${won(totals.avgTicket)}원`} />
            <Kpi label="영업일수 · 일평균" value={won(totals.businessDays)} unit="일" sub={`일평균 ${won(totals.businessDays ? totals.net / totals.businessDays : 0)}원`} />
            <Kpi label="공급가액 · 부가세" value={won(totals.supply)} unit="원" sub={`부가세 ${won(totals.vat)}원`} />
          </div>

          <div className="th-card" style={{ marginTop: 14 }}>
            <div className="th-cardhead">
              <div>
                <h2>월별 종합 매출 <span className="th-tag">{POSMONTH_SOURCE_LABEL}</span></h2>
                <div className="th-muted th-small">{year}년 · 일별 장부와 별도로 저장한 POS 원본입니다(합산하지 않음)</div>
              </div>
            </div>
            <MonthBars data={bars} current={current} />
            <div className="th-mcards" style={{ marginTop: 10 }}>
              {months.map((m, i) => {
                const d = bars[i].diff;
                return m ? (
                  <div className="th-mcard" key={i}>
                    <div className="grow">
                      <div className="l1"><b>{i + 1}월</b>{m.month === current && <span className="th-tag">진행 중</span>}<span className="th-muted th-small">영업 {m.businessDays}일 · {won(m.count)}건 · 객단가 {won(m.avgTicket)}</span></div>
                      <div className="l2">총매출 {won(m.gross)} · 할인 {won(m.discount)}</div>
                    </div>
                    <div className="side">
                      <b>{won(m.net)}원</b>
                      <span className={`th-small ${d == null ? "th-muted" : d >= 0 ? "th-pos" : "th-neg"}`}>{d == null ? "실매출" : `${d >= 0 ? "+" : ""}${d}%`}</span>
                    </div>
                  </div>
                ) : <div className="th-mcard" key={i}><div className="grow"><span className="th-muted">{i + 1}월 · 기록 없음</span></div></div>;
              })}
              <div className="th-mcard" style={{ borderTop: "1px solid var(--line)" }}>
                <div className="grow"><div className="l1"><b>합계</b><span className="th-muted th-small">영업 {totals.businessDays}일 · {won(totals.count)}건 · 객단가 {won(totals.avgTicket)}</span></div><div className="l2">총매출 {won(totals.gross)} · 할인 {won(totals.discount)}</div></div>
                <div className="side"><b>{won(totals.net)}원</b></div>
              </div>
            </div>
            <div className="th-tablewrap th-desk" style={{ marginTop: 12 }}>
              <table>
                <thead>
                  <tr>
                    <th>월</th><th className="num">실매출</th><th className="num">총매출</th><th className="num">총할인</th><th className="num">영업일</th><th className="num">건수</th><th className="num">객단가</th><th className="num">전월 대비</th>
                  </tr>
                </thead>
                <tbody>
                  {months.map((m, i) => {
                    const d = bars[i].diff;
                    return (
                      <tr key={i}>
                        <td className="th-strong">{i + 1}월{m && m.month === current ? <span className="th-tag" style={{ marginLeft: 6 }}>진행 중</span> : null}</td>
                        {m ? (
                          <>
                            <td className="num th-strong">{won(m.net)}</td>
                            <td className="num">{won(m.gross)}</td>
                            <td className="num">{won(m.discount)}</td>
                            <td className="num">{m.businessDays}일</td>
                            <td className="num">{won(m.count)}</td>
                            <td className="num">{won(m.avgTicket)}</td>
                            <td className={`num ${d == null ? "th-muted" : d >= 0 ? "th-pos" : "th-neg"}`}>{d == null ? "—" : `${d >= 0 ? "+" : ""}${d}%`}</td>
                          </>
                        ) : <td colSpan={7} className="th-muted">기록 없음</td>}
                      </tr>
                    );
                  })}
                  <tr>
                    <td className="th-strong">합계</td>
                    <td className="num th-strong">{won(totals.net)}</td>
                    <td className="num th-strong">{won(totals.gross)}</td>
                    <td className="num th-strong">{won(totals.discount)}</td>
                    <td className="num th-strong">{totals.businessDays}일</td>
                    <td className="num th-strong">{won(totals.count)}</td>
                    <td className="num th-strong">{won(totals.avgTicket)}</td>
                    <td className="num th-muted">—</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <details style={{ marginTop: 14 }}>
              <summary className="th-small th-strong" style={{ cursor: "pointer" }}>결제수단 · 채널 · 공급가액 상세 보기</summary>
              <div className="th-tablewrap" style={{ marginTop: 10 }}>
                <table>
                  <thead>
                    <tr>
                      <th>월</th><th className="num">공급가액</th><th className="num">부가세</th><th className="num">카드+현금IC</th><th className="num">단순현금</th><th className="num">현금영수증</th><th className="num">기타</th><th className="num">일반</th><th className="num">포장</th><th className="num">배달</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filled.map((m) => (
                      <tr key={m.month}>
                        <td className="th-strong">{Number(m.month.slice(5))}월</td>
                        <td className="num">{won(m.supply)}</td>
                        <td className="num">{won(m.vat)}</td>
                        <td className="num">{won(m.payment.card)}</td>
                        <td className="num">{won(m.payment.cash)}</td>
                        <td className="num">{won(m.payment.cashReceipt)}</td>
                        <td className="num">{won(m.payment.other)}</td>
                        <td className="num">{won(m.channel.hall)}</td>
                        <td className="num">{won(m.channel.takeout)}</td>
                        <td className="num">{won(m.channel.delivery)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="th-grid c2" style={{ marginTop: 12 }}>
                <div>
                  <div className="th-muted th-small" style={{ marginBottom: 4 }}>결제수단 비중(실매출 기준)</div>
                  {paying.map((p) => <div key={p.l} className="th-row"><div className="grow">{p.l}</div><b>{won(p.v)}원</b><span className="th-muted th-small" style={{ width: 48, textAlign: "right" }}>{pct(p.v, totals.net)}%</span></div>)}
                </div>
                <div>
                  <div className="th-muted th-small" style={{ marginBottom: 4 }}>채널 비중(실매출 기준)</div>
                  {channels.map((c) => <div key={c.l} className="th-row"><div className="grow">{c.l}</div><b>{won(c.v)}원</b><span className="th-muted th-small" style={{ width: 48, textAlign: "right" }}>{pct(c.v, totals.net)}%</span></div>)}
                </div>
              </div>
            </details>
          </div>

          {(gaps.length > 0 || overlaps.length > 0) && (
            <div className="th-card" style={{ marginTop: 14 }}>
              <div className="th-cardhead">
                <h2>확인할 것</h2>
                <span className="th-muted th-small">합산하지 않고 원본 그대로 표시</span>
              </div>
              <div className="th-alerts">
                {gaps.map((m) => (
                  <div key={m.month} className="th-alert">
                    <span>{Number(m.month.slice(5))}월 결제합계 {won(paidOf(m))}원이 실매출 {won(m.net)}원과 {won(Math.abs(payGap(m)))}원 다릅니다. POS 결제수단 분류를 확인해 주세요.</span>
                  </div>
                ))}
              </div>
              {overlaps.length > 0 && (
                <>
                  <p className="th-small th-muted" style={{ margin: "10px 0 6px" }}>
                    아래 달은 일별 매출 기록(tx)이 이미 있습니다. POS 월별 종합은 이 표에 더하지 않습니다.
                  </p>
                  <div className="th-tablewrap">
                    <table>
                      <thead><tr><th>월</th><th className="num">POS 실매출(원본)</th><th className="num">일별 장부 합계(참고)</th><th className="num">차이</th></tr></thead>
                      <tbody>
                        {overlaps.map((m) => {
                          const led = ledgerByMonth.get(m.month) ?? 0;
                          return <tr key={m.month}><td className="th-strong">{Number(m.month.slice(5))}월</td><td className="num">{won(m.net)}</td><td className="num">{won(led)}</td><td className="num th-muted">{won(m.net - led)}</td></tr>;
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}

      {pending && (
        <Modal title="FirstPOS 월별종합 미리보기" onClose={() => setPending(null)}>
          <div className="th-muted th-small" style={{ marginBottom: 10 }}>{pending.fileName} · {pending.parsed.months.length}개월 · 실매출 합계 <b>{won(pending.parsed.totals.net)}원</b> ({pending.parsed.months[0]?.month} ~ {pending.parsed.months[pending.parsed.months.length - 1]?.month})</div>
          {th.storeIds.length > 1 && (
            <label className="th-field" style={{ marginBottom: 10 }}>저장할 매장
              <select value={uploadStore} onChange={(e) => setUploadStore(e.target.value as StoreId)}>
                {STORES.filter((s) => th.storeIds.includes(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          )}
          <div className="th-tablewrap" style={{ maxHeight: 300, overflowY: "auto" }}>
            <table>
              <thead><tr><th>월</th><th className="num">영업일</th><th className="num">실매출</th><th className="num">건수</th><th className="num">객단가</th></tr></thead>
              <tbody>
                {pending.parsed.months.map((m) => (
                  <tr key={m.month}><td className="th-strong">{m.month}</td><td className="num">{m.businessDays}일</td><td className="num">{won(m.net)}</td><td className="num">{won(m.count)}</td><td className="num">{won(m.avgTicket)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {pending.parsed.warnings.length > 0 && (
            <div className="th-alerts" style={{ marginTop: 10 }}>
              {pending.parsed.warnings.map((w, i) => <div key={i} className="th-alert"><span>{w}</span></div>)}
            </div>
          )}
          <p className="th-small th-muted" style={{ marginTop: 10 }}>
            같은 달의 월별 종합 기록이 있으면 이 엑셀 값으로 덮어씁니다. <b>일별 매출 기록(tx)은 바뀌지 않으며</b> 합산하지도 않습니다.
          </p>
          <div className="th-actions" style={{ marginTop: 14, justifyContent: "flex-end" }}>
            <button className="th-btn" onClick={() => setPending(null)}>취소</button>
            <button className="th-btn pri" disabled={busy || !pending.parsed.months.length} onClick={savePending}>{busy ? "저장 중…" : `${pending.parsed.months.length}개월 저장하기`}</button>
          </div>
        </Modal>
      )}

      {filled.length > 0 && (
        <p className="th-small th-muted" style={{ marginTop: 12 }}>
          {man(totals.net)}원 · FirstPOS 「매출관리 → 월별종합」 엑셀을 그대로 올립니다. 같은 파일을 다시 올려도 달마다 덮어써 중복이 생기지 않습니다.
        </p>
      )}
    </>
  );
}
