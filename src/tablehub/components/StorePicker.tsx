"use client";

// 상단 매장 선택 — 검색 가능한 드롭다운(데스크톱) · 바텀시트(모바일 ≤980px).
// 기존 가로 스크롤 칩(전체 매장 | 대운목장 | 더블랙 | …)을 대신해,
// 컴팩트한 버튼 하나([● 대운목장&구도로통닭 ▾] / [전체 매장 (4개) ▾])만 상단에 두고
// 누르면 검색 입력창 + 매장 목록(맨 위 고정 「전체 매장 (N개)」 · 색 점 · 이름 + 선택 ✓)을 연다.
// 매장이 10개·50개·200개로 늘어도 목록만 스크롤되고 검색으로 바로 좁힌다. 선택 즉시 기존 전환(th.setScope)이 그대로 동작한다.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { StoreDef, StoreId } from "../lib/types";
import { filterStores, storeButtonLabel } from "../lib/storeSearch";
import { useTh } from "../lib/store";

type Scope = StoreId | "all";

export interface StorePickerProps {
  myStores: StoreDef[];
  canSwitch: boolean;
  allLabel: string | null;
  scope: Scope;
  onSelect: (s: Scope) => void;
}

function SearchIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>;
}

export function StorePicker({ myStores, canSwitch, allLabel, scope, onSelect }: StorePickerProps) {
  const th = useTh();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const label = storeButtonLabel(scope, myStores, allLabel);
  // 지역(매장 주소는 설정에 저장된 매장 위치 주소)과 업종 키워드까지 검색에 쓴다.
  const searchable = myStores.map((s) => ({ ...s, address: th.settings(s.id).address ?? "" }));
  const storeOpts = filterStores(searchable, q);
  const opts: { id: Scope; name: string; sub: string; all: boolean }[] = [
    ...(allLabel ? [{ id: "all" as Scope, name: `${allLabel} (${myStores.length}개)`, sub: "모든 매장을 한 번에 보기", all: true }] : []),
    ...storeOpts.map((s) => ({ id: s.id as Scope, name: s.name, sub: [s.concept, s.en].filter(Boolean).join(" · "), all: false })),
  ];

  function openPicker() {
    const r = btnRef.current?.getBoundingClientRect();
    const mobile = typeof window !== "undefined" && window.innerWidth <= 980;
    setSheet(mobile);
    if (r && !mobile) {
      const width = Math.max(300, Math.min(420, r.width + 120));
      const left = Math.max(12, Math.min(r.left, window.innerWidth - width - 12));
      setPos({ top: r.bottom + 6, left, width });
    }
    setQ(""); setActive(0); setOpen(true);
  }
  function close() { setOpen(false); }
  function pick(id: Scope) { onSelect(id); setOpen(false); }

  useEffect(() => { setActive(0); }, [q]);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => { clearTimeout(t); window.removeEventListener("keydown", onKey); };
  }, [open]);
  // 고른 항목이 목록 밖에 있으면 보이게 스크롤한다(키보드 이동).
  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  function onInputKey(e: React.KeyboardEvent<HTMLInputElement>) {
    const n = opts.length;
    if (e.key === "ArrowDown") { e.preventDefault(); if (n) setActive((a) => (a + 1) % n); }
    else if (e.key === "ArrowUp") { e.preventDefault(); if (n) setActive((a) => (a - 1 + n) % n); }
    else if (e.key === "Enter") { e.preventDefault(); if (n) pick(opts[Math.min(active, n - 1)].id); }
  }

  // 매장이 하나뿐인 계정: 전환 없이 매장 이름만 보여 준다(기존과 같음).
  if (myStores.length === 1 && !canSwitch) {
    return (
      <span className="th-onestore" style={{ padding: "6px 12px", borderRadius: 8, background: "var(--card)", color: "var(--ink)", fontWeight: 600, fontSize: 13 }}>
        <i className={`th-sdot sc-${myStores[0].id}`} />{myStores[0].name}
      </span>
    );
  }
  if (myStores.length === 0 || !canSwitch) return null;

  const host = typeof document !== "undefined" ? document.querySelector(".th") ?? document.body : null;
  return (
    <div className="th-storebar">
      <button ref={btnRef} type="button" className="th-storepick-btn" aria-haspopup="listbox" aria-expanded={open} aria-label="매장 선택" data-storepick-btn="" onClick={() => (open ? close() : openPicker())}>
        {label.dotId ? <i className={`th-sdot sc-${label.dotId}`} /> : <i className="th-spdot alldot" />}
        <span className="lbl">{label.text}</span>
        <span className="caret" aria-hidden="true">▾</span>
      </button>
      {open && host && createPortal(
        <div className={`th-sp${sheet ? " sheet" : ""}`} data-storepick="">
          <div className="th-sp-back" onMouseDown={close} />
          <div className={`th-sp-panel${sheet ? " sheet" : ""}`} role="dialog" aria-modal="true" aria-label="매장 선택" style={sheet ? undefined : { top: pos?.top ?? 0, left: pos?.left ?? 0, width: pos?.width ?? 320 }}>
            <div className="th-sp-head">
              <b>매장 선택</b>
              <button type="button" className="th-btn sm ghost" onClick={close}>닫기</button>
            </div>
            <div className="th-sp-search">
              <SearchIcon />
              <input ref={inputRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onInputKey}
                placeholder="매장명·지역·키워드 검색 (ㄷㅇ 초성 가능)" aria-label="매장 검색" autoComplete="off" enterKeyHint="search" />
              {q && <button type="button" className="clr" aria-label="검색어 지우기" onClick={() => { setQ(""); inputRef.current?.focus(); }}>×</button>}
            </div>
            <div className="th-splist" role="listbox" aria-label="매장 목록" ref={listRef}>
              {opts.map((o, idx) => {
                const on = scope === o.id;
                return (
                  <button type="button" key={o.id} role="option" aria-selected={on} data-idx={idx} data-store-opt={o.id}
                    className={`th-spitem${o.all ? " pin" : ""}${on ? " on" : ""}${active === idx ? " active" : ""}`}
                    onMouseEnter={() => setActive(idx)} onClick={() => pick(o.id)}>
                    {o.all ? <i className="th-spdot alldot" aria-hidden="true" /> : <i className={`th-sdot sc-${o.id}`} aria-hidden="true" />}
                    <span className="grow"><b>{o.name}</b><small>{o.sub}</small></span>
                    {on && <span className="th-spcheck" aria-hidden="true">✓</span>}
                  </button>
                );
              })}
              {storeOpts.length === 0 && (
                <div className="th-spempty">「{q}」와 맞는 매장이 없습니다.<br />매장명·지역·업종(예: 고기, 다이닝)으로 다시 검색해 보세요.</div>
              )}
            </div>
            <div className="th-spfoot">{q ? `검색 결과 ${storeOpts.length}개 · 전체 매장은 맨 위에` : `매장 ${myStores.length}개 · 고르면 바로 전환됩니다`}</div>
          </div>
        </div>,
        host,
      )}
    </div>
  );
}
