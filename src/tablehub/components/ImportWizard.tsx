"use client";

import { useMemo, useState } from "react";
import { useTh, uid } from "../lib/store";
import { Field, Modal, StoreSelect, useDefaultStore } from "./ui";
import { FIELD_LABEL, PURCHASE_TEMPLATE, TARGET_FIELDS, groupPurchases, purchaseGroupKey, estimateFee, findHeaderRow, guessMapping, headersOf, markDuplicates, matchTemplate, normalizeRows, signatureOf, type Grid, type ImportTarget, type NormRow } from "../lib/importer";
import { CHANNELS, DELIVERY_CHANNELS, type AnyRecord, type Batch, type Channel, type FieldKey, type StoreId, type Template } from "../lib/types";

const SOURCES: { label: string; target: ImportTarget; channel?: Channel }[] = [
  { label: "포스 매출", target: "tx-sales", channel: "홀" },
  { label: "오케이포스 매출·일마감", target: "tx-sales", channel: "홀" },
  { label: "포스뱅크 매출", target: "tx-sales", channel: "홀" },
  { label: "토스플레이스 매출", target: "tx-sales", channel: "홀" },
  { label: "티오더 주문 내역", target: "tx-sales", channel: "홀" },
  { label: "페이히어 매출", target: "tx-sales", channel: "홀" },
  { label: "카드 매출 조회", target: "tx-sales", channel: "홀" },
  { label: "배달의민족 정산·주문", target: "tx-sales", channel: "배민" },
  { label: "쿠팡이츠 정산·주문", target: "tx-sales", channel: "쿠팡이츠" },
  { label: "요기요 정산·주문", target: "tx-sales", channel: "요기요" },
  { label: "땡겨요 정산·주문", target: "tx-sales", channel: "땡겨요" },
  { label: "캐시노트 내보내기", target: "tx-sales", channel: "홀" },
  { label: "은행 거래내역(지출)", target: "tx-expense" },
  { label: "품목형 매입(거래처·품목·수량·단가)", target: "tx-purchase" },
  { label: "메뉴별 판매 수량", target: "menusale" },
  { label: "예약 목록", target: "reservation" },
  { label: "리뷰 목록", target: "review" },
];

async function readGrid(file: File): Promise<Grid> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" }) as Grid;
}

async function downloadPurchaseTemplate() {
  const XLSX = await import("xlsx");
  const ws = XLSX.utils.aoa_to_sheet(PURCHASE_TEMPLATE);
  ws["!cols"] = [12, 14, 16, 8, 8, 10, 12, 10, 12, 16].map((w) => ({ wch: w }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "품목형 매입");
  XLSX.writeFile(wb, "테이블허브_품목형매입_양식.xlsx");
}

export function ImportWizard({ onClose, only, initialSource, title }: { onClose: () => void; only?: ImportTarget[]; initialSource?: string; title?: string }) {
  const th = useTh();
  const sources = only ? SOURCES.filter((s) => only.includes(s.target)) : SOURCES;
  const [src, setSrc] = useState(() => { const i = initialSource ? sources.findIndex((s) => s.label === initialSource) : 0; return i > 0 ? i : 0; });
  const [storeId, setStoreId] = useState<StoreId>(useDefaultStore());
  const [file, setFile] = useState<{ name: string; grid: Grid; headerRow: number } | null>(null);
  const [mapping, setMapping] = useState<Partial<Record<FieldKey, string>>>({});
  const [saveTpl, setSaveTpl] = useState(true);
  const [tplHit, setTplHit] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const source = sources[src];
  const target = source.target;
  const headers = file ? headersOf(file.grid, file.headerRow) : [];

  async function pick(f: File | undefined) {
    if (!f) return;
    try {
      const grid = await readGrid(f);
      if (grid.length < 2) return th.toast("파일에 표가 없습니다.", true);
      const headerRow = findHeaderRow(grid);
      const hs = headersOf(grid, headerRow);
      const tpl = matchTemplate(th.all<Template>("template").filter((t) => t.target === target), hs);
      setFile({ name: f.name, grid, headerRow });
      setMapping(tpl ? tpl.mapping : guessMapping(hs, target));
      setTplHit(tpl ? tpl.name : null);
      setStep(2);
    } catch (e) { th.toast(`파일을 읽지 못했습니다: ${(e as Error).message}`, true); }
  }

  const rows: NormRow[] = useMemo(() => {
    if (!file) return [];
    const base = normalizeRows(file.grid, file.headerRow, { target, storeId, mapping, defaultChannel: source.channel, baseYear: Number(th.today.slice(0, 4)) });
    const existing = new Set(th.records.flatMap((r) => [r.dedupKey, ...((r as { lineKeys?: string[] }).lineKeys ?? [])]).filter((k): k is string => !!k));
    return markDuplicates(base, existing);
  }, [file, mapping, target, storeId, source.channel, th.records, th.today]);

  const good = rows.filter((r) => r.ok && !r.duplicate);
  const dup = rows.filter((r) => r.duplicate).length;
  const bad = rows.filter((r) => !r.ok).length;
  const missing = TARGET_FIELDS[target].required.filter((f) => !mapping[f]);

  async function commit() {
    if (!file || !good.length) return;
    setBusy(true);
    const batchId = uid("batch");
    const rates = th.settings(storeId).feeRates;
    const recs: AnyRecord[] = [];
    for (const r of good) {
      const base = { storeId, batchId, dedupKey: r.dedupKey };
      if (target === "tx-sales") {
        const delivery = DELIVERY_CHANNELS.includes(r.channel);
        const est = !r.fee && delivery ? estimateFee(r.amount, rates[r.channel]) : 0;
        recs.push({ ...base, id: uid("tx"), kind: "tx", date: r.date, time: r.time || undefined, type: "매출", channel: r.channel, pay: r.pay || (delivery ? "배달앱정산" : "카드"), category: delivery ? "배달 매출" : "매장 매출", amount: r.amount, fee: r.fee || est || undefined, feeEstimated: est > 0 || undefined, settle: r.settle || (delivery && (r.fee || est) ? r.amount - (r.fee || est) : undefined), settleDate: r.settleDate || undefined, orderNo: r.orderNo || undefined, memo: r.menu ? `${r.menu}${r.qty ? ` × ${r.qty}` : ""}` : r.memo || undefined });
        if (r.menu && r.qty > 0) recs.push({ storeId, batchId, id: uid("ms"), kind: "menusale", date: r.date, menu: r.menu, qty: r.qty, amount: r.amount, dedupKey: `ms:${r.dedupKey}` });
      } else if (target === "tx-purchase") {
        continue; // 아래에서 거래처·일자별로 묶어 한 건씩 만든다
      } else if (target === "tx-expense") {
        recs.push({ ...base, id: uid("tx"), kind: "tx", date: r.date, time: r.time || undefined, type: /식자재|원재료|주류|음료/.test(r.category) ? "매입" : "지출", category: r.category || "기타", amount: r.amount, vendor: r.vendor || undefined, pay: r.pay || "계좌", memo: r.memo || undefined, orderNo: r.orderNo || undefined });
      } else if (target === "menusale") {
        recs.push({ ...base, id: uid("ms"), kind: "menusale", date: r.date, menu: r.menu, qty: r.qty, amount: r.amount });
      } else if (target === "reservation") {
        recs.push({ ...base, id: uid("rs"), kind: "reservation", date: r.date, time: r.time || "", name: r.name, phone: r.phone || undefined, party: r.party || 0, channel: r.rawChannel || source.label, request: r.request || undefined, status: "확정", resvNo: r.orderNo || undefined });
      } else {
        recs.push({ ...base, id: uid("rv"), kind: "review", date: r.date || th.today, channel: r.rawChannel || "기타", rating: r.rating, body: r.body, author: r.name || undefined });
      }
    }
    if (target === "tx-purchase") {
      for (const g of groupPurchases(good)) {
        const lineKeys = g.lines.map((r) => r.dedupKey);
        const cat = g.category || "식자재";
        recs.push({ storeId, batchId, id: uid("tx"), kind: "tx", dedupKey: purchaseGroupKey(storeId, lineKeys), lineKeys, date: g.date, type: /식자재|원재료|주류|음료/.test(cat) ? "매입" : "지출", category: cat, amount: g.total, vendor: g.vendor, pay: "외상·계좌", orderNo: g.orderNo || undefined, memo: g.memo || `품목 ${g.lines.length}개`, items: g.lines.map((r) => ({ name: r.item, qty: r.qty, unit: r.unit || undefined, unitPrice: r.unitPrice, amount: r.amount })) } as AnyRecord);
      }
    }
    const kind = target.startsWith("tx") ? "tx" : target;
    const batch: Batch = { id: batchId, kind: "batch", storeId, source: source.label, fileName: file.name, target: kind as Batch["target"], count: good.length, skipped: dup + bad, total: good.reduce((a, r) => a + r.amount, 0) };
    const res = await th.importRows(batch, recs);
    if (res && saveTpl && !tplHit) {
      await th.save({ id: uid("tpl"), kind: "template", storeId, name: `${source.label} · ${file.name.replace(/\.[^.]+$/, "").slice(0, 30)}`, target, signature: signatureOf(headers), mapping, defaultChannel: source.channel });
    }
    setBusy(false);
    if (res) { th.toast(`${good.length}건 저장 · 중복 ${dup}건 · 오류 ${bad}건 제외`); onClose(); }
  }

  const fields = [...TARGET_FIELDS[target].required, ...TARGET_FIELDS[target].optional];
  return (
    <Modal title={title ?? "파일 가져오기"} onClose={onClose}>
      <div className="th-steps"><span className={step === 1 ? "on" : ""}>1 파일 선택</span><span className={step === 2 ? "on" : ""}>2 열 확인</span><span className={step === 3 ? "on" : ""}>3 미리보기·저장</span></div>
      {step === 1 && (
        <>
          <div className="th-form" style={{ marginBottom: 12 }}>
            <Field label="원본 종류"><select value={src} onChange={(e) => setSrc(Number(e.target.value))}>{sources.map((s, i) => <option key={s.label} value={i}>{s.label}</option>)}</select></Field>
            <Field label="매장"><StoreSelect value={storeId} onChange={setStoreId} /></Field>
          </div>
          <label className="th-drop">
            <input type="file" accept=".xlsx,.xls,.csv" hidden onChange={(e) => pick(e.target.files?.[0])} />
            <b>엑셀·CSV 파일 선택</b><br />{source.label.includes("은행") ? "은행 앱·인터넷뱅킹에서 내려받은 거래내역 CSV·엑셀을 그대로 올립니다. " : "각 채널 관리화면에서 내려받은 파일을 그대로 올립니다. "}한 번 맞춘 열 구성은 양식으로 저장되어 다음부터 자동으로 인식합니다.
          </label>
          {target === "tx-purchase" && <p className="th-small" style={{ marginTop: 10 }}>거래처 거래명세서를 엑셀로 받거나 양식에 옮겨 올립니다. 같은 날·같은 거래처(명세서 번호가 있으면 번호별) 줄은 매입 한 건으로 묶이고, 품목·수량·단가는 그 건의 품목으로 저장됩니다. <button type="button" className="th-btn sm" onClick={downloadPurchaseTemplate}>양식 내려받기(.xlsx)</button></p>}
          {source.label.includes("은행") && <p className="th-small th-muted" style={{ marginTop: 10 }}>날짜·거래처·금액·메모·분류 열은 자동으로 맞춰 드립니다. 분류가 없으면 거래처·메모로 분류를 제안하고, 입금 거래는 제외합니다. 미리보기에서 저장할 건과 중복을 확인한 뒤 저장하세요.</p>}
          {source.label.includes("포스") || /토스플레이스|티오더|페이히어/.test(source.label) ? <p className="th-small th-muted" style={{ marginTop: 10 }}>포스 관리 화면(백오피스)의 매출·영수증별 내역이나 일마감 자료를 엑셀·CSV로 내려받아 올립니다. 영수증 번호 열이 있으면 같은 영수증은 다시 올려도 한 번만 잡힙니다. 포스 연동(설정 → 포스 연동)으로 자동 수신 중인 날짜는 파일로 다시 올리지 마세요.</p> : null}
          <p className="th-small th-muted" style={{ marginTop: 10 }}>같은 파일을 다시 올려도 이미 들어온 거래는 중복으로 걸러집니다. 저장 뒤에는 가져오기 이력에서 그 파일만 되돌릴 수 있습니다.</p>
        </>
      )}
      {step === 2 && file && (
        <>
          <p className="th-small th-muted">{file.name} · 머리글 {file.headerRow + 1}행 · {tplHit ? `저장된 양식 「${tplHit}」 적용` : "열을 자동으로 맞췄습니다. 틀린 곳만 고쳐 주세요."}</p>
          <div className="th-form">
            {fields.map((f) => (
              <Field key={f} label={`${FIELD_LABEL[f]}${TARGET_FIELDS[target].required.includes(f) ? " (필수)" : ""}`}>
                <select value={mapping[f] ?? ""} onChange={(e) => setMapping({ ...mapping, [f]: e.target.value || undefined })}>
                  <option value="">사용 안 함</option>
                  {headers.filter(Boolean).map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </Field>
            ))}
          </div>
          {target === "tx-sales" && <p className="th-small th-muted" style={{ marginTop: 8 }}>채널 열이 없으면 「{source.channel}」로 저장합니다. 배달앱 파일에 수수료 열이 없으면 매장 설정의 수수료율로 추정하고 「추정」으로 표시합니다.</p>}
          {target === "tx-expense" && <p className="th-small th-muted" style={{ marginTop: 8 }}>분류 열이 없으면 거래처·메모 키워드로 분류를 자동 제안합니다(미리보기에서 확인). 출금금액·입금금액이 나뉜 은행 파일은 입금금액 열을 「입금액(출금 전용)」으로 맞추면 입금 거래를 「입금 거래(지출 아님)」으로 걸러 냅니다.</p>}
          <div className="th-actions" style={{ marginTop: 14, justifyContent: "space-between" }}>
            <button className="th-btn" onClick={() => setStep(1)}>이전</button>
            <button className="th-btn pri" disabled={missing.length > 0} onClick={() => setStep(3)}>{missing.length ? `${missing.map((m) => FIELD_LABEL[m]).join("·")} 열을 지정해 주세요` : "미리보기"}</button>
          </div>
        </>
      )}
      {step === 3 && file && (
        <>
          <div className="th-actions" style={{ marginBottom: 10 }}>
            <span className="th-tag good">저장 {good.length}건</span><span className="th-tag warn">중복 {dup}건</span><span className="th-tag bad">오류 {bad}건</span>
            {target.startsWith("tx") && <span className="th-muted th-small">합계 {good.reduce((a, r) => a + r.amount, 0).toLocaleString("ko-KR")}원</span>}
          </div>
          <div className="th-tablewrap" style={{ maxHeight: 300, overflow: "auto" }}>
            <table>
              <thead><tr><th>상태</th><th>일자</th><th>시각</th>{target.startsWith("tx") && <th className="num">금액</th>}{target === "tx-sales" && <th>채널</th>}{target === "tx-expense" && <th>분류</th>}{target === "tx-purchase" && <><th className="num">수량</th><th className="num">단가</th></>}<th>내용</th></tr></thead>
              <tbody>
                {rows.slice(0, 200).map((r, i) => (
                  <tr key={i} style={{ opacity: r.ok && !r.duplicate ? 1 : 0.55 }}>
                    <td>{!r.ok ? <span className="th-tag bad">{r.error}</span> : r.duplicate ? <span className="th-tag warn">중복</span> : <span className="th-tag good">저장</span>}</td>
                    <td>{r.date}</td><td>{r.time}</td>
                    {target.startsWith("tx") && <td className="num">{r.amount.toLocaleString("ko-KR")}</td>}
                    {target === "tx-sales" && <td>{r.channel}</td>}
                    {target === "tx-expense" && <td>{r.category || "기타"}</td>}
                    {target === "tx-purchase" && <><td className="num">{r.qty}{r.unit}</td><td className="num">{r.unitPrice.toLocaleString("ko-KR")}</td></>}
                    <td>{target === "tx-purchase" ? `${r.vendor} · ${r.item}` : r.menu || r.name || r.vendor || r.memo || r.body.slice(0, 40) || r.orderNo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 200 && <p className="th-small th-muted">앞 200행만 표시합니다. 전체 {rows.length}행.</p>}
          {!tplHit && <label className="th-small" style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 10 }}><input type="checkbox" checked={saveTpl} onChange={(e) => setSaveTpl(e.target.checked)} /> 이 열 구성을 양식으로 저장 (다음부터 자동 인식)</label>}
          <div className="th-actions" style={{ marginTop: 14, justifyContent: "space-between" }}>
            <button className="th-btn" onClick={() => setStep(2)}>이전</button>
            <button className="th-btn pri" disabled={!good.length || busy} onClick={commit}>{busy ? "저장 중…" : `${good.length}건 저장`}</button>
          </div>
        </>
      )}
    </Modal>
  );
}

export { CHANNELS };
