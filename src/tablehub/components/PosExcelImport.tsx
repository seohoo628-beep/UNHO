"use client";

// POS 엑셀 한 장 올리기 — 월별 종합(FirstPOS '월별종합')과 일자별 매출('일자별 매출')을 머리글로 알아서 구분한다.
//  · 월별종합 → posmonth 저장 (일별 tx 와 합산하지 않음)
//  · 일자별   → 같은 날짜의 매출 기록(tx)으로 저장(덮어쓰기, 중복 없음) → 요일·시간대 탭에 바로 반영
import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { useTh } from "@th/lib/store";
import { Modal } from "@th/components/ui";
import { STORES, storeName } from "@th/lib/stores";
import { buildPosMonthRecords } from "@th/lib/posMonth";
import { buildPosDailyRecords, replacedDailySales } from "@th/lib/posDaily";
import { parsePosExcel, type PosExcelParse } from "@th/lib/posExcel";
import { defaultPosStore } from "@th/lib/analysis";
import { POSMONTH_SOURCE_LABEL } from "@th/lib/posMonth";
import type { Grid } from "@th/lib/importer";
import type { PosMonth, StoreId, Tx } from "@th/lib/types";
const won = (n: number) => Math.round(n).toLocaleString("ko-KR");

async function readGrid(file: File): Promise<Grid> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" }) as Grid;
}

export type PosImported =
  | { kind: "monthly"; storeId: StoreId; year: string; months: number; net: number }
  | { kind: "daily"; storeId: StoreId; from: string; to: string; days: number; net: number; replaced: number };

export interface PosExcelImportHandle {
  open: () => void;
}

export const PosExcelImport = forwardRef<PosExcelImportHandle, { onDone?: (r: PosImported) => void; className?: string; label?: string; title?: string }>(
  function PosExcelImport({ onDone, className = "th-btn", label = "POS 엑셀 올리기", title = "POS 엑셀 올리기" }, ref) {
    const th = useTh();
    const def = defaultPosStore(th.scope, th.stores, th.storeIds, th.all<PosMonth>("posmonth"));
    const [pending, setPending] = useState<{ fileName: string; result: PosExcelParse } | null>(null);
    const [uploadStore, setUploadStore] = useState<StoreId>(def);
    const [busy, setBusy] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);
    useImperativeHandle(ref, () => ({ open: () => { setUploadStore(def); fileRef.current?.click(); } }), [def]);

    function openPicker() {
      setUploadStore(def);
      fileRef.current?.click();
    }

    async function onFile(f: File | undefined) {
      if (!f) return;
      try {
        const grid = await readGrid(f);
        const result = parsePosExcel(grid, { baseYear: Number((th.today || "").slice(0, 4)) || undefined });
        if (result.kind === "unknown") { th.toast(result.errors[0], true); return; }
        if (result.kind === "monthly") {
          if (result.parsed.errors.length && !result.parsed.months.length) { th.toast(result.parsed.errors[0], true); return; }
        } else if (result.parsed.errors.length && !result.parsed.days.length) { th.toast(result.parsed.errors[0], true); return; }
        setPending({ fileName: f.name, result });
      } catch (e) { th.toast(`엑셀을 읽지 못했습니다: ${(e as Error).message}`, true); }
      finally { if (fileRef.current) fileRef.current.value = ""; }
    }

    async function savePending() {
      if (!pending || busy) return;
      setBusy(true);
      try {
        if (pending.result.kind === "monthly") {
          const months = pending.result.parsed.months;
          const records = buildPosMonthRecords(uploadStore, months);
          const ok = await th.save(records);
          if (!ok) return;
          th.toast(`${storeName(uploadStore)} ${months.length}개월 이번 달 마감 자료를 저장했습니다.`);
          setPending(null);
          onDone?.({ kind: "monthly", storeId: uploadStore, year: months[months.length - 1].month.slice(0, 4), months: months.length, net: pending.result.parsed.totals.net });
        } else if (pending.result.kind === "daily") {
          const days = pending.result.parsed.days;
          const records = buildPosDailyRecords(uploadStore, days);
          const rep = replacedDailySales(th.all<Tx>("tx"), uploadStore, records);
          // 기존 장부 매출 대체는 삭제(thRemove)라 직원 계정은 할 수 없다 — saves 전에 막는다.
          if (rep.ids.length && !th.can.staff) { th.toast("직원 계정은 기존 장부 매출을 POS 일별 값으로 대체(삭제)할 수 없습니다. 매니저·대표에게 요청해 주세요.", true); return; }
          const ok = await th.save(records);
          if (!ok) return;
          if (rep.ids.length) await th.remove(rep.ids); // 같은 날짜의 옛 장부 매출은 POS 일별 값으로 대체(이중 합산 방지)
          th.toast(`${storeName(uploadStore)} 일별 매출 ${records.length}일치를 저장했습니다.${rep.ids.length ? ` 같은 날짜 장부 매출 ${rep.ids.length}건은 대체했습니다.` : ""}`);
          setPending(null);
          onDone?.({ kind: "daily", storeId: uploadStore, from: pending.result.parsed.totals.from, to: pending.result.parsed.totals.to, days: records.length, net: pending.result.parsed.totals.net, replaced: rep.count });
        }
      } finally { setBusy(false); }
    }

    const monthly = pending?.result.kind === "monthly" ? pending.result.parsed : null;
    const daily = pending?.result.kind === "daily" ? pending.result.parsed : null;
    const dailyRecords = daily ? buildPosDailyRecords(uploadStore, daily.days) : [];
    const rep = daily ? replacedDailySales(th.all<Tx>("tx"), uploadStore, dailyRecords) : null;
    const storeSelect = th.storeIds.length > 1 && (
      <label className="th-field" style={{ marginBottom: 10 }}>저장할 매장
        <select value={uploadStore} onChange={(e) => setUploadStore(e.target.value as StoreId)}>
          {STORES.filter((s) => th.storeIds.includes(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
    );

    return (
      <>
        <input ref={fileRef} type="file" accept=".xlsx,.xls" style={{ display: "none" }} onChange={(e) => onFile(e.target.files?.[0])} aria-label="POS 엑셀 파일(월별종합·일자별 매출)" />
        <button className={className} title={title} onClick={openPicker}>{label}</button>

        {pending && monthly && (
          <Modal title="FirstPOS 월별종합 미리보기" onClose={() => setPending(null)}>
            <div className="th-muted th-small" style={{ marginBottom: 10 }}>
              {pending.fileName} · 월별종합 자동 인식 · {monthly.months.length}개월 · 실매출 합계 <b>{won(monthly.totals.net)}원</b> ({monthly.months[0]?.month} ~ {monthly.months[monthly.months.length - 1]?.month})
            </div>
            {storeSelect}
            <div className="th-tablewrap" style={{ maxHeight: 300, overflowY: "auto" }}>
              <table>
                <thead><tr><th>월</th><th className="num">영업일</th><th className="num">실매출</th><th className="num">건수</th><th className="num">객단가</th></tr></thead>
                <tbody>
                  {monthly.months.map((m) => (
                    <tr key={m.month}><td className="th-strong">{m.month}</td><td className="num">{m.businessDays}일</td><td className="num">{won(m.net)}</td><td className="num">{won(m.count)}</td><td className="num">{won(m.avgTicket)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            {monthly.warnings.length > 0 && (
              <div className="th-alerts" style={{ marginTop: 10 }}>
                {monthly.warnings.map((w, i) => <div key={i} className="th-alert"><span>{w}</span></div>)}
              </div>
            )}
            <p className="th-small th-muted" style={{ marginTop: 10 }}>
              같은 달의 월별 종합 기록이 있으면 이 엑셀 값으로 덮어씁니다. <b>일별 매출 기록(tx)은 바뀌지 않으며</b> 합산하지도 않습니다.
              저장하면 「{POSMONTH_SOURCE_LABEL}」 이번 달 마감 탭으로 이동합니다.
            </p>
            <div className="th-actions" style={{ marginTop: 14, justifyContent: "flex-end" }}>
              <button className="th-btn" onClick={() => setPending(null)}>취소</button>
              <button className="th-btn pri" disabled={busy || !monthly.months.length} onClick={savePending}>{busy ? "저장 중…" : `${monthly.months.length}개월 저장하기`}</button>
            </div>
          </Modal>
        )}

        {pending && daily && rep && (
          <Modal title="FirstPOS 일자별 매출 미리보기" onClose={() => setPending(null)}>
            <div className="th-muted th-small" style={{ marginBottom: 10 }}>
              {pending.fileName} · 일자별 매출 자동 인식 · {daily.days.length}일 · 실매출 합계 <b>{won(daily.totals.net)}원</b> ({daily.totals.from} ~ {daily.totals.to})
            </div>
            {storeSelect}
            <div className="th-tablewrap" style={{ maxHeight: 300, overflowY: "auto" }}>
              <table>
                <thead><tr><th>날짜</th>{daily.days.some((d) => d.time) && <th>시각</th>}<th className="num">실매출</th><th className="num">건수</th></tr></thead>
                <tbody>
                  {daily.days.map((d) => (
                    <tr key={`${d.date}|${d.time ?? ""}`}><td className="th-strong">{d.date}</td>{daily.days.some((x) => x.time) && <td>{d.time ?? ""}</td>}<td className="num">{won(d.net)}</td><td className="num">{won(d.count)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            {daily.warnings.length > 0 && (
              <div className="th-alerts" style={{ marginTop: 10 }}>
                {daily.warnings.slice(0, 6).map((w, i) => <div key={i} className="th-alert"><span>{w}</span></div>)}
                {daily.warnings.length > 6 && <div className="th-muted th-small">안내 {daily.warnings.length - 6}건 더 있습니다.</div>}
              </div>
            )}
            {rep.count > 0 ? (
              <div className="th-alert" style={{ marginTop: 10 }}>
                <span>같은 날짜에 이미 장부 매출이 {rep.days}일(기록 {rep.count}건 · {won(rep.amount)}원) 있습니다. 저장하면 그 날짜의 매출은 이 POS 일별 값으로 대체됩니다(이중 합산 없음).</span>
              </div>
            ) : (
              <p className="th-small th-muted" style={{ marginTop: 10 }}>
                날짜마다 고정 id 로 일별 매출 기록(tx)을 저장합니다. 같은 파일을 다시 올려도 덮어써 중복이 생기지 않습니다.
              </p>
            )}
            <p className="th-small th-muted" style={{ marginTop: 10 }}>
              저장하면 일별 매출이 <b>요일·시간대</b> 탭에 바로 반영됩니다. 이번 달 마감(posmonth) 기록은 바뀌지 않습니다.
            </p>
            <div className="th-actions" style={{ marginTop: 14, justifyContent: "flex-end" }}>
              <button className="th-btn" onClick={() => setPending(null)}>취소</button>
              <button className="th-btn pri" disabled={busy || !daily.days.length} onClick={savePending}>{busy ? "저장 중…" : `${daily.days.length}일치 저장하기`}</button>
            </div>
          </Modal>
        )}
      </>
    );
  },
);
