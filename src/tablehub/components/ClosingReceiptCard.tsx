"use client";

// 마감 영수증 카드 — 그 매장·그 날 하루의 「오늘 내 주머니에 진짜 남은 돈」을 고급 영수증 한 장으로 보여 준다.
// 숫자는 장부(tx)·고정비·명부·근태·근무표에 저장된 값만 쓴다(없는 항목은 「기록 없음」).
// 카톡 단톡방에 캡처해 올리기 좋게 이미지 저장·공유·문구 복사를 붙인다.
import { useRef, useState, type RefObject } from "react";
import { useTh } from "@th/lib/store";
import { Modal, StoreSelect, useDefaultStore } from "@th/components/ui";
import { storeName } from "@th/lib/stores";
import { buildClosingReceipt, receiptFileName, receiptText, type ClosingReceipt } from "@th/lib/closingReceipt";
import { wonText } from "@th/lib/kpiLabels";
import type { Attendance, FixedCost, Shift, Staff, StoreId, Tx } from "@th/lib/types";

const num = (n: number) => Math.round(n).toLocaleString("ko-KR");
const dotDate = (d: string) => d.replace(/-/g, ".");

async function receiptBlob(node: HTMLElement): Promise<Blob> {
  const { toBlob, getFontEmbedCSS } = await import("html-to-image");
  const base = { pixelRatio: 2, backgroundColor: "#EAF4F1", cacheBust: false };
  let blob: Blob | null = null;
  try {
    const css = await getFontEmbedCSS(node).catch(() => "");
    blob = await toBlob(node, { ...base, fontEmbedCSS: css || undefined, skipFonts: !css });
  } catch {
    blob = await toBlob(node, { ...base, fontEmbedCSS: undefined, skipFonts: true });
  }
  if (!blob) throw new Error("영수증 이미지를 만들지 못했습니다.");
  return blob;
}

/** 감열지 영수증 아래쪽 톱니(지그재그) 가장자리. */
function TeethEdge() {
  const W = 400, step = 16, H = 10, n = Math.round(W / step);
  let d = `M0 0 H${W}`;
  for (let i = n - 1; i >= 0; i--) d += ` L${i * step + step / 2} ${H} L${i * step} 0`;
  return <svg className="th-rcp-teeth" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true"><path d={`${d} Z`} /></svg>;
}

// 내부 상태 이름(「일할 추정」)은 그대로 두고, 영수증에는 사장님 말로 「하루 환산」이라고 적는다.
const STATUS_LABEL: Record<string, string> = { "일할 추정": "하루 환산", "장부+일할 추정": "장부+하루 환산" };
const statusText = (s: string) => STATUS_LABEL[s] ?? s;

/** 영수증 카드 본체(이미지로 저장되는 부분). */
function ReceiptSheet({ refEl, store, r }: { refEl: RefObject<HTMLDivElement>; store: string; r: ClosingReceipt }) {
  const keepPct = r.sales > 0 ? Math.round((r.net / r.sales) * 1000) / 10 : 0;
  return (
    <div className="th-rcp-wrap">
      <div className="th-rcp-stage" ref={refEl}>
        <div className="th-rcp-title">마감 영수증</div>
        <div className="th-rcp-sub">{dotDate(r.date)} {r.weekday}요일 · {store}{r.posSource ? " · POS 일별" : ""}</div>
        <div className="th-rcp-slot" aria-hidden="true" />
        <div className="th-rcp">
          <div className="th-rcp-top"><span>실매출</span><b>{num(r.sales)}<small>원</small></b></div>
          {r.gross != null && r.gross !== r.sales && (
            <div className="th-rcp-gross">총매출 {num(r.gross)}원{r.discount > 0 ? ` − 할인 ${num(r.discount)}원` : ""}</div>
          )}
          <div className="th-rcp-mini">
            <span>영수 {r.count != null ? `${num(r.count)}건` : "미입력"}</span><i />
            <span>객단가 {r.avgTicket != null ? `${num(r.avgTicket)}원` : "미입력"}</span>
          </div>

          <div className="th-rcp-dash" />
          <div className="th-rcp-cap">빠져나간 돈</div>
          {r.lines.map((l) => (
            <div className="th-rcp-row" key={l.key}>
              <span>{l.label}{l.amount > 0 && <i>{statusText(l.status)}</i>}</span>
              <b>{l.amount > 0 ? wonText(-l.amount) : "0원"}</b>
            </div>
          ))}

          <div className="th-rcp-netbox">
            <div className="lbl">오늘 내 주머니에 진짜 남은 돈</div>
            <div className={`amt${r.net < 0 ? " neg" : ""}`}>{r.net < 0 ? "−" : ""}{num(Math.abs(r.net))}<small>원</small></div>
            <div className="rate">매출의 {keepPct}%가 내 것</div>
          </div>
          {r.net < 0 && <div className="th-rcp-warn">매출을 다 써도 {num(-r.net)}원이 더 나갔습니다</div>}
          <div className="th-rcp-foot">테이블허브 · 자동 마감</div>
        </div>
        <TeethEdge />
      </div>
    </div>
  );
}

export function ClosingReceiptModal({ initStore, initDate, onClose }: { initStore?: StoreId; initDate?: string; onClose: () => void }) {
  const th = useTh();
  const def = useDefaultStore();
  const [storeId, setStoreId] = useState<StoreId>(initStore && th.stores.includes(initStore) ? initStore : def);
  const [date, setDate] = useState(initDate ?? th.today);
  const [busy, setBusy] = useState(false);
  const refEl = useRef<HTMLDivElement>(null);

  const r = buildClosingReceipt({
    storeId,
    date,
    txs: th.all<Tx>("tx"),
    fixed: th.all<FixedCost>("fixed"),
    staff: th.all<Staff>("staff"),
    attendance: th.all<Attendance>("attendance"),
    shifts: th.all<Shift>("shift"),
  });
  const store = storeName(storeId);

  async function save() {
    if (!refEl.current || busy) return;
    setBusy(true);
    try {
      const blob = await receiptBlob(refEl.current);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = receiptFileName(store, date);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
      th.toast("마감 영수증을 이미지로 저장했습니다. 카톡방에 올려 보세요.");
    } catch (e) { th.toast((e as Error).message || "이미지를 저장하지 못했습니다.", true); }
    setBusy(false);
  }

  async function share() {
    if (!refEl.current || busy) return;
    setBusy(true);
    try {
      const blob = await receiptBlob(refEl.current);
      const file = new File([blob], receiptFileName(store, date), { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: `${store} ${date} 마감 영수증`, text: `오늘 내 주머니에 진짜 남은 돈 ${num(r.net)}원` });
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = receiptFileName(store, date);
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 3000);
        th.toast("이 기기는 바로 공유를 지원하지 않아 이미지로 저장했습니다. 저장한 사진을 카톡에 올려 주세요.");
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") th.toast((e as Error).message || "공유하지 못했습니다.", true);
    }
    setBusy(false);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(receiptText(store, r));
      th.toast("마감 요약 문구를 복사했습니다.");
    } catch { th.toast("문구를 복사하지 못했습니다. 화면을 길게 눌러 복사해 주세요.", true); }
  }

  return (
    <Modal title="마감 영수증" onClose={onClose}>
      <div className="th-form" style={{ marginBottom: 12 }}>
        <label className="th-field">매장<StoreSelect value={storeId} onChange={setStoreId} /></label>
        <label className="th-field">날짜
          <span style={{ display: "flex", gap: 6 }}>
            <input className="th-input" type="date" value={date} max={th.today} onChange={(e) => e.target.value && setDate(e.target.value)} />
            <button type="button" className="th-btn sm" onClick={() => setDate(th.today)}>오늘</button>
          </span>
        </label>
      </div>

      {!r.hasSales ? (
        <div className="th-rcp-empty">
          <b>{dotDate(date)} {store}에 매출 기록이 없습니다.</b>
          <p className="th-muted th-small">장부에서 영수증 사진으로 매출을 입력하거나 「일 매출 마감」을 저장하면 그 숫자로 영수증 카드가 만들어집니다.</p>
          <button type="button" className="th-btn pri" onClick={() => { onClose(); location.href = `/tablehub/ledger?close=${date}&store=${storeId}`; }}>매출 입력하러 가기</button>
        </div>
      ) : (
        <>
          <ReceiptSheet refEl={refEl} store={store} r={r} />
          <div className="th-rcp-acts" data-nocapture="">
            <button type="button" className="th-btn pri" disabled={busy} onClick={save}>{busy ? "만드는 중…" : "이미지 저장"}</button>
            <button type="button" className="th-btn" disabled={busy} onClick={share}>카톡 공유</button>
            <button type="button" className="th-btn" onClick={copy}>문구 복사</button>
          </div>
          <p className="th-small th-muted" style={{ marginTop: 10 }}>
            장부에 저장된 매출·지출과 직원 명부·근태·고정비 월액으로 계산한 추정치입니다. 「기록 없음」 항목은 그날 입력된 지출이 없다는 뜻이고, 「하루 환산」은 월액을 그 달 일수로 나눈 참고값입니다. 세금·대출 상환 같은 비영업 출금은 넣지 않았습니다.
          </p>
        </>
      )}
    </Modal>
  );
}

/** 대시보드 등에서 여는 버튼 하나. 누르면 그 매장(기본: 보고 있는 매장)·오늘 날짜로 영수증을 띄운다. */
export function ClosingReceiptTrigger({ label = "마감 영수증 카드", className = "th-btn" }: { label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} data-nocapture="" onClick={() => setOpen(true)}>{label}</button>
      {open && <ClosingReceiptModal onClose={() => setOpen(false)} />}
    </>
  );
}
