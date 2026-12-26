"use client";

// 배달 정산(/tablehub/delivery) — 배민·쿠팡이츠·요기요 정산표의 주문매출·차감(수수료·배달비·광고/프로모션·카드/결제수수료)·실입금을
// 나눠 저장하고, 실수수료율·괴리율·월별 비교를 보여 준다. 정산 기록(dlvsettle)은 장부 손익·매출 합계에 더하지 않는다.
// · 민감한 재무 지표라 매니저 이상만(서버에서도 직원에게는 내려보내지 않는다).
// · 예시(샘플)는 실제 정산표가 아니며 운영 DB에 저장하지 않는다 — 「예시로 계산해 보기」는 화면에서만 계산한다.
import { useState } from "react";
import { useTh } from "@th/lib/store";
import { Empty, Field, Kpi, Modal, PageHead, StoreSelect, useDefaultStore } from "@th/components/ui";
import { WonInput } from "@th/components/WonInput";
import { storeName } from "@th/lib/stores";
import {
  DELIVERY_PLATFORMS, SAMPLE_DELIVERY_SETTLEMENTS, calcDeliverySettlement, deliveryMonths, deliveryMonthlyComparison, deliveryRecordFromRow,
  deliveryRecordId, monthLabel, parseDeliveryPaste, summarizeDeliverySettlements, type DeliveryPasteRow,
} from "@th/lib/deliverySettlement";
import type { DeliveryPlatform, DeliverySettlement, StoreId } from "@th/lib/types";

const won = (n: number) => Math.round(n).toLocaleString("ko-KR");
const man = (n: number) => (Math.abs(n) >= 10000 ? `${Math.round(n / 10000).toLocaleString("ko-KR")}만` : Math.round(n).toLocaleString("ko-KR"));
const r1 = (n: number) => Math.round(n * 10) / 10;
const p1 = (n: number) => n.toFixed(1); // 비율 표시는 소수 1자리까지(17 → 17.0%)
const statusCls = (s: string) => (s === "확인 필요" ? "bad" : s === "일치" ? "good" : "warn");

export default function DeliveryPage() {
  const th = useTh();
  const [month, setMonth] = useState("");
  const [samplePreview, setSamplePreview] = useState(false);
  const [form, setForm] = useState<DeliverySettlement | "new" | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const records = th.all<DeliverySettlement>("dlvsettle").filter((r) => th.storeIds.includes(r.storeId));
  const viewRecords = samplePreview ? SAMPLE_DELIVERY_SETTLEMENTS : records;
  const scopeIds = samplePreview ? undefined : th.storeIds;
  const months = deliveryMonths(viewRecords, scopeIds);
  const effectiveMonth = month && months.includes(month) ? month : (months[0] || th.today.slice(0, 7));
  const summary = summarizeDeliverySettlements(viewRecords, { month: effectiveMonth, storeIds: scopeIds });
  const comparison = deliveryMonthlyComparison(viewRecords, { storeIds: scopeIds, limit: 6 });
  const cur = comparison.find((c) => c.month === effectiveMonth) ?? null;
  const prevRow = cur ? comparison[comparison.indexOf(cur) - 1] : undefined;
  const feeRateDelta = cur && prevRow ? r1(cur.effectiveFeeRate - prevRow.effectiveFeeRate) : null;
  const hasSample = viewRecords.some((r) => r.sample || r.source === "sample");
  const monthRecords = viewRecords
    .filter((r) => r.month === effectiveMonth && (samplePreview || th.storeIds.includes(r.storeId)))
    .sort((a, b) => b.orderRevenue - a.orderRevenue);
  const storeLabel = th.storeIds.length === 1 ? storeName(th.storeIds[0]) : "전체 매장";

  if (!th.can.staff) {
    return (
      <>
        <PageHead eyebrow="DELIVERY SETTLEMENT" title="배달 정산" lead="배달앱 정산표의 주문매출·차감·실입금을 분리해 봅니다." />
        <div className="th-card"><Empty>매니저·대표 권한 전용 메뉴입니다</Empty></div>
      </>
    );
  }

  async function removeRecord(r: DeliverySettlement) {
    if (!confirm(`${monthLabel(r.month)} ${r.platform} 정산 기록을 삭제할까요?`)) return;
    if (await th.remove(r.id)) th.toast("삭제했습니다.");
  }

  const mix = [
    { key: "commission", label: "중개수수료", amount: summary.commission },
    { key: "deliveryFee", label: "배달비", amount: summary.deliveryFee },
    { key: "adPromo", label: "광고·프로모션", amount: summary.adPromo },
    { key: "paymentFee", label: "카드·결제수수료", amount: summary.paymentFee },
    { key: "other", label: "기타 차감", amount: summary.otherDeduction },
  ].filter((x) => x.amount > 0);
  const mixPct = (v: number) => (summary.totalDeduction > 0 ? r1((v / summary.totalDeduction) * 100) : 0);

  return (
    <>
      <PageHead
        eyebrow="DELIVERY SETTLEMENT"
        title="배달 정산"
        lead="배민·쿠팡이츠·요기요 정산표에서 주문 매출과 차감(수수료·배달비·광고·결제수수료), 통장에 꽂히는 실입금을 나눠 실수수료율과 괴리율을 봅니다."
      >
        <button type="button" className="th-btn" onClick={() => setPasteOpen(true)}>CSV 붙여넣기</button>
        <button type="button" className="th-btn pri" onClick={() => setForm("new")}>정산 입력</button>
      </PageHead>

      {records.length === 0 && !samplePreview ? (
        <div className="th-card th-dlv-empty">
          <div className="th-cardhead">
            <div><h2>배달 정산표를 아직 넣지 않았습니다</h2><div className="th-muted th-small">{storeLabel}</div></div>
          </div>
          <div className="th-empty">
            배민·쿠팡이츠·요기요 사장님 사이트의 정산표를 보고, 주문매출·수수료·배달비·광고비·실입금을 한 줄로 넣어 주세요.<br />
            엑셀 정산 내역을 복사해 그대로 붙여넣어도 됩니다.
          </div>
          <div className="th-actions" style={{ justifyContent: "center", marginTop: 8 }}>
            <button type="button" className="th-btn pri" onClick={() => setForm("new")}>정산 1건 입력</button>
            <button type="button" className="th-btn" onClick={() => setPasteOpen(true)}>CSV 붙여넣기</button>
            <button type="button" className="th-btn" onClick={() => setSamplePreview(true)}>예시로 계산해 보기</button>
          </div>
          <p className="th-small th-muted" style={{ textAlign: "center", marginTop: 12 }}>
            예시는 실제 정산표가 아닌 샘플이며 저장되지 않습니다. 실제 숫자를 넣어야 기록됩니다.
          </p>
        </div>
      ) : (
        <>
          {samplePreview && (
            <div className="th-banner">
              <b>예시(샘플) 데이터</b>{" "}
              <span>실제 정산표가 아닌 샘플로 계산한 화면입니다. 저장되지 않습니다.</span>{" "}
              <button type="button" className="th-btn sm" onClick={() => setSamplePreview(false)}>예시 닫기</button>
            </div>
          )}
          {!samplePreview && hasSample && (
            <div className="th-banner"><b>예시(샘플) 정산 데이터</b>{" "}<span>실제 정산표가 아닌 샘플이 섞여 있습니다. 실제 숫자는 「정산 입력」으로 따로 등록해 주세요.</span></div>
          )}

          <div className="th-dlv-bar">
            <span className="th-muted th-small">정산월</span>
            <div className="th-dlv-monthsbtns" role="group" aria-label="정산월 선택">
              {months.slice(0, 12).map((m) => (
                <button key={m} type="button" className={`th-btn sm${m === effectiveMonth ? " pri" : ""}`} aria-pressed={m === effectiveMonth} onClick={() => setMonth(m)}>{monthLabel(m)}</button>
              ))}
            </div>
          </div>

          <div className="th-grid c4 th-dlv-kpis">
            <Kpi
              label="주문 매출" value={won(summary.orderRevenue)} unit="원"
              sub={summary.byPlatform.length ? summary.byPlatform.map((p) => `${p.platform} ${man(p.orderRevenue)}`).join(" · ") : "정산표 없음"}
            />
            <Kpi
              label="차감 합계" value={won(summary.totalDeduction)} unit="원"
              sub={<><span className={summary.effectiveFeeRate >= 20 ? "th-neg th-strong" : ""}>실수수료율 {p1(summary.effectiveFeeRate)}%</span> · 광고·프로모션 {p1(mixPct(summary.adPromo))}%</>}
            />
            <Kpi
              label="통장에 꽂히는 돈"
              value={summary.pendingCount === summary.count ? "확인 전" : won(summary.actualDeposit)}
              unit={summary.pendingCount === summary.count ? undefined : "원"}
              sub={summary.pendingCount === summary.count
                ? `정산 예정 ${won(summary.expectedDeposit)}원 · 입금 확인 전 ${summary.pendingCount}건`
                : <>정산 예정 {won(summary.expectedDeposit)}원{summary.depositGapRate == null ? "" : <> · 괴리율 {p1(summary.depositGapRate)}%</>}{summary.pendingCount ? ` · 확인 전 ${summary.pendingCount}건` : ""}</>}
            />
            <Kpi
              label="이번 달 신호"
              value={feeRateDelta == null ? "—" : `${feeRateDelta > 0 ? "+" : ""}${feeRateDelta.toFixed(1)}p`}
              tone={feeRateDelta != null && feeRateDelta > 0 ? "neg" : undefined}
              sub={feeRateDelta == null
                ? "비교할 전월 정산표가 없습니다"
                : <>전월 실수수료율 대비 · 괴리율 {summary.depositGapRate == null ? "—" : `${p1(summary.depositGapRate)}%`}</>}
            />
          </div>

          <div className={`th-dlv-signal${summary.effectiveFeeRate >= 20 ? " red" : ""}`}>
            <b>매출 {won(summary.orderRevenue)}원 중 {won(summary.totalDeduction)}원({p1(summary.effectiveFeeRate)}%)이 수수료·배달비·광고·결제수수료로 빠졌습니다.</b>
            <span>
              {summary.depositGapRate != null
                ? `주문 매출 100원 중 통장에 꽂힌 돈은 ${p1(100 - summary.depositGapRate)}원(괴리율 ${p1(summary.depositGapRate)}%). `
                : "실입금을 넣으면 괴리율을 계산합니다. "}
              {summary.effectiveFeeRate >= 20 ? "실수수료율 20% 이상 — 차감 항목을 확인해 보세요." : "실수수료율 20% 미만입니다."}
            </span>
          </div>

          <div className="th-card">
            <div className="th-cardhead">
              <div><h2>차감 구성</h2><div className="th-muted th-small">{monthLabel(effectiveMonth)} · 차감 합계 {won(summary.totalDeduction)}원</div></div>
              <span className="th-tag">실수수료율 {p1(summary.effectiveFeeRate)}%</span>
            </div>
            {mix.length === 0 ? <div className="th-empty">차감 내역이 없습니다</div> : (
              <>
                <div className="th-dlv-mixbar" role="img" aria-label="차감 구성 비중">
                  {mix.map((x) => <i key={x.key} className={`k-${x.key}`} style={{ width: `${mixPct(x.amount)}%` }} />)}
                </div>
                <div className="th-dlv-mixleg">
                  {mix.map((x) => (
                    <div key={x.key}><span><i className={`k-${x.key}`} />{x.label}</span><b>{won(x.amount)}원</b><em>{p1(mixPct(x.amount))}%</em></div>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="th-card">
            <div className="th-cardhead">
              <div><h2>플랫폼별 정산</h2><div className="th-muted th-small">{monthLabel(effectiveMonth)} · {summary.byPlatform.length}개 플랫폼</div></div>
            </div>
            {summary.byPlatform.length === 0 ? <Empty>이 달 정산 기록이 없습니다</Empty> : (
              <div className="th-dlv-plist">
                {summary.byPlatform.map((p) => (
                  <div key={p.platform} className="th-dlv-prow">
                    <div className="top">
                      <b className="nm">{p.platform}</b>
                      <span className={`th-tag ${statusCls(p.status)}`}>{p.status}</span>
                    </div>
                    <div className="nums">
                      <div><span>주문 매출</span><b>{won(p.orderRevenue)}</b></div>
                      <div><span>차감</span><b>−{won(p.totalDeduction)}</b></div>
                      <div><span>실수수료율</span><b className={p.effectiveFeeRate >= 20 ? "th-neg" : ""}>{p1(p.effectiveFeeRate)}%</b></div>
                      <div><span>정산 예정</span><b>{won(p.expectedDeposit)}</b></div>
                      <div><span>실입금</span><b>{p.pendingCount === p.count ? "확인 전" : won(p.actualDeposit)}</b></div>
                      <div><span>괴리율</span><b>{p.depositGapRate == null ? "—" : `${p1(p.depositGapRate)}%`}</b></div>
                    </div>
                    <div className="th-dlv-pdetail">
                      수수료 {won(p.commission)} · 배달비 {won(p.deliveryFee)} · 광고 {won(p.adPromo)}{p.paymentFee ? ` · 결제수수료 ${won(p.paymentFee)}` : ""}{p.depositDiff ? ` · 입금 차이 ${p.depositDiff > 0 ? "+" : "−"}${won(Math.abs(p.depositDiff))}` : ""}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="th-card">
            <div className="th-cardhead">
              <div><h2>월별 비교</h2><div className="th-muted th-small">최근 {comparison.length}개월 · 달을 누르면 그 달 정산을 봅니다</div></div>
            </div>
            {comparison.length === 0 ? <Empty>비교할 정산 기록이 없습니다</Empty> : (
              <div className="th-dlv-mlist">
                {[...comparison].reverse().map((c) => (
                  <button key={c.month} type="button" className={`th-dlv-mrow${c.month === effectiveMonth ? " on" : ""}`} onClick={() => setMonth(c.month)} aria-pressed={c.month === effectiveMonth}>
                    <span className="m">{monthLabel(c.month)}</span>
                    <span className="rev">주문매출 <b>{won(c.orderRevenue)}원</b></span>
                    <span className="rate">실수수료율 <b className={c.effectiveFeeRate >= 20 ? "th-neg" : ""}>{p1(c.effectiveFeeRate)}%</b>{c.feeRateDelta != null && <em className={c.feeRateDelta > 0 ? "th-neg" : "th-pos"}>{c.feeRateDelta > 0 ? "+" : ""}{c.feeRateDelta.toFixed(1)}p</em>}</span>
                    <span className="dep">괴리율 <b>{c.depositGapRate == null ? "—" : `${p1(c.depositGapRate)}%`}</b></span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="th-card">
            <div className="th-cardhead">
              <div><h2>정산 기록</h2><div className="th-muted th-small">{monthLabel(effectiveMonth)} · {monthRecords.length}건</div></div>
            </div>
            {monthRecords.length === 0 ? <Empty>이 달 정산 기록이 없습니다</Empty> : (
              <div className="th-list">
                {monthRecords.map((r) => {
                  const c = calcDeliverySettlement(r);
                  return (
                    <div className="th-row th-dlv-rec" key={r.id}>
                      <div className="grow">
                        <div className="l1">
                          <b>{r.platform}</b>
                          <span className="th-tag">{storeName(r.storeId)}</span>
                          {r.sample && <span className="th-tag warn">샘플</span>}
                          <span className={`th-tag ${statusCls(c.status)}`}>{c.status}</span>
                        </div>
                        <div className="th-muted th-small">
                          주문매출 {won(c.orderRevenue)} · 차감 {won(c.totalDeduction)} ({p1(c.effectiveFeeRate)}%) · 실입금 {c.actualDeposit == null ? "확인 전" : `${won(c.actualDeposit)}원`}
                          {c.depositDiff ? ` (정산 예정과 ${c.depositDiff > 0 ? "+" : "−"}${won(Math.abs(c.depositDiff))}원 차이)` : ""}
                          {r.memo ? ` · ${r.memo}` : ""}
                        </div>
                        {expanded === r.id && (
                          <div className="th-dlv-recdetail">
                            <div><span>사장님 부담 할인</span><b>{won(c.storeDiscount)}원</b></div>
                            <div><span>중개수수료</span><b>{won(c.commission)}원 ({p1(c.commissionRate)}%)</b></div>
                            <div><span>배달비</span><b>{won(c.deliveryFee)}원</b></div>
                            <div><span>광고·프로모션</span><b>{won(c.adPromo)}원 (차감의 {p1(c.adShare)}%)</b></div>
                            <div><span>카드·결제수수료</span><b>{won(c.paymentFee)}원</b></div>
                            {c.otherDeduction > 0 && <div><span>기타 차감</span><b>{won(c.otherDeduction)}원</b></div>}
                            <div><span>정산 예정</span><b>{won(c.expectedDeposit)}원</b></div>
                            <div><span>실입금</span><b>{c.actualDeposit == null ? "확인 전" : `${won(c.actualDeposit)}원`}</b></div>
                            {c.depositGapRate != null && <div><span>괴리율</span><b>{p1(c.depositGapRate)}% (매출 중 통장에 안 꽂힌 비율)</b></div>}
                          </div>
                        )}
                      </div>
                      <div className="th-actions">
                        <button type="button" className="th-btn sm ghost" onClick={() => setExpanded(expanded === r.id ? null : r.id)}>{expanded === r.id ? "접기" : "내역"}</button>
                        {!r.sample && <button type="button" className="th-btn sm ghost" onClick={() => setForm(r)}>수정</button>}
                        {!r.sample && <button type="button" className="th-btn sm ghost danger" onClick={() => removeRecord(r)}>삭제</button>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <p className="th-small th-muted" style={{ marginTop: 12 }}>
            실수수료율 = 차감 합계 ÷ 주문매출, 괴리율 = (주문매출 − 실입금) ÷ 주문매출입니다. 정산 기록은 장부의 매출·손익 합계에 더하지 않습니다(이중 합산 금지).
            주문자 이름·전화·주소는 저장하지 않습니다. 예시 숫자는 실제 정산표가 아닌 샘플입니다.
          </p>
        </>
      )}

      {form && (
        <DeliveryForm
          record={form === "new" ? null : form}
          initMonth={effectiveMonth}
          onClose={() => setForm(null)}
        />
      )}
      {pasteOpen && <DeliveryPasteModal initMonth={effectiveMonth || th.today.slice(0, 7)} onClose={() => setPasteOpen(false)} />}
    </>
  );
}

function DeliveryForm({ record, initMonth, onClose }: { record: DeliverySettlement | null; initMonth: string; onClose: () => void }) {
  const th = useTh();
  const def = useDefaultStore();
  const [storeId, setStoreId] = useState<StoreId>(record?.storeId ?? def);
  const [platform, setPlatform] = useState<DeliveryPlatform>(record?.platform ?? "배민");
  const [month, setMonth] = useState(record?.month ?? initMonth ?? th.today.slice(0, 7));
  const [orderRevenue, setOrderRevenue] = useState(record?.orderRevenue ?? 0);
  const [storeDiscount, setStoreDiscount] = useState(record?.storeDiscount ?? 0);
  const [commission, setCommission] = useState(record?.commission ?? 0);
  const [deliveryFee, setDeliveryFee] = useState(record?.deliveryFee ?? 0);
  const [adPromo, setAdPromo] = useState(record?.adPromo ?? 0);
  const [paymentFee, setPaymentFee] = useState(record?.paymentFee ?? 0);
  const [pending, setPending] = useState(record ? record.actualDeposit == null : true);
  const [actualDeposit, setActualDeposit] = useState(record?.actualDeposit ?? 0);
  const [memo, setMemo] = useState(record?.memo ?? "");
  const [busy, setBusy] = useState(false);

  const c = calcDeliverySettlement({ orderRevenue, storeDiscount, commission, deliveryFee, adPromo, paymentFee, actualDeposit: pending ? null : actualDeposit });

  async function save() {
    if (!month) return th.toast("정산월을 선택해 주세요.", true);
    if (!(orderRevenue > 0)) return th.toast("주문 매출을 입력해 주세요.", true);
    if (busy) return;
    setBusy(true);
    try {
      const id = deliveryRecordId(storeId, platform, month);
      const rec: DeliverySettlement = {
        id, kind: "dlvsettle", storeId, platform, month, date: `${month}-01`,
        orderRevenue: Math.round(orderRevenue), storeDiscount: Math.round(storeDiscount), commission: Math.round(commission),
        deliveryFee: Math.round(deliveryFee), adPromo: Math.round(adPromo), paymentFee: Math.round(paymentFee),
        actualDeposit: pending ? null : Math.round(actualDeposit),
        ...(memo.trim() ? { memo: memo.trim() } : {}),
        source: record?.source === "paste" ? "paste" : "manual",
      };
      const ok = await th.save(rec);
      if (!ok) return;
      if (record && record.id !== id) await th.remove(record.id);
      th.toast(`${monthLabel(month)} ${platform} 정산을 저장했습니다.`);
      onClose();
    } finally {
      setBusy(false);
    }
  }

  async function removeRecord() {
    if (!record) return;
    if (!confirm(`${monthLabel(record.month)} ${record.platform} 정산 기록을 삭제할까요?`)) return;
    setBusy(true);
    try {
      if (await th.remove(record.id)) { th.toast("삭제했습니다."); onClose(); }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={record ? "정산 수정" : "정산 입력"} onClose={onClose}>
      <div className="th-form">
        <Field label="매장"><StoreSelect value={storeId} onChange={setStoreId} /></Field>
        <Field label="플랫폼">
          <select value={platform} onChange={(e) => setPlatform(e.target.value as DeliveryPlatform)}>
            {DELIVERY_PLATFORMS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </Field>
        <Field label="정산월"><input className="th-input" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></Field>
        <Field label="주문 매출(원)"><WonInput className="th-input" value={orderRevenue} onValueChange={(v) => setOrderRevenue(v)} aria-label="주문 매출" /></Field>
        <Field label="사장님 부담 할인·쿠폰(원)"><WonInput className="th-input" value={storeDiscount} onValueChange={(v) => setStoreDiscount(v)} aria-label="사장님 부담 할인" /></Field>
        <Field label="중개·이용 수수료(원)"><WonInput className="th-input" value={commission} onValueChange={(v) => setCommission(v)} aria-label="중개 수수료" /></Field>
        <Field label="배달비·배달팁(원)"><WonInput className="th-input" value={deliveryFee} onValueChange={(v) => setDeliveryFee(v)} aria-label="배달비" /></Field>
        <Field label="광고·프로모션(원)"><WonInput className="th-input" value={adPromo} onValueChange={(v) => setAdPromo(v)} aria-label="광고 프로모션" /></Field>
        <Field label="카드·결제수수료(원)"><WonInput className="th-input" value={paymentFee} onValueChange={(v) => setPaymentFee(v)} aria-label="카드 결제수수료" /></Field>
        <Field label="실입금액(원)">
          {pending ? (
            <div className="th-small th-muted" style={{ padding: "8px 0" }}>아직 입금 전 — 정산 예정액 {won(c.expectedDeposit)}원</div>
          ) : (
            <WonInput className="th-input" value={actualDeposit} onValueChange={(v) => setActualDeposit(v)} aria-label="실입금액" />
          )}
        </Field>
        <Field label="입금 확인">
          <label className="th-dlv-check"><input type="checkbox" className="th-check" checked={pending} onChange={(e) => setPending(e.target.checked)} /> 아직 입금 전(확인 전)</label>
        </Field>
        <Field label="메모" wide><input className="th-input" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: 12월 1차 정산" /></Field>
      </div>

      <div className="th-dlv-preview" role="status">
        <div><span>실수수료율</span><b className={c.effectiveFeeRate >= 20 ? "th-neg" : ""}>{p1(c.effectiveFeeRate)}%</b></div>
        <div><span>정산 예정</span><b>{won(c.expectedDeposit)}원</b></div>
        <div><span>실입금</span><b>{c.actualDeposit == null ? "확인 전" : `${won(c.actualDeposit)}원`}</b></div>
        <div><span>괴리율</span><b>{c.depositGapRate == null ? "—" : `${p1(c.depositGapRate)}%`}</b></div>
        {c.status === "확인 필요" && <p className="th-small th-neg">정산 예정과 실입금이 {c.depositDiff! > 0 ? "+" : "−"}{won(Math.abs(c.depositDiff ?? 0))}원 다릅니다. 정산표를 확인해 주세요.</p>}
      </div>

      <div className="th-actions" style={{ marginTop: 12, justifyContent: "space-between" }}>
        {record ? <button type="button" className="th-btn sm danger" disabled={busy} onClick={removeRecord}>삭제</button> : <span />}
        <div className="th-actions">
          <button type="button" className="th-btn" onClick={onClose}>닫기</button>
          <button type="button" className="th-btn pri" disabled={busy} onClick={save}>{busy ? "저장 중…" : "저장"}</button>
        </div>
      </div>
    </Modal>
  );
}

function DeliveryPasteModal({ initMonth, onClose }: { initMonth: string; onClose: () => void }) {
  const th = useTh();
  const def = useDefaultStore();
  const [storeId, setStoreId] = useState<StoreId>(def);
  const [text, setText] = useState("");
  const [parsed, setParsed] = useState<{ rows: DeliveryPasteRow[]; errors: string[] } | null>(null);
  const [busy, setBusy] = useState(false);

  function preview() {
    const r = parseDeliveryPaste(text, { defaultMonth: initMonth });
    setParsed(r);
    if (!r.rows.length && !r.errors.length) th.toast("붙여넣은 내용이 없습니다.", true);
  }

  async function save() {
    if (!parsed?.rows.length) return;
    if (busy) return;
    setBusy(true);
    try {
      const recs = parsed.rows.map((row) => deliveryRecordFromRow(row, storeId, "paste"));
      const ok = await th.save(recs);
      if (ok) { th.toast(`${recs.length}건을 저장했습니다.`); onClose(); }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="배달 정산표 붙여넣기" onClose={onClose}>
      <p className="th-small th-muted" style={{ marginTop: 0 }}>
        엑셀에서 복사한 표(탭 구분)나 CSV를 그대로 붙여넣어 주세요. 첫 줄에 머리글이 있으면 이름으로 맞추고,
        없으면 <b>플랫폼 · 정산월 · 주문매출 · 할인 · 중개수수료 · 배달비 · 광고/프로모션 · 카드/결제수수료 · 실입금</b> 순서로 읽습니다.
        실입금 칸이 비어 있으면 「입금 확인 전」으로 저장합니다.
      </p>
      <div className="th-form" style={{ marginBottom: 10 }}>
        <Field label="저장할 매장"><StoreSelect value={storeId} onChange={setStoreId} /></Field>
        <Field label="정산월 기본값(월 칸이 없을 때)"><input className="th-input" value={initMonth} readOnly /></Field>
      </div>
      <textarea
        className="th-input th-dlv-paste" rows={7} value={text} onChange={(e) => { setText(e.target.value); setParsed(null); }}
        aria-label="정산표 붙여넣기"
        placeholder={"플랫폼,정산월,주문매출,할인,중개수수료,배달비,광고/프로모션,카드수수료,실입금\n배민,2026-12,18600000,640000,2245000,384000,312000,46000,14973000"}
      />
      <div className="th-actions" style={{ marginTop: 8 }}>
        <button type="button" className="th-btn" onClick={preview} disabled={busy}>미리보기</button>
        <span className="th-small th-muted">같은 매장·플랫폼·정산월은 1건으로 덮어씁니다.</span>
      </div>

      {parsed && (
        <div className="th-dlv-pasteprev">
          {parsed.errors.length > 0 && (
            <div className="th-alerts" style={{ marginBottom: 8 }}>
              {parsed.errors.map((e, i) => <div className="th-alert" key={i}>{e}</div>)}
            </div>
          )}
          {parsed.rows.length === 0 ? <div className="th-empty">읽은 정산 줄이 없습니다.</div> : (
            <div className="th-tablewrap">
              <table>
                <thead><tr><th>플랫폼</th><th>정산월</th><th className="num">주문매출</th><th className="num">차감</th><th className="num">실수수료율</th><th className="num">실입금</th></tr></thead>
                <tbody>
                  {parsed.rows.map((r, i) => {
                    const c = calcDeliverySettlement(r);
                    return (
                      <tr key={i}><td>{r.platform}</td><td>{r.month}</td><td className="num">{won(r.orderRevenue)}</td><td className="num">{won(c.totalDeduction)}</td><td className={`num ${c.effectiveFeeRate >= 20 ? "th-neg" : ""}`}>{p1(c.effectiveFeeRate)}%</td><td className="num">{r.actualDeposit == null ? "확인 전" : won(r.actualDeposit)}</td></tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="th-actions" style={{ marginTop: 10, justifyContent: "flex-end" }}>
            <button type="button" className="th-btn" onClick={onClose}>닫기</button>
            <button type="button" className="th-btn pri" disabled={busy || !parsed.rows.length} onClick={save}>{busy ? "저장 중…" : `${parsed.rows.length}건 저장`}</button>
          </div>
        </div>
      )}
    </Modal>
  );
}
