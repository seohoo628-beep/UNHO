"use client";

// 「새는 돈 3초 빨간펜 진단서」 카드 — 지난달 장부에서 기준선을 넘은 비중(빨간펜)과
// 확인된 샐 수 있는 돈(월 누수 추정), 상위 3개 누수 포인트·1줄 실행 처방을 종이 진단서 한 장으로 보여 준다.
// 숫자는 장부(tx)·고정비·명부·근태·근무표·POS 월별 실매출에서만 계산한다(레드펜 lib/redpen.ts).
// 카톡에 캡처해 올리기 좋게 이미지 저장·공유·문구 복사를 붙인다.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useTh } from "@th/lib/store";
import { Modal, StoreSelect, useDefaultStore } from "@th/components/ui";
import { storeName } from "@th/lib/stores";
import { formatWon, monthRange, prevMonthOf, redpenText, type RedpenDiagnostic, type RedpenItem } from "@th/lib/redpen";
import { buildRedpenForStore } from "@th/lib/redpenPopup";
import type { Attendance, FixedCost, PosMonth, Shift, Staff, StoreId, Tx } from "@th/lib/types";

export type RedpenCloseReason = "close" | "mute";

/** 진단서 모달이 열려 있는 동안: ESC 닫기 · 배경 스크롤 잠금 · 닫을 때 이전 포커스로 복귀. */
function useRedpenDialog(onEscape: () => void) {
  const escRef = useRef(onEscape);
  escRef.current = onEscape;
  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    const body = document.body;
    const scrollY = window.scrollY;
    const prev = {
      position: body.style.position, top: body.style.top, left: body.style.left, right: body.style.right, width: body.style.width, overflow: body.style.overflow,
    };
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";
    body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); escRef.current(); } };
    document.addEventListener("keydown", onKey);
    const id = requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(".th-modal > div[role='dialog'] .th-cardhead button")?.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(id);
      document.removeEventListener("keydown", onKey);
      body.style.position = prev.position;
      body.style.top = prev.top;
      body.style.left = prev.left;
      body.style.right = prev.right;
      body.style.width = prev.width;
      body.style.overflow = prev.overflow;
      window.scrollTo(0, scrollY);
      prevFocus?.focus?.({ preventScroll: true });
    };
  }, []);
}

/** 빨간펜 밑줄 — 손으로 그은 듯 살짝 흔들리는 선. */
function PenLine({ wide }: { wide?: boolean }) {
  return (
    <svg className={`th-rp-pen ${wide ? "wide" : ""}`} viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden="true">
      <path d="M3 7 C 28 3, 52 9, 82 6 S 136 3, 197 6" />
    </svg>
  );
}

/** 빨간펜 동그라미 — 금액을 한 바퀴 감아 강조한다. */
function PenCircle({ children }: { children: ReactNode }) {
  return (
    <span className="th-rp-circled">
      <span className="th-rp-amt">{children}</span>
      <svg className="th-rp-circle" viewBox="0 0 320 100" preserveAspectRatio="none" aria-hidden="true">
        <path d="M162 5 C 250 2, 314 20, 311 50 C 307 81, 226 95, 150 93 C 66 91, 6 78, 8 48 C 11 19, 88 4, 190 8 C 214 9, 232 11, 246 14" />
      </svg>
    </span>
  );
}

/** 진단서 본체(이미지로 저장되는 부분). */
export function RedpenSheet({ refEl, d }: { refEl: RefObject<HTMLDivElement>; d: RedpenDiagnostic }) {
  const { from, to } = monthRange(d.month);
  return (
    <div className="th-rp-wrap">
      <div className="th-rp-paper" ref={refEl}>
        <div className="th-rp-eyebrow">3초 빨간펜 진단서</div>
        <div className="th-rp-title">빨간펜 진단서</div>
        <div className="th-rp-sub">{d.storeName} · {d.periodLabel}</div>

        <div className="th-rp-sum">
          <div className="th-rp-sumlbl">확인된 샐 수 있는 돈 <span>(월)</span></div>
          {d.totalLeak > 0 ? (
            <PenCircle>{formatWon(d.totalLeak)}</PenCircle>
          ) : (
            <div className="th-rp-amt zero">0원</div>
          )}
          <div className="th-rp-sumsub">{d.totalLeak > 0 ? "기준을 넘겨 더 나간 금액의 합 · 장부 기록 기준" : "기준을 넘긴 항목이 없습니다"}</div>
        </div>

        {d.top3.length > 0 && (
          <div className="th-rp-top">
            <div className="th-rp-toph">빨간펜 {d.top3.length}줄</div>
            <ol className="th-rp-list">
              {d.top3.map((it, i) => (
                <li key={it.key} className="th-rp-item">
                  <div className="th-rp-head">
                    <span className="th-rp-num">{i + 1}</span>
                    <span className="th-rp-name">{it.label}</span>
                    <span className="th-rp-pctwrap">
                      <b className="th-rp-pct">{it.ratioPct.toFixed(1)}%</b>
                      <PenLine />
                    </span>
                  </div>
                  <div className="th-rp-gap">기준 {it.benchmarkPct}%보다 {it.gapPct}%p 높음</div>
                  <div className="th-rp-money">월 {formatWon(it.leak)} <small>초과</small></div>
                  <div className="th-rp-fix">→ {it.action}</div>
                </li>
              ))}
            </ol>
          </div>
        )}

        <div className="th-rp-rest">
          <div className="th-rp-resth">나머지 진단</div>
          {d.rest.map((it) => (
            <div key={it.key} className={`th-rp-restrow ${it.level}`}>
              <span>{it.sentence}</span>
              {it.level === "red" && <em>빨간펜</em>}
              {it.level === "na" && <em>계산 불가</em>}
            </div>
          ))}
        </div>

        <div className="th-rp-foot">
          <span>테이블허브 · 장부 {from}~{to}</span>
          <span>기준선은 외식업 참고 범위이며 확정된 기준이 아닙니다.</span>
        </div>
      </div>
    </div>
  );
}

async function sheetBlob(node: HTMLElement): Promise<Blob> {
  const { toBlob, getFontEmbedCSS } = await import("html-to-image");
  const base = { pixelRatio: 2, backgroundColor: "#FFFDF8", cacheBust: false };
  let blob: Blob | null = null;
  try {
    const css = await getFontEmbedCSS(node).catch(() => "");
    blob = await toBlob(node, { ...base, fontEmbedCSS: css || undefined, skipFonts: !css });
  } catch {
    blob = await toBlob(node, { ...base, fontEmbedCSS: undefined, skipFonts: true });
  }
  if (!blob) throw new Error("진단서 이미지를 만들지 못했습니다.");
  return blob;
}

export function RedpenDiagnosticModal({ initStore, initMonth, onClose, auto = false, autoNote }: {
  initStore?: StoreId; initMonth?: string; onClose: (reason?: RedpenCloseReason) => void;
  /** 조건부 1회 자동 팝업으로 열렸을 때 true — 하단에 「이번 달 다시 보지 않기」·확인을 붙인다. */
  auto?: boolean; autoNote?: string;
}) {
  const th = useTh();
  const def = useDefaultStore();
  const [storeId, setStoreId] = useState<StoreId>(initStore && th.stores.includes(initStore) ? initStore : def);
  const [month, setMonth] = useState(initMonth ?? prevMonthOf(th.today));
  const [busy, setBusy] = useState(false);
  const refEl = useRef<HTMLDivElement>(null);
  useRedpenDialog(() => onClose("close"));

  const txs = th.all<Tx>("tx");
  const fixed = th.all<FixedCost>("fixed");
  const staff = th.all<Staff>("staff");
  const attendance = th.all<Attendance>("attendance");
  const shifts = th.all<Shift>("shift");
  const posMonths = th.all<PosMonth>("posmonth");
  const store = storeName(storeId);
  const d = buildRedpenForStore({ storeId, storeName: store, month, txs, fixed, staff, attendance, shifts, posMonths });
  const fileName = `빨간펜진단서_${store}_${month}.png`;

  function saveFile(blob: Blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }

  async function save() {
    if (!refEl.current || busy) return;
    setBusy(true);
    try {
      saveFile(await sheetBlob(refEl.current));
      th.toast("빨간펜 진단서를 이미지로 저장했습니다. 카톡방에 올려 보세요.");
    } catch (e) { th.toast((e as Error).message || "이미지를 저장하지 못했습니다.", true); }
    setBusy(false);
  }

  async function share() {
    if (!refEl.current || busy) return;
    setBusy(true);
    try {
      const blob = await sheetBlob(refEl.current);
      const file = new File([blob], fileName, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: `${store} ${d.periodLabel} 빨간펜 진단서`, text: `확인된 샐 수 있는 돈 월 ${formatWon(d.totalLeak)}` });
      } else {
        saveFile(blob);
        th.toast("이 기기는 바로 공유를 지원하지 않아 이미지로 저장했습니다. 저장한 사진을 카톡에 올려 주세요.");
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") th.toast((e as Error).message || "공유하지 못했습니다.", true);
    }
    setBusy(false);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(redpenText(d));
      th.toast("빨간펜 진단서 요약 문구를 복사했습니다.");
    } catch { th.toast("문구를 복사하지 못했습니다. 화면을 길게 눌러 복사해 주세요.", true); }
  }

  return (
    <Modal title="새는 돈 3초 빨간펜 진단서" onClose={() => onClose("close")}>
      {auto && autoNote && <p className="th-rp-popwhy">{autoNote}</p>}
      <div className="th-form" style={{ marginBottom: 12 }}>
        <label className="th-field">매장<StoreSelect value={storeId} onChange={setStoreId} /></label>
        <label className="th-field">기준 월
          <span style={{ display: "flex", gap: 6 }}>
            <input className="th-input" type="month" value={month} max={th.today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} />
            <button type="button" className="th-btn sm" onClick={() => setMonth(prevMonthOf(th.today))}>지난달</button>
          </span>
        </label>
      </div>

      {!d.hasData ? (
        <div className="th-rp-empty">
          <b>{d.storeName} {d.periodLabel}에는 진단할 기록이 없습니다.</b>
          <p className="th-muted th-small">{d.naReason} 장부에 매출·지출을 입력하거나 다른 달을 골라 주세요.</p>
        </div>
      ) : (
        <>
          <RedpenSheet refEl={refEl} d={d} />
          <div className="th-rp-acts" data-nocapture="">
            <button type="button" className="th-btn pri" disabled={busy} onClick={save}>{busy ? "만드는 중…" : "이미지 저장"}</button>
            <button type="button" className="th-btn" disabled={busy} onClick={share}>카톡 공유</button>
            <button type="button" className="th-btn" onClick={copy}>문구 복사</button>
          </div>
          <p className="th-small th-muted" style={{ marginTop: 10 }}>
            장부에 저장된 매출·지출과 직원 명부·근태·고정비, POS 월별 실매출로 계산한 참고 지표입니다. 기준선(인건비 30% · 식자재 35% · 마케팅·플랫폼 7% · 임대·관리비 10% · 영업이익률 0%)은 외식업 참고 범위이며 확정된 업계 기준이 아닙니다. 절세·재무 자문이 아닙니다.
          </p>
        </>
      )}
      {auto && (
        <div className="th-rp-popfoot">
          <p className="th-small th-muted">닫아도 이번 달 같은 내용이면 다시 띄우지 않습니다.</p>
          <div className="th-rp-popbtns">
            <button type="button" className="th-btn" onClick={() => onClose("mute")}>이번 달 다시 보지 않기</button>
            <button type="button" className="th-btn pri" onClick={() => onClose("close")}>확인</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** 빨간펜 진단서 열기 버튼. 누르면 보고 있는 매장(기본값)·지난달 기준으로 진단서를 띄운다.
 *  다른 회색 버튼 사이에서 한눈에 보이도록 은은한 빨간 포인트(붉은 점 + 빨간 글자 + 연한 빨간 테두리, 이모지·배지 없이)를 준다. */
export function RedpenDiagnosticTrigger({ label = "빨간펜 진단서", className = "th-btn", initMonth }: { label?: string; className?: string; initMonth?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`${className} th-rp-trigger`} data-nocapture="" onClick={() => setOpen(true)}><i className="th-rp-dot" aria-hidden="true" />{label}</button>
      {open && <RedpenDiagnosticModal initMonth={initMonth} onClose={() => setOpen(false)} />}
    </>
  );
}

/** 테스트에서 문구 확인용 재수출. */
export type { RedpenItem };
