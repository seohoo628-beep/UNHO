"use client";

import { Suspense, useEffect, useMemo, useState, type ChangeEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTh, uid } from "@th/lib/store";
import { Empty, Field, Kpi, Modal, PageHead, Seg, StoreSelect, download, shrinkImage, useDefaultStore } from "@th/components/ui";
import { ImportWizard } from "@th/components/ImportWizard";
import { PosMonthStrip } from "@th/components/PosMonthSummaryCard";
import { PeriodNavigator } from "@th/components/PeriodNavigator";
import { openPhotoSheet } from "@th/components/PhotoSheet";
import { showReceiptProfitToast } from "@th/components/ReceiptProfitToast";
import { WonInput } from "@th/components/WonInput";
import { LedgerOnly } from "@th/components/LedgerOnly";
import { STORES, storeName } from "@th/lib/stores";
import { periodRange, summarize, todayKst, won, type Period } from "@th/lib/finance";
import { applyTxEdit, TX_EDIT_TYPES, validateTxEdit, type TxEditInput } from "@th/lib/txEdit";
import { matchLedgerCategory, parseLedgerQuery, type LedgerFilter } from "@th/lib/homeKpi";
import { posPeriodCoverage, posPeriodTotals, withPosSales, type PosPeriodKind } from "@th/lib/posMonth";
import { ledgerKpiCards } from "@th/lib/kpiLabels";
import { toCsv } from "@th/lib/importer";
import { applyPurchase } from "@th/lib/inventory";
import { parseTxText } from "@th/lib/textparse";
import { canDeleteRecord, isChanged } from "@th/lib/audit";
import { mergeTxsAfterSave, receiptProfitFeedback } from "@th/lib/receiptFeedback";
import { CHANNELS, DELIVERY_CHANNELS, type Batch, type CashCount, type Channel, type FixedCost, type Ingredient, type PosMonth, type StoreId, type StoreSettings, type Tx, type TxItem } from "@th/lib/types";
import { thAiText, thReadReceipt, thReadSalesReceipt, thSavePhoto } from "@th/server/actions";
import { CLOSE_HALL, CASH_ALERT, buildCashCount, buildCloseTxs, cashCountId, closeAmountsOf, closeKey, closeTotals, isCloseTx, RECEIPT_SALES_MEMO, type CloseAmounts } from "@th/lib/close";
import { salesAmounts, salesCheck } from "@th/lib/receiptSales";

const PERIODS: Period[] = ["일", "주", "월", "년"];
const EXP_CATS = ["식자재", "주류", "소모품", "인건비", "임대료", "공과금", "수수료", "마케팅", "수선", "기타"];
/** 그 매장에 사업자등록증으로 세팅한 업종별 지출 카테고리가 있으면 그것을 먼저 보여 준다. */
const expenseCatsFor = (settings: readonly StoreSettings[], storeId: StoreId, current?: string): string[] => {
  const saved = settings.find((s) => s.storeId === storeId)?.expenseCategories;
  const base = saved?.length ? saved : EXP_CATS;
  return current && !base.includes(current) ? [current, ...base] : base;
};
type Filter = LedgerFilter;
// 화면에는 사장님 말로: 거래내역(tx) → 「돈 들어온 것·나간 것」, 매출 → 들어온 돈, 매입·지출 → 나간 돈.
const FILTER_OPTIONS: { v: Filter; l: string }[] = [{ v: "전체", l: "전체" }, { v: "매출", l: "들어온 돈" }, { v: "매입·지출", l: "나간 돈" }];
/** 장부 한 줄에 덧붙이는 메모: 거래처·메모·할인. */
const noteOf = (t: Tx) => [t.vendor, t.memo, t.discount ? `할인 ${t.discount.toLocaleString("ko-KR")}원` : ""].filter(Boolean).join(" · ");

function Ledger() {
  const th = useTh();
  // 장부(tx)는 대표 또는 장부 권한을 받은 매니저가 이 화면을 쓴다(LedgerOnly). 삭제는 대표만.
  const canDeleteTx = canDeleteRecord(th.role, "tx");
  const qs = useSearchParams();
  const router = useRouter();
  // 홈 카드·인건비·식자재·지출 드릴다운: 주소의 period·date·filter·category 로 기간·필터를 바로 건다.
  const q0 = parseLedgerQuery((k) => qs.get(k), th.today || todayKst());
  const [period, setPeriod] = useState<Period>(q0.period);
  const [anchor, setAnchor] = useState<string>(q0.anchor); // 기간 기준일(어제 카드는 어제 날짜)
  const [filter, setFilter] = useState<Filter>(q0.filter);
  const [category, setCategory] = useState<string>(q0.category);
  const [heroTab, setHeroTab] = useState<HeroTab>("매출");
  const [editing, setEditing] = useState<Tx | null>(null); // 장부 행 수정 모달에 올린 거래
  const [modal, setModal] = useState<null | "import" | "bank" | "purchase" | "add" | "receipt" | "paste" | "batches" | "close">(null);
  const [more, setMore] = useState(false);
  const [sales, setSales] = useState<{ file: File; key: number } | null>(null);
  const heroStore = useDefaultStore();
  useEffect(() => { if (qs.get("import")) setModal("import"); if (qs.get("close")) setModal("close"); if (qs.get("add")) setModal("add"); }, [qs]);
  // 주소가 바뀌어 들어오면(드릴다운·뒤로가기) 그 기간·필터를 다시 건다.
  useEffect(() => {
    const q = parseLedgerQuery((k) => qs.get(k), th.today || todayKst());
    setPeriod(q.period); setAnchor(q.anchor); setFilter(q.filter); setCategory(q.category);
  }, [qs, th.today]);
  const { from, to } = periodRange(period, anchor);
  const hasQuery = !!(qs.get("period") || qs.get("date") || qs.get("filter") || qs.get("category"));
  const txs = th.of<Tx>("tx").filter((t) => t.date >= from && t.date <= to);
  const shown = txs.filter((t) => (filter === "전체" || (filter === "매출" ? t.type === "매출" : t.type !== "매출")) && matchLedgerCategory(t, category)).sort((a, b) => (b.date + (b.time ?? "")).localeCompare(a.date + (a.time ?? "")));
  /** 기간을 직접 바꿀 때는 기준일을 오늘로 돌린다(어제로 들어왔던 날짜 기준이 남지 않게). */
  function pickPeriod(p: Period) { setPeriod(p); setAnchor(th.today || todayKst()); }
  function clearQuery() { setPeriod("월"); setAnchor(th.today || todayKst()); setFilter("전체"); setCategory(""); if (hasQuery) router.replace("/tablehub/ledger"); }
  // 장부 목록은 비영업 분리 항목까지 그대로 보여 주므로 합계도 전부 포함한다(영업손익은 대시보드·손익 화면 기준).
  const sum = summarize({ txs: th.all<Tx>("tx"), fixed: [], from, to, storeIds: th.storeIds, includeNonOperating: true });
  // 월·년 기간에 POS 월별 원본(posmonth)이 있으면 「조회 매출」은 tx 에 더하지 않고 POS 실매출을 바로 쓴다.
  const posRecords = th.of<PosMonth>("posmonth");
  const posKind: PosPeriodKind | null = period === "월" || period === "년" ? period : null;
  const posRaw = posKind ? posPeriodTotals(posRecords, th.storeIds, posKind, anchor) : null;
  // 선택한 매장 범위를 POS 기록이 모두 덮을 때만 POS 원본을 매출로 쓴다 — 일부 매장만 POS 면 장부 지출과 범위가 달라져 원가율이 왜곡된다.
  const posCov = posKind ? posPeriodCoverage(posRecords, th.storeIds, posKind, anchor) : null;
  const posPartial = !!posRaw && !!posCov && !posCov.full;
  const pos = posRaw && posCov?.full ? posRaw : null;
  const view = pos ? withPosSales(sum, pos.net) : sum;
  const pending = th.of<Tx>("tx").filter((t) => t.type === "매출" && t.settle && t.settleDate && t.settleDate >= th.today).reduce((a, t) => a + (t.settle ?? 0), 0);
  // KPI 값·부제는 한곳(kpiLabels)에서 만든다 — 원가율 분모는 조회 매출과 같은 기간·기준(POS 원본 반영 시 POS 매출)을 쓴다.
  const kpi = ledgerKpiCards({ sum, view, pos: pos ? { label: pos.label, count: pos.count, months: pos.months } : null, posPartial: posPartial ? { covered: posCov!.posStores.length, total: th.storeIds.length } : null, period: posKind ?? "월", pending });

  function exportCsv() {
    download(`테이블허브_장부_${from}_${to}.csv`, toCsv([["거래일", "시각", "매장", "유형", "채널", "분류", "거래처", "결제", "금액", "수수료", "정산예정액", "정산예정일", "메모"],
      ...shown.map((t) => [t.date, t.time ?? "", storeName(t.storeId), t.type, t.channel ?? "", t.category, t.vendor ?? "", t.pay ?? "", t.amount, t.fee ?? "", t.settle ?? "", t.settleDate ?? "", t.memo ?? ""])]));
  }

  return (
    <>
      <PageHead eyebrow="FINANCIAL OVERVIEW" title="돈 들어온 것·나간 것" lead={hasQuery ? "홈에서 고른 기간·분류의 장부만 보고 있습니다. 다른 기간·유형은 아래에서 바로 바꿉니다." : "매출은 영수증 사진 한 장, 매입·지출은 영수증·은행내역·직접 입력으로 끝냅니다."} />
      {/* 홈 카드·인건비·식자재·지출을 누르면 이 화면으로: 입력용 히어로는 접고(filtered view) */}
      {!hasQuery && <PosMonthStrip />}
      {!hasQuery && (
        <ReceiptHero
          tab={heroTab} onTab={setHeroTab} storeLabel={storeName(heroStore)} highlight={!!qs.get("shot")}
          onFile={(file) => setSales({ file, key: Date.now() })} onClose={() => setModal("close")}
          onReceipt={() => setModal("receipt")} onBank={() => setModal("bank")} onManual={() => setModal("add")}
        />
      )}
      {!hasQuery && (
      <div className="th-more">
        <button className="th-morebtn" aria-expanded={more} aria-controls="th-more-tools" onClick={() => setMore((v) => !v)}>
          <b>관리자·기타 도구</b><span>더보기 {more ? "▴" : "▾"}</span>
        </button>
        {more && (
          <div className="th-moregrid" id="th-more-tools">
            <button className="th-btn" onClick={exportCsv}>CSV 내보내기</button>
            <button className="th-btn" onClick={() => setModal("batches")}>가져오기 이력</button>
            <button className="th-btn" onClick={() => setModal("paste")}>문자 붙여넣기</button>
            <button className="th-btn" onClick={() => setModal("purchase")}>품목 매입 엑셀</button>
          </div>
        )}
      </div>
      )}
      {!hasQuery && <button className="th-fab" onClick={() => setModal("close")} aria-label="일 매출 마감 입력">일 매출 마감</button>}
      {/* 홈 카드·인건비·식자재·지출 드릴다운: 기간·분류 필터를 맨 위에 먼저 보여 준다. */}
      {hasQuery && (
        <div className="th-lqbar" role="status" aria-label="적용된 필터">
          <b>적용된 필터</b>
          <span className="th-lqtip">기간 {period} · {from === to ? from : `${from} — ${to}`}</span>
          <span className="th-lqtip">유형 {filter}</span>
          {category && <span className="th-lqtip">분류 {category}<button type="button" aria-label="분류 필터 해제" onClick={() => setCategory("")}>×</button></span>}
          <button type="button" className="th-btn sm" onClick={clearQuery}>필터 해제</button>
        </div>
      )}

      {/* 드릴다운(dd)으로 들어오면 필터 바 바로 아래에 장부 목록을 먼저, 요약 KPI 는 그 아래에 둔다. */}
      <div className={hasQuery ? "th-ldwrap dd" : "th-ldwrap"}>
      <div className="th-grid c4">
        <Kpi label={kpi.sales.label} badge={pos ? <span className="th-tag">POS 원본 반영</span> : posPartial ? <span className="th-tag">장부 기준</span> : undefined} value={kpi.sales.value} unit={kpi.sales.unit} sub={kpi.sales.sub} />
        <Kpi label={kpi.expense.label} value={kpi.expense.value} unit={kpi.expense.unit} sub={kpi.expense.sub} />
        <Kpi label={kpi.fee.label} value={kpi.fee.value} unit={kpi.fee.unit} sub={kpi.fee.sub} />
        <Kpi label={kpi.settle.label} value={kpi.settle.value} unit={kpi.settle.unit} sub={kpi.settle.sub} />
      </div>

      <div className="th-card" id="th-ledger-list">
        <div className="th-cardhead">
          <div><h2>돈 들어온 것·나간 것</h2><div className="th-muted th-small">{from} — {to} · {shown.length}건{shown.length > 300 ? " (최근 300건 표시)" : ""}</div></div>
          <div className="th-actions">
            <Seg value={filter} options={FILTER_OPTIONS} onChange={setFilter} />
            <Seg value={period} options={PERIODS} onChange={pickPeriod} />
          </div>
        </div>
        {/* 기간 탐색기: ‹ 2026년 12월 ▾ › — 고른 기간이 위 날짜 범위·목록·합계에 그대로 반영된다. */}
        <PeriodNavigator period={period} anchor={anchor} today={th.today || todayKst()} onChange={setAnchor} />
        {shown.length === 0 ? (
          <Empty>{from} — {to} 기간{category ? ` · ${category}` : ""}에 기록이 없습니다.{category ? <div style={{ marginTop: 8 }}><button type="button" className="th-btn sm" onClick={() => setCategory("")}>분류 필터 해제</button></div> : null}<span> 사업자등록증으로 매장을 확인하고 영수증 1장을 찍으면 바로 시작됩니다.</span><div style={{ marginTop: 10 }} className="th-actions"><button type="button" className="th-btn pri sm" onClick={openPhotoSheet}>사진 촬영</button><a className="th-btn sm" href="/tablehub/stores">사업자등록증으로 매장 확인</a></div></Empty>
        ) : (
          <>
          <div className="th-mcards">
            {shown.slice(0, 300).map((t) => (
              <div className="th-mcard" key={t.id}>
                <div className="grow">
                  <div className="l1"><span className={`th-tag ${t.type === "매출" ? "good" : ""}`}>{t.type}</span><b>{t.type === "매출" ? t.channel ?? "홀" : t.category}</b></div>
                  <div className="l2">{t.date.slice(5).replace("-", ".")} {t.time} · {storeName(t.storeId)}{noteOf(t) ? ` · ${noteOf(t)}` : ""}</div>
                  {t.fee ? <div className="l2">수수료 {t.fee.toLocaleString("ko-KR")}원{t.feeEstimated ? " 추정" : ""}</div> : null}
                </div>
                <div className="side"><b className={t.type === "매출" ? "th-pos" : ""}>{t.type === "매출" ? "+" : "−"}{t.amount.toLocaleString("ko-KR")}</b><div className="acts"><button className="th-btn sm ghost" data-edit="1" onClick={() => setEditing(t)}>수정</button>{canDeleteTx
                  ? <button className="th-btn sm ghost danger" onClick={() => confirm("이 거래를 삭제할까요?") && th.remove(t.id)}>삭제</button>
                  : <button className="th-btn sm ghost" disabled title="장부 기록 삭제는 대표 권한만 할 수 있습니다.">삭제</button>}</div></div>
              </div>
            ))}
          </div>
          <div className="th-tablewrap th-desk">
            <table>
              <thead><tr><th>거래일</th><th>매장</th><th>유형</th><th>채널·분류</th><th>내용</th><th className="num">금액(원)</th><th className="num">수수료(원)</th><th /></tr></thead>
              <tbody>
                {shown.slice(0, 300).map((t) => (
                  <tr key={t.id}>
                    <td>{t.date.slice(5)} <span className="th-muted">{t.time}</span></td>
                    <td>{storeName(t.storeId)}</td>
                    <td><span className={`th-tag ${t.type === "매출" ? "good" : ""}`}>{t.type}</span></td>
                    <td>{t.type === "매출" ? t.channel ?? "홀" : t.category}</td>
                    <td className="th-muted">{noteOf(t)}{t.items?.length ? ` · 품목 ${t.items.length}개` : ""}</td>
                    <td className="num th-strong">{t.amount.toLocaleString("ko-KR")}</td>
                    <td className="num th-muted">{t.fee ? `${t.fee.toLocaleString("ko-KR")}${t.feeEstimated ? " 추정" : ""}` : ""}</td>
                    <td className="num"><div className="th-rowacts"><button className="th-btn sm ghost" data-edit="1" onClick={() => setEditing(t)}>수정</button>{canDeleteTx
                      ? <button className="th-btn sm ghost danger" onClick={() => confirm("이 거래를 삭제할까요?") && th.remove(t.id)}>삭제</button>
                      : <button className="th-btn sm ghost" disabled title="장부 기록 삭제는 대표 권한만 할 수 있습니다.">삭제</button>}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
        <p className="th-small th-muted" style={{ marginTop: 10 }}>{pos ? `${pos.label} POS 실매출은 위 「조회 매출」에 반영 · 아래 목록은 일별 장부 기록입니다 · ` : ""}{from} — {to} · {shown.length}건{shown.length > 300 ? " (최근 300건 표시)" : ""} · 금액은 부가세 포함 기준입니다.</p>
        {kpi.nonOpNote && <p className="th-small th-muted" style={{ marginTop: 6 }}>{kpi.nonOpNote}</p>}
        {kpi.posPartialNote && <p className="th-small th-muted" style={{ marginTop: 6 }}>{kpi.posPartialNote}</p>}
        {!canDeleteTx && <p className="th-small th-muted" style={{ marginTop: 6 }}>장부 기록 삭제는 대표 권한만 할 수 있습니다.</p>}
      </div>
      </div>

      {modal === "import" && <ImportWizard onClose={() => setModal(null)} only={["tx-sales", "tx-expense", "tx-purchase", "menusale"]} />}
      {modal === "bank" && <ImportWizard onClose={() => setModal(null)} only={["tx-expense", "tx-purchase"]} initialSource="은행 거래내역(지출)" title="은행 CSV·엑셀 등록" />}
      {modal === "purchase" && <ImportWizard onClose={() => setModal(null)} only={["tx-purchase"]} />}
      {modal === "close" && <DailyClose onClose={() => setModal(null)} initDate={/^\d{4}-\d{2}-\d{2}$/.test(qs.get("close") ?? "") ? qs.get("close")! : undefined} initStore={STORES.find((x) => x.id === qs.get("store"))?.id} />}
      {modal === "add" && <AddTx onClose={() => setModal(null)} initType="매입" />}
      {editing && <TxEdit key={editing.id} tx={editing} onClose={() => setEditing(null)} />}
      {modal === "receipt" && <Receipt onClose={() => setModal(null)} />}
      {modal === "paste" && <PasteTx onClose={() => setModal(null)} />}
      {modal === "batches" && <Batches onClose={() => setModal(null)} />}
      {sales && <SalesReceipt key={sales.key} initialFile={sales.file} onClose={() => setSales(null)} />}
    </>
  );
}

// 장부(돈 들어온 것·나간 것)는 대표 권한(owner·master) 전용 — 아니면 「대표 권한만 열람할 수 있습니다」만 보여 준다.
export default function Page() { return <LedgerOnly><Suspense fallback={null}><Ledger /></Suspense></LedgerOnly>; }

function CameraIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.2l1.1-1.8h6.4L16.3 6h1.2A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5z" /><circle cx="12" cy="12.4" r="3.4" /></svg>;
}
function AlbumIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><circle cx="9" cy="10" r="1.6" /><path d="m4.5 17 4.7-4.4 3.3 3 2.6-2.2 4.4 3.8" /></svg>;
}
function ReceiptIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 3h12v18l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21z" /><path d="M9 8h6M9 11.5h6M9 15h3.5" /></svg>;
}
function BankIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 9.5 12 4l8.5 5.5" /><path d="M5.5 10v8M9.8 10v8M14.2 10v8M18.5 10v8" /><path d="M3.5 20.5h17" /></svg>;
}
function PenIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0 0-3L17.5 5.5a2.1 2.1 0 0 0-3 0L4 16z" /><path d="m13.5 6.5 4 4" /></svg>;
}

type HeroTab = "매출" | "매입·지출";
type HeroProps = {
  tab: HeroTab; onTab: (t: HeroTab) => void; storeLabel: string; highlight?: boolean;
  onFile: (f: File) => void; onClose: () => void;
  onReceipt: () => void; onBank: () => void; onManual: () => void;
};

/** 맨 위 히어로 카드 — 상단 [ 들어온 돈 | 나간 돈 ] 스위치로 입력 방법을 고른다. */
function ReceiptHero({ tab, onTab, storeLabel, highlight, onFile, onClose, onReceipt, onBank, onManual }: HeroProps) {
  const pick = (e: ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); };
  return (
    <section className={`th-shot${highlight ? " shot-focus" : ""}`} aria-label="매출·매입 지출 입력">
      <div className="th-shotseg" role="tablist" aria-label="입력 종류 선택">
        <button type="button" role="tab" aria-selected={tab === "매출"} className={tab === "매출" ? "on" : ""} onClick={() => onTab("매출")}>들어온 돈</button>
        <button type="button" role="tab" aria-selected={tab === "매입·지출"} className={tab === "매입·지출" ? "on" : ""} onClick={() => onTab("매입·지출")}>나간 돈</button>
      </div>
      {tab === "매출" ? (
        <div role="tabpanel" aria-label="매출 입력">
          <div className="eyebrow">원탭 매출 입력</div>
          <h2>영수증 사진 찍어서 매출 입력</h2>
          <p>마감 영수증이나 일매출 정산서를 찍으면 날짜·총매출·카드·현금·할인이 자동으로 채워집니다. 숫자만 확인하고 저장하세요.</p>
          <div className="th-shotbtns">
            <label className="th-shotbtn pri">
              <input type="file" accept="image/*" capture="environment" onChange={pick} aria-label="카메라로 영수증 촬영" />
              <CameraIcon />카메라로 촬영
            </label>
            <label className="th-shotbtn">
              <input type="file" accept="image/*,application/pdf" onChange={pick} aria-label="앨범에서 영수증 선택" />
              <AlbumIcon />앨범에서 선택
            </label>
          </div>
          <div className="th-shotfoot">
            <span>{storeLabel} · 저장 전 숫자 한 번만 확인</span>
            <button className="th-btn sm" onClick={onClose}>영수증 없이 일 매출 마감</button>
          </div>
        </div>
      ) : (
        <div role="tabpanel" aria-label="매입·지출 입력">
          <div className="eyebrow">매입·지출 입력</div>
          <h2>영수증·은행내역·직접 입력</h2>
          <p>영수증 사진·PDF는 거래처·품목을 자동으로 읽고, 은행 CSV·엑셀은 올린 뒤 미리보기로 확인해 저장합니다.</p>
          <div className="th-shotbtns three">
            <button type="button" className="th-shotbtn pri" onClick={onReceipt}><ReceiptIcon />영수증 사진·PDF</button>
            <button type="button" className="th-shotbtn" onClick={onBank}><BankIcon />은행 CSV·엑셀 등록</button>
            <button type="button" className="th-shotbtn" onClick={onManual}><PenIcon />직접 입력</button>
          </div>
          <div className="th-shotfoot">
            <span>{storeLabel} · 저장 전 미리보기에서 한 번만 확인</span>
          </div>
        </div>
      )}
    </section>
  );
}

type SalesForm = { date: string; total: number; card: number; cash: number; other: number; discount: number };
const UNSURE_LABEL: Record<string, string> = { date: "날짜", total: "총매출", card: "카드", cash: "현금", other: "기타", discount: "할인", count: "장수", vendor: "매장명" };

/** 영수증 사진 → 자동 인식 → 숫자 확인 → 매출 저장. 저장하면 일 매출 마감과 같은 기록(홀|카드·홀|현금·홀|기타)으로 들어간다. */
function SalesReceipt({ onClose, initialFile }: { onClose: () => void; initialFile: File }) {
  const th = useTh();
  const [storeId, setStoreId] = useState<StoreId>(useDefaultStore());
  const [img, setImg] = useState("");
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [unsure, setUnsure] = useState<string[]>([]);
  const [count, setCount] = useState(1);
  const [f, setF] = useState<SalesForm>({ date: th.today, total: 0, card: 0, cash: 0, other: 0, discount: 0 });

  async function load(file: File) {
    setBusy(true); setUnsure([]); setCount(1);
    try {
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      if (isPdf && file.size > 3 * 1024 * 1024) { setBusy(false); return th.toast("PDF는 3MB 이하로 올려 주세요.", true); }
      const url = isPdf ? await readDataUrl(file, "application/pdf") : await shrinkImage(file);
      setImg(url);
      if (th.mode !== "live" || !th.ai) {
        setBusy(false);
        th.toast(th.mode === "live" ? "AI 키가 없어 자동 인식 없이 숫자를 직접 넣습니다." : "체험 화면에서는 자동 인식을 하지 않습니다. 숫자를 직접 넣어 보세요.");
        return;
      }
      const r = await thReadSalesReceipt(url);
      setBusy(false);
      if (!r.ok) return th.toast(r.error, true);
      const d = r.data;
      setF({ date: d.date || th.today, total: d.total, card: d.card, cash: d.cash, other: d.other, discount: d.discount });
      setCount(d.count); setUnsure(d.unsure);
      if (d.date) th.toast(`영수증에서 ${d.date.slice(5).replace("-", "/")} 매출 ${won(d.total)}을 읽었습니다.`);
    } catch (e) { setBusy(false); th.toast((e as Error).message, true); }
  }
  useEffect(() => { void load(initialFile); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [initialFile]);

  const chk = salesCheck({ total: f.total, card: f.card, cash: f.cash, other: f.other });
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(f.date);
  const allTx = th.all<Tx>("tx");
  const priorSum = dateOk ? closeTotals(closeAmountsOf(allTx, storeId, f.date)).total : 0;
  const others = dateOk ? allTx.filter((t) => t.storeId === storeId && t.date === f.date && t.type === "매출" && !isCloseTx(t)) : [];
  const othersSum = others.reduce((a, t) => a + t.amount, 0);
  const setAmount = (k: "total" | "card" | "cash" | "other" | "discount") => (n: number) =>
    setF((v) => ({ ...v, [k]: n }));

  async function submit() {
    if (saving) return;
    if (!dateOk) return th.toast("날짜를 확인해 주세요.", true);
    const amounts = salesAmounts({ total: f.total, card: f.card, cash: f.cash, other: f.other });
    const t = closeTotals(amounts);
    if (!t.total) return th.toast("총매출을 입력해 주세요.", true);
    if (chk.diff < 0 && !confirm(`카드·현금·기타 합계 ${won(chk.sum)}이 총매출보다 ${won(-chk.diff)} 많습니다. 그래도 저장할까요?`)) return;
    if (priorSum > 0 && !confirm(`이 날짜에 저장된 마감 ${won(priorSum)}이 있습니다. 영수증 금액 ${won(t.total)}으로 덮어쓸까요?`)) return;
    // 직원 계정은 기존 마감 칸을 0으로 지우는 삭제(thRemove)를 할 수 없다 — 사진 저장·매출 저장 전에 먼저 알린다.
    const cleared = buildCloseTxs(storeId, f.date, amounts, th.settings(storeId).feeRates).removeIds.filter((id) => allTx.some((x) => x.id === id));
    if (cleared.length && !th.can.staff) return th.toast("직원 계정은 기존 매출 마감 금액을 0으로 지우는 삭제를 할 수 없습니다. 금액을 고쳐 저장하거나 매니저에게 요청해 주세요.", true);
    setSaving(true);
    const beforeTxs = th.all<Tx>("tx");
    let photo: string | undefined;
    if (img && th.mode === "live") { const p = await thSavePhoto(storeId, img); if (p.ok) photo = p.data; }
    const { save, removeIds } = buildCloseTxs(storeId, f.date, amounts, th.settings(storeId).feeRates, { memo: RECEIPT_SALES_MEMO, discount: f.discount, photo });
    const gone = removeIds.filter((id) => beforeTxs.some((x) => x.id === id));
    const ok = (save.length ? await th.save(save) : true) && (gone.length ? await th.remove(gone) : true);
    setSaving(false);
    if (ok) {
      const afterTxs = mergeTxsAfterSave(beforeTxs, save, gone);
      showReceiptProfitToast(receiptProfitFeedback({ beforeTxs, afterTxs, storeIds: [storeId], date: f.date, fixed: th.all<FixedCost>("fixed") }, th.today), 1);
      onClose();
    }
  }

  const repick = (e: ChangeEvent<HTMLInputElement>) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void load(file); };
  return (
    <Modal title="영수증 사진으로 매출 입력" onClose={onClose}>
      <div className="th-form" style={{ marginBottom: 10 }}><Field label="매장"><StoreSelect value={storeId} onChange={setStoreId} /></Field></div>
      <div className="th-shotdrop">
        {img && img.startsWith("data:application/pdf") ? <span className="pdf">PDF<br />영수증</span> : img ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={img} alt="영수증 사진" />
        ) : <span className="pdf">사진<br />없음</span>}
        <div className="grow">
          <b>{busy ? "영수증을 읽고 있습니다…" : img ? (count > 1 ? `영수증 ${count}장 합계` : "영수증을 읽었습니다") : "영수증 사진"}</b>
          <span>{busy ? "날짜·총매출·카드·현금·할인을 찾는 중" : "다른 사진으로 바꾸려면 오른쪽 버튼을 누르세요."}</span>
        </div>
        <div className="acts">
          <label className="th-btn sm"><input type="file" accept="image/*" capture="environment" onChange={repick} />다시 촬영</label>
          <label className="th-btn sm"><input type="file" accept="image/*,application/pdf" onChange={repick} />다른 사진</label>
        </div>
      </div>
      {busy ? <div className="th-shotbusy">영수증을 읽는 중입니다… 잠시만요</div> : (
        <>
          {unsure.length > 0 && <p className="th-banner" style={{ marginTop: 10 }}>흐리거나 추정한 칸이 있습니다: {unsure.map((u) => UNSURE_LABEL[u] ?? u).join(", ")}. 노란 칸을 확인해 주세요.</p>}
          <div className="th-shotgrid">
            <label className={`th-shotf wide${unsure.includes("date") ? " unsure" : ""}`}>
              <span>날짜</span>
              <input type="date" value={f.date} max={th.today} onChange={(e) => setF((v) => ({ ...v, date: e.target.value }))} />
            </label>
            <label className={`th-shotf xl wide${unsure.includes("total") ? " unsure" : ""}`}>
              <span>총매출</span>
              <div className="in"><WonInput placeholder="0" value={f.total} onValueChange={setAmount("total")} /><i>원</i></div>
            </label>
            <label className={`th-shotf${unsure.includes("card") ? " unsure" : ""}`}>
              <span>카드</span>
              <div className="in"><WonInput placeholder="0" value={f.card} onValueChange={setAmount("card")} /><i>원</i></div>
            </label>
            <label className={`th-shotf${unsure.includes("cash") ? " unsure" : ""}`}>
              <span>현금</span>
              <div className="in"><WonInput placeholder="0" value={f.cash} onValueChange={setAmount("cash")} /><i>원</i></div>
            </label>
            <label className={`th-shotf${unsure.includes("discount") ? " unsure" : ""}`}>
              <span>할인</span>
              <div className="in"><WonInput placeholder="0" value={f.discount} onValueChange={setAmount("discount")} /><i>원</i></div>
            </label>
            <label className={`th-shotf${unsure.includes("other") ? " unsure" : ""}`}>
              <span>기타 (계좌·간편결제)</span>
              <div className="in"><WonInput placeholder="0" value={f.other} onValueChange={setAmount("other")} /><i>원</i></div>
            </label>
          </div>

          {!chk.ok && (
            <div className={`th-banner${chk.diff < 0 ? " bad" : ""}`} style={{ marginTop: 10 }}>
              {chk.diff > 0
                ? <>카드·현금·기타 합계 {won(chk.sum)}이 총매출보다 {won(chk.diff)} 적습니다. 카드나 현금으로 넣어 주세요(그냥 저장하면 기타로 들어갑니다).</>
                : <>카드·현금·기타 합계 {won(chk.sum)}이 총매출보다 {won(-chk.diff)} 많습니다. 숫자를 확인해 주세요.</>}
              {chk.diff > 0 && (
                <span className="th-shotfix">
                  <button className="th-btn sm" onClick={() => setF((v) => ({ ...v, card: v.card + chk.diff }))}>카드에 넣기</button>
                  <button className="th-btn sm" onClick={() => setF((v) => ({ ...v, cash: v.cash + chk.diff }))}>현금에 넣기</button>
                </span>
              )}
            </div>
          )}
          {chk.ok && f.total > 0 && <p className="th-shotok">카드·현금·기타 합계가 총매출과 맞습니다.</p>}
          {f.discount > 0 && <p className="th-small th-muted" style={{ margin: "8px 0 0" }}>할인 {won(f.discount)}은 총매출에 이미 반영된 금액으로 보고 참고만 남깁니다.</p>}
          {priorSum > 0 && <p className="th-small th-muted" style={{ margin: "8px 0 0" }}>이 날짜에 저장된 일 마감 {won(priorSum)}이 있습니다. 저장하면 영수증 금액으로 덮어씁니다.</p>}
          {others.length > 0 && <div className="th-banner" style={{ marginTop: 8 }}>이 날짜에 파일·직접 등록 매출 {others.length}건({won(othersSum)})이 따로 있습니다. 같은 매출을 두 번 잡지 않게 확인해 주세요.</div>}

          <button className="th-shotsave" disabled={saving || !f.total} onClick={submit}>{saving ? "저장 중…" : "매출 저장하기"}</button>
          <p className="th-small th-muted" style={{ margin: "8px 0 0" }}>저장하면 이 날짜의 홀 매출(카드·현금·기타)로 들어가고, 일 매출 마감 화면에도 그대로 보입니다.</p>
        </>
      )}
    </Modal>
  );
}

function AddTx({ onClose, initType = "매출" }: { onClose: () => void; initType?: Tx["type"] }) {
  const th = useTh();
  const savedSettings = th.all<StoreSettings>("settings");
  const [f, setF] = useState({ storeId: useDefaultStore(), date: th.today, type: initType, channel: "홀" as Channel, category: "식자재", amount: 0, fee: 0, vendor: "", memo: "" });
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const cats = expenseCatsFor(savedSettings, f.storeId, f.category);
  async function submit() {
    const amount = f.amount;
    if (!amount) return th.toast("금액을 입력해 주세요.", true);
    const sales = f.type === "매출";
    const delivery = sales && DELIVERY_CHANNELS.includes(f.channel);
    const fee = f.fee || (delivery ? Math.round((amount * (th.settings(f.storeId).feeRates[f.channel] ?? 0)) / 100) : 0);
    const ok = await th.save({ id: uid("tx"), kind: "tx", storeId: f.storeId, date: f.date, type: f.type, channel: sales ? f.channel : undefined, category: sales ? (delivery ? "배달 매출" : "매장 매출") : f.category, amount, fee: fee || undefined, feeEstimated: (delivery && !f.fee && fee > 0) || undefined, settle: delivery && fee ? amount - fee : undefined, vendor: f.vendor || undefined, memo: f.memo || undefined, pay: sales ? (delivery ? "배달앱정산" : "카드") : "기타" });
    if (ok) { th.toast("등록했습니다."); onClose(); }
  }
  return (
    <Modal title="거래 직접 등록" onClose={onClose}>
      <div className="th-form">
        <Field label="매장"><StoreSelect value={f.storeId} onChange={(storeId) => set({ storeId })} /></Field>
        <Field label="거래일"><input className="th-input" type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} /></Field>
        <Field label="유형"><select value={f.type} onChange={(e) => set({ type: e.target.value as Tx["type"] })}><option>매출</option><option>매입</option><option>지출</option></select></Field>
        {f.type === "매출"
          ? <Field label="채널"><select value={f.channel} onChange={(e) => set({ channel: e.target.value as Channel })}>{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select></Field>
          : <Field label="분류"><select value={f.category} onChange={(e) => set({ category: e.target.value })}>{cats.map((c) => <option key={c}>{c}</option>)}</select></Field>}
        <Field label="금액(원, 부가세 포함)"><WonInput className="th-input" value={f.amount} onValueChange={(amount) => set({ amount })} /></Field>
        {f.type === "매출" && DELIVERY_CHANNELS.includes(f.channel) && <Field label="수수료(비우면 설정 수수료율로 추정)"><WonInput className="th-input" value={f.fee} onValueChange={(fee) => set({ fee })} /></Field>}
        {f.type !== "매출" && <Field label="거래처"><input className="th-input" value={f.vendor} onChange={(e) => set({ vendor: e.target.value })} /></Field>}
        <Field label="메모" wide><input className="th-input" value={f.memo} onChange={(e) => set({ memo: e.target.value })} /></Field>
      </div>
      <div className="th-actions" style={{ marginTop: 14, justifyContent: "flex-end" }}><button className="th-btn pri" onClick={submit}>등록</button></div>
    </Modal>
  );
}

/** 장부 한 줄 수정 — 날짜 · 구분(매출/지출) · 채널/분류 · 금액 · 거래처 · 메모를 고쳐 저장한다. 서버가 수정 전·후 요약을 감사 로그에 남긴다. */
function TxEdit({ tx, onClose }: { tx: Tx; onClose: () => void }) {
  const th = useTh();
  const [saving, setSaving] = useState(false);
  const [f, setF] = useState(() => ({
    date: tx.date,
    type: tx.type as Tx["type"],
    channel: (tx.channel ?? "홀") as Channel,
    category: tx.type === "매출" ? "기타" : (tx.category || "기타"),
    amount: Math.abs(tx.amount),
    vendor: tx.vendor ?? "",
    memo: tx.memo ?? "",
  }));
  const set = (p: Partial<typeof f>) => setF((v) => ({ ...v, ...p }));
  const sales = f.type === "매출";
  const input: TxEditInput = { date: f.date, type: f.type, channel: sales ? f.channel : undefined, category: sales ? undefined : f.category, amount: f.amount, vendor: f.vendor, memo: f.memo };
  const invalid = validateTxEdit(input);
  const next = invalid ? null : applyTxEdit(tx, input);
  const changed = !!next && isChanged(tx, next);
  // POS 일별 자동 동기화로 들어온 매출은 다시 동기화할 때 덮어써질 수 있다.
  const posAuto = tx.id.startsWith("posdaily-") || tx.id.startsWith("firstpos-") || /FirstPOS|포스 연동/.test(tx.memo ?? "");
  const cats = EXP_CATS.includes(f.category) ? EXP_CATS : [f.category, ...EXP_CATS];
  async function submit() {
    if (saving || invalid || !changed) return;
    setSaving(true);
    const ok = await th.updateTx(tx.id, input);
    setSaving(false);
    if (ok) { th.toast("거래를 수정했습니다. 수정 전·후 내용은 감사 로그에 남습니다."); onClose(); }
  }
  return (
    <Modal title="거래 수정" onClose={onClose}>
      <p className="th-small th-muted" style={{ margin: "0 0 10px" }}>{storeName(tx.storeId)} · {tx.date.slice(5).replace("-", ".")} 기록을 고칩니다. 수정 전·후 내용은 감사 로그(설정 → 장부 수정·삭제 이력)에 남습니다.</p>
      {posAuto && <p className="th-banner" style={{ marginBottom: 10 }}>POS 자동 동기화로 들어온 매출입니다. 고쳐도 다음 동기화 때 원본 값으로 덮어써질 수 있습니다.</p>}
      <div className="th-form">
        <Field label="거래일"><input className="th-input" type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} /></Field>
        <Field label="구분"><select value={f.type} onChange={(e) => set({ type: e.target.value as Tx["type"] })}>{TX_EDIT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
        {sales
          ? <Field label="채널"><select value={f.channel} onChange={(e) => set({ channel: e.target.value as Channel })}>{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select></Field>
          : <Field label="분류"><select value={f.category} onChange={(e) => set({ category: e.target.value })}>{cats.map((c) => <option key={c}>{c}</option>)}</select></Field>}
        <Field label="금액(원, 부가세 포함)"><WonInput className="th-input" value={f.amount} onValueChange={(amount) => set({ amount })} /></Field>
        <Field label="거래처"><input className="th-input" value={f.vendor} onChange={(e) => set({ vendor: e.target.value })} /></Field>
        <Field label="메모" wide><input className="th-input" value={f.memo} onChange={(e) => set({ memo: e.target.value })} /></Field>
      </div>
      {invalid && <p className="th-small th-neg" style={{ margin: "8px 0 0" }}>{invalid}</p>}
      {!invalid && next && changed && <div className="th-txdiff"><span>전 {tx.type === "매출" ? tx.channel ?? "홀" : tx.category} {tx.date.slice(5)} {tx.amount.toLocaleString("ko-KR")}원{tx.vendor ? ` · ${tx.vendor}` : ""}</span><span>후 {next.type === "매출" ? next.channel ?? "홀" : next.category} {next.date.slice(5)} {next.amount.toLocaleString("ko-KR")}원{next.vendor ? ` · ${next.vendor}` : ""}</span></div>}
      {!invalid && next && !changed && <p className="th-small th-muted" style={{ margin: "8px 0 0" }}>바뀐 내용이 없습니다.</p>}
      <p className="th-small th-muted" style={{ margin: "8px 0 0" }}>수수료·정산·품목·증빙처럼 여기 없는 칸은 그대로 둡니다.</p>
      <div className="th-actions" style={{ marginTop: 14, justifyContent: "flex-end" }}><button className="th-btn" onClick={onClose}>취소</button><button className="th-btn pri" disabled={saving || !!invalid || !changed} onClick={submit}>{saving ? "저장 중…" : "수정 저장"}</button></div>
    </Modal>
  );
}

/** 일 매출 마감: 홀·포장은 카드·현금·기타로, 배달은 앱별로 적으면 합계가 자동으로 계산되고 장부에 채널·결제수단별 매출로 들어간다. */
function DailyClose({ onClose, initDate, initStore }: { onClose: () => void; initDate?: string; initStore?: StoreId }) {
  const th = useTh();
  const def = useDefaultStore();
  const [storeId, setStoreId] = useState<StoreId>(initStore && th.storeIds.includes(initStore) ? initStore : def);
  const [date, setDate] = useState(initDate ?? th.today);
  const all = th.all<Tx>("tx");
  const [v, setV] = useState<CloseAmounts>({});
  const [busy, setBusy] = useState(false);
  const counts = th.all<CashCount>("cashcount");
  const [cash, setCash] = useState<{ float: number; counted: number | ""; memo: string }>({ float: 0, counted: "", memo: "" });
  // 매장·날짜를 바꾸면 이미 저장된 마감 값을 불러온다.
  useEffect(() => {
    const saved = closeAmountsOf(all, storeId, date);
    setV(saved);
    const c = counts.find((x) => x.id === cashCountId(storeId, date));
    // 준비금은 저장된 값이 없으면 이 매장의 직전 기록 값을 이어 쓴다.
    const lastFloat = counts.filter((x) => x.storeId === storeId && x.date < date).sort((a, b) => b.date.localeCompare(a.date))[0]?.float;
    setCash({ float: c?.float ?? lastFloat ?? 0, counted: c ? c.counted : "", memo: c?.memo ?? "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId, date]);
  const amounts: CloseAmounts = v;
  const t = closeTotals(amounts);
  const existing = Object.keys(closeAmountsOf(all, storeId, date)).length > 0;
  const others = all.filter((x) => x.storeId === storeId && x.date === date && x.type === "매출" && !isCloseTx(x));
  const othersSum = others.reduce((a, x) => a + x.amount, 0);
  const won = (n: number) => n.toLocaleString("ko-KR");
  const counting = cash.counted !== "";
  const cc = buildCashCount(storeId, date, amounts, cash.float, cash.counted === "" ? 0 : cash.counted, cash.memo);
  const hadCount = counts.some((x) => x.id === cashCountId(storeId, date));
  const cell = (channel: Channel, pay: string, label: string) => {
    const k = closeKey(channel, pay);
    return <WonInput className="th-input" aria-label={`${channel} ${label}`} placeholder="0" value={v[k] ?? 0} onValueChange={(n) => setV((prev) => ({ ...prev, [k]: n }))} />;
  };
  async function submit() {
    if (!t.total && !existing && !counting) return th.toast("금액을 입력해 주세요.", true);
    if (counting && Math.abs(cc.diff) >= CASH_ALERT && !cash.memo.trim() && !confirm(`현금 차액이 ${cc.diff > 0 ? "+" : ""}${cc.diff.toLocaleString("ko-KR")}원입니다. 사유 없이 저장할까요?`)) return;
    setBusy(true);
    const { save, removeIds } = buildCloseTxs(storeId, date, amounts, th.settings(storeId).feeRates);
    const goneTx = removeIds.filter((id) => all.some((x) => x.id === id));
    if (goneTx.length && !th.can.staff) { setBusy(false); return th.toast("직원 계정은 기존 매출 마감 금액을 0으로 지우는 삭제를 할 수 없습니다. 금액을 고쳐 저장하거나 매니저에게 요청해 주세요.", true); }
    const gone = goneTx;
    if (!counting && hadCount) gone.push(cashCountId(storeId, date));
    const ok = ((save.length || counting) ? await th.save([...save, ...(counting ? [cc] : [])]) : true) && (gone.length ? await th.remove(gone) : true);
    setBusy(false);
    if (ok) { th.toast(`${storeName(storeId)} ${date.slice(5)} 매출 ${won(t.total)}원을 저장했습니다.`); onClose(); }
  }
  return (
    <Modal title="일 매출 마감 입력" onClose={onClose}>
      <div className="th-form">
        <Field label="매장"><StoreSelect value={storeId} onChange={setStoreId} /></Field>
        <Field label="영업일"><input className="th-input" type="date" value={date} max={th.today} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
      </div>
      {existing && <p className="th-small th-muted" style={{ margin: "8px 0 0" }}>이 날짜에 저장된 마감 값을 불러왔습니다. 고쳐서 저장하면 덮어씁니다.</p>}
      {others.length > 0 && <div className="th-banner" style={{ marginTop: 10 }}>이 날짜에 파일·직접 등록으로 들어온 매출 {others.length}건({won(othersSum)}원)이 이미 있습니다. 같은 매출을 여기에 또 적으면 두 번 잡힙니다.</div>}

      <div className="th-close">
        <div className="hd"><span>매장</span><span>카드</span><span>현금</span><span>기타</span></div>
        {CLOSE_HALL.map((ch) => <div className="rw" key={ch}><b>{ch}</b>{cell(ch, "카드", "카드")}{cell(ch, "현금", "현금")}{cell(ch, "기타", "기타")}</div>)}
        <div className="hd two"><span>배달</span><span>주문 금액</span></div>
        {DELIVERY_CHANNELS.map((ch) => <div className="rw two" key={ch}><b>{ch}</b>{cell(ch, "배달앱정산", "주문 금액")}</div>)}
      </div>
      <p className="th-small th-muted" style={{ margin: "6px 0 0" }}>기타는 계좌이체·간편결제 등입니다. 배달 수수료는 설정의 수수료율로 추정해 함께 기록합니다.</p>

      <div className="th-closesum">
        <div><span>홀·포장</span><b>{won(t.hall)}</b></div>
        <div><span>배달</span><b>{won(t.delivery)}</b></div>
        <div><span>카드</span><b>{won(t.card)}</b></div>
        <div><span>현금</span><b>{won(t.cash)}</b></div>
        <div className="tot"><span>전체 매출</span><b>{won(t.total)}<small> 원</small></b></div>
      </div>
      <div className="th-cash">
        <div className="hd"><b>현금 시재 확인</b><span className="th-muted th-small">선택 · 금고의 실제 현금을 세어 적습니다</span></div>
        <div className="th-form">
          <Field label="준비금(영업 시작 때 금고 현금)"><WonInput className="th-input" placeholder="0" value={cash.float} onValueChange={(float) => setCash((c) => ({ ...c, float }))} /></Field>
          <Field label="센 금액(마감 때 금고 현금)"><WonInput className="th-input" placeholder="세지 않았으면 비워 둡니다" aria-label="센 금액" showZero value={cash.counted} onValueChange={(n, text) => setCash((c) => ({ ...c, counted: text === "" ? "" : n }))} /></Field>
          {counting && <Field label="차액 사유(선택)" wide><input className="th-input" value={cash.memo} placeholder="예: 거스름돈 착오, 현금 지출 5,000원" onChange={(e) => setCash({ ...cash, memo: e.target.value })} /></Field>}
        </div>
        {counting && (
          <div className={`th-cashres ${Math.abs(cc.diff) >= CASH_ALERT ? "bad" : cc.diff === 0 ? "good" : ""}`}>
            <span>있어야 할 현금 {won(cc.expected)}원 <em>(준비금 {won(cc.float)} + 현금 매출 {won(cc.cashSales)})</em></span>
            <b>{cc.diff === 0 ? "차액 없음" : `차액 ${cc.diff > 0 ? "+" : ""}${won(cc.diff)}원 ${cc.diff > 0 ? "남음" : "부족"}`}</b>
          </div>
        )}
      </div>
      <div className="th-actions" style={{ marginTop: 14, justifyContent: "flex-end" }}><button className="th-btn pri" disabled={busy} onClick={submit}>{existing ? "마감 수정 저장" : "마감 저장"}</button></div>
    </Modal>
  );
}

function readDataUrl(file: File, type: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^;]*;/, `data:${type};`));
    r.onerror = () => reject(new Error("파일을 열지 못했습니다."));
    r.readAsDataURL(file);
  });
}

function Receipt({ onClose }: { onClose: () => void }) {
  const th = useTh();
  const [storeId, setStoreId] = useState<StoreId>(useDefaultStore());
  const [img, setImg] = useState("");
  const [busy, setBusy] = useState(false);
  const [unsure, setUnsure] = useState<string[]>([]);
  const [f, setF] = useState({ vendor: "", date: th.today, total: 0, category: "식자재" });
  const [items, setItems] = useState<TxItem[]>([]);
  const ings = th.all<Ingredient>("ingredient").filter((i) => i.storeId === storeId);
  const cats = expenseCatsFor(th.all<StoreSettings>("settings"), storeId, f.category);

  async function pick(file?: File) {
    if (!file) return;
    try {
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      if (isPdf && file.size > 3 * 1024 * 1024) return th.toast("PDF는 3MB 이하로 올려 주세요.", true);
      const url = isPdf ? await readDataUrl(file, "application/pdf") : await shrinkImage(file);
      setImg(url);
      if (th.mode !== "live" || !th.ai) { th.toast(th.mode === "live" ? "AI 키가 없어 자동 인식 없이 직접 입력합니다." : "체험 모드에서는 사진 인식을 실행하지 않습니다. 직접 입력해 보세요."); return; }
      setBusy(true);
      const r = await thReadReceipt(url);
      setBusy(false);
      if (!r.ok) return th.toast(r.error, true);
      setF({ vendor: r.data.vendor, date: r.data.date || th.today, total: r.data.total, category: "식자재" });
      setItems(r.data.items.map((i) => ({ name: i.name, qty: Number(i.qty) || 0, unit: i.unit, unitPrice: Number(i.unitPrice) || 0, amount: Number(i.amount) || 0 })));
      setUnsure(r.data.items.length && r.data.total && Math.abs(r.data.items.reduce((a, i) => a + (Number(i.amount) || 0), 0) - r.data.total) > Math.max(10, r.data.total * 0.01) ? [...r.data.unsure, "items"] : r.data.unsure);
    } catch (e) { setBusy(false); th.toast((e as Error).message, true); }
  }
  const upd = (i: number, p: Partial<TxItem>) => setItems(items.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const itemSum = items.reduce((a, i) => a + i.amount, 0);

  async function submit() {
    const total = f.total || itemSum;
    if (!total) return th.toast("합계 금액을 입력해 주세요.", true);
    let photo: string | undefined;
    if (img && th.mode === "live") { const p = await thSavePhoto(storeId, img); if (p.ok) photo = p.data; }
    const dedupKey = `receipt:${storeId}:${f.date}:${f.vendor.replace(/\s/g, "")}:${total}`;
    if (th.all<Tx>("tx").some((t) => t.dedupKey === dedupKey || (t.storeId === storeId && t.date === f.date && t.amount === total && t.type !== "매출" && (t.vendor ?? "").replace(/\s/g, "") === f.vendor.replace(/\s/g, ""))) && !confirm("같은 날짜·거래처·금액의 매입이 이미 있습니다. 그래도 등록할까요?")) return;
    const tx: Tx = { id: uid("tx"), kind: "tx", storeId, dedupKey, date: f.date, type: /식자재|주류/.test(f.category) ? "매입" : "지출", category: f.category, amount: total, vendor: f.vendor || undefined, pay: "기타", items: items.filter((i) => i.name), photo, memo: "증빙 사진 등록" };
    const { next, changes } = applyPurchase(th.all<Ingredient>("ingredient"), tx);
    const changed = next.filter((n) => { const o = th.all<Ingredient>("ingredient").find((x) => x.id === n.id)!; return o.stock !== n.stock || o.unitPrice !== n.unitPrice; });
    const beforeTxs = th.all<Tx>("tx");
    const ok = await th.save([tx, ...changed]);
    if (ok) {
      const afterTxs = mergeTxsAfterSave(beforeTxs, [tx]);
      showReceiptProfitToast(receiptProfitFeedback({ beforeTxs, afterTxs, storeIds: [storeId], date: f.date, fixed: th.all<FixedCost>("fixed") }, th.today), 1);
      onClose();
    }
  }

  return (
    <Modal title="영수증·거래명세서 사진으로 매입 등록" onClose={onClose}>
      {!img ? (
        <>
          <div className="th-form" style={{ marginBottom: 12 }}><Field label="매장"><StoreSelect value={storeId} onChange={setStoreId} /></Field></div>
          <label className="th-drop"><input type="file" accept="image/*,application/pdf,.pdf" hidden onChange={(e) => pick(e.target.files?.[0])} /><b>사진 촬영·선택 또는 PDF</b><br />JPG·PNG 사진이나 PDF(전자 거래명세서·세금계산서, 3MB 이하)를 올리면 거래처·일자·합계와 품목·수량·단가를 읽어 채워 드립니다. 저장 전에 반드시 확인해 주세요.</label>
        </>
      ) : (
        <>
          {busy && <p className="th-banner">사진을 읽는 중입니다…</p>}
          {unsure.length > 0 && <p className="th-banner">흐리거나 추정한 칸이 있습니다: {unsure.join(", ")}. 노란 칸을 확인해 주세요.</p>}
          {img.startsWith("data:application/pdf") ? <p className="th-small th-muted" style={{ margin: 0 }}>PDF 증빙을 읽었습니다. 원본은 등록할 때 함께 보관합니다.</p> : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={img} alt="증빙 사진" style={{ maxHeight: 180, borderRadius: 10, border: "1px solid var(--line)" }} />
          )}
          {items.length > 0 && f.total > 0 && Math.abs(itemSum - f.total) > Math.max(10, f.total * 0.01) && <p className="th-banner">품목 금액 합계 {itemSum.toLocaleString("ko-KR")}원이 합계 {f.total.toLocaleString("ko-KR")}원과 다릅니다. 품목이나 합계를 확인해 주세요.</p>}
          <div className="th-form" style={{ marginTop: 12 }}>
            <Field label="거래처"><input className={`th-input${unsure.includes("vendor") ? " th-unsure" : ""}`} value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })} /></Field>
            <Field label="일자"><input className={`th-input${unsure.includes("date") ? " th-unsure" : ""}`} type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
            <Field label="분류"><select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{cats.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="합계(원)"><WonInput className={`th-input${unsure.includes("total") ? " th-unsure" : ""}`} value={f.total} onValueChange={(total) => setF({ ...f, total })} /></Field>
          </div>
          <div className="th-cardhead" style={{ marginTop: 14 }}><h3>품목 {items.length}개</h3><button className="th-btn sm" onClick={() => setItems([...items, { name: "", qty: 1, unit: "", unitPrice: 0, amount: 0 }])}>품목 추가</button></div>
          {items.length > 0 && (
            <div className="th-tablewrap"><table>
              <thead><tr><th>품목</th><th>수량</th><th>단가</th><th>금액</th><th>재고 연결</th><th /></tr></thead>
              <tbody>{items.map((it, i) => {
                const hit = ings.find((g) => g.id === it.ingredientId) ?? ings.find((g) => g.name.replace(/\s/g, "") === it.name.replace(/\s/g, ""));
                return (
                  <tr key={i}>
                    <td><input className={`th-input${unsure.includes("items") ? " th-unsure" : ""}`} value={it.name} onChange={(e) => upd(i, { name: e.target.value })} /></td>
                    <td><input className="th-input" style={{ width: 70 }} inputMode="decimal" value={it.qty || ""} onChange={(e) => upd(i, { qty: Number(e.target.value) || 0 })} /></td>
                    <td><WonInput className="th-input" style={{ width: 100 }} value={it.unitPrice} onValueChange={(unitPrice) => upd(i, { unitPrice, amount: Math.round(unitPrice * it.qty) })} /></td>
                    <td><WonInput className="th-input" style={{ width: 110 }} value={it.amount} onValueChange={(amount) => upd(i, { amount })} /></td>
                    <td><select value={hit?.id ?? ""} onChange={(e) => upd(i, { ingredientId: e.target.value || undefined })}><option value="">연결 안 함</option>{ings.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></td>
                    <td><button className="th-btn sm ghost danger" onClick={() => setItems(items.filter((_, k) => k !== i))}>삭제</button></td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          )}
          {items.length > 0 && f.total > 0 && itemSum !== f.total && <p className="th-small th-neg">품목 합계 {itemSum.toLocaleString("ko-KR")}원이 합계와 다릅니다. 확인해 주세요.</p>}
          <p className="th-small th-muted">재고에 연결된 품목은 저장하면 재고가 늘고 단가가 갱신됩니다.</p>
          <div className="th-actions" style={{ marginTop: 12, justifyContent: "flex-end" }}><button className="th-btn pri" disabled={busy} onClick={submit}>확인 후 저장</button></div>
        </>
      )}
    </Modal>
  );
}

function PasteTx({ onClose }: { onClose: () => void }) {
  const th = useTh();
  const [storeId, setStoreId] = useState<StoreId>(useDefaultStore());
  const [text, setText] = useState("");
  const [rows, setRows] = useState<ReturnType<typeof parseTxText>>([]);
  const [busy, setBusy] = useState(false);
  async function read() {
    let out = parseTxText(text, Number(th.today.slice(0, 4)));
    if (th.mode === "live" && th.ai) {
      setBusy(true);
      const r = await thAiText("tx", text, "");
      setBusy(false);
      if (r.ok && Array.isArray(r.data) && r.data.length) out = (r.data as typeof out).map((x) => ({ ...x, amount: Number(x.amount) || 0 })).filter((x) => x.amount);
    }
    if (!out.length) return th.toast("거래를 찾지 못했습니다. 금액(원)이 들어간 문구를 넣어 주세요.", true);
    setRows(out.map((x) => ({ ...x, date: x.date || th.today })));
  }
  async function submit() {
    const recs: Tx[] = rows.map((r) => ({ id: uid("tx"), kind: "tx", storeId, date: r.date, time: r.time || undefined, type: r.type === "매출" ? "매출" : "지출", channel: r.type === "매출" ? "홀" : undefined, category: r.type === "매출" ? "매장 매출" : "기타", amount: Math.abs(r.amount), vendor: r.vendor || undefined, pay: r.pay, memo: r.memo, dedupKey: `paste:${storeId}:${r.date}:${r.time}:${r.amount}:${r.vendor}` }));
    const have = new Set(th.records.map((x) => x.dedupKey));
    const fresh = recs.filter((r) => !have.has(r.dedupKey));
    if (!fresh.length) return th.toast("이미 등록된 거래입니다.", true);
    if (await th.save(fresh)) { th.toast(`${fresh.length}건 등록 · 중복 ${recs.length - fresh.length}건 제외`); onClose(); }
  }
  return (
    <Modal title="문자·알림 붙여넣기 등록" onClose={onClose}>
      <div className="th-form" style={{ marginBottom: 10 }}><Field label="매장"><StoreSelect value={storeId} onChange={setStoreId} /></Field></div>
      <textarea className="th-input" rows={6} placeholder={"카드 승인 문자, 입출금 알림을 그대로 붙여 넣으세요. 여러 건은 줄을 띄워 넣습니다.\n예) [Web발신] 신한카드 승인 15,000원 12/08 12:31 ○○마트"} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="th-actions" style={{ margin: "10px 0" }}><button className="th-btn" disabled={busy || !text.trim()} onClick={read}>{busy ? "읽는 중…" : "읽기"}</button></div>
      {rows.length > 0 && (
        <>
          <div className="th-tablewrap"><table><thead><tr><th>일자</th><th>유형</th><th>거래처</th><th className="num">금액</th><th /></tr></thead><tbody>
            {rows.map((r, i) => <tr key={i}><td>{r.date} {r.time}</td><td>{r.type}</td><td>{r.vendor}</td><td className="num">{r.amount.toLocaleString("ko-KR")}</td><td><button className="th-btn sm ghost danger" onClick={() => setRows(rows.filter((_, k) => k !== i))}>제외</button></td></tr>)}
          </tbody></table></div>
          <div className="th-actions" style={{ marginTop: 12, justifyContent: "flex-end" }}><button className="th-btn pri" onClick={submit}>{rows.length}건 등록</button></div>
        </>
      )}
    </Modal>
  );
}

function Batches({ onClose }: { onClose: () => void }) {
  const th = useTh();
  const canDeleteTx = canDeleteRecord(th.role, "tx"); // 되돌리기는 장부 삭제 — 대표 권한만
  const list = useMemo(() => th.all<Batch>("batch").slice().sort((a, b) => (b.createdAt ?? b.id).localeCompare(a.createdAt ?? a.id)), [th]);
  return (
    <Modal title="가져오기 이력" onClose={onClose}>
      {list.length === 0 ? <Empty>아직 가져온 파일이 없습니다</Empty> : (
        <div className="th-tablewrap"><table>
          <thead><tr><th>일시</th><th>매장</th><th>원본</th><th>파일</th><th className="num">저장</th><th className="num">제외</th><th>가져온 사람</th><th /></tr></thead>
          <tbody>{list.map((b) => (
            <tr key={b.id} style={{ opacity: b.undone ? 0.5 : 1 }}>
              <td>{(b.createdAt ?? "").slice(0, 16).replace("T", " ") || "방금"}</td><td>{storeName(b.storeId)}</td><td>{b.source}</td><td className="th-muted">{b.fileName}</td>
              <td className="num">{b.count}</td><td className="num">{b.skipped}</td><td>{b.createdBy ?? ""}</td>
              <td className="num">{b.undone ? <span className="th-tag">되돌림</span> : canDeleteTx
                ? <button className="th-btn sm danger" onClick={async () => { if (confirm(`「${b.fileName}」로 들어온 ${b.count}건을 모두 삭제할까요?`) && (await th.undoBatch(b.id))) th.toast("되돌렸습니다."); }}>되돌리기</button>
                : <button className="th-btn sm" disabled title="가져오기 되돌리기(장부 삭제)는 대표 권한만 할 수 있습니다.">되돌리기</button>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </Modal>
  );
}
