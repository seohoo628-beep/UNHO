"use client";

import { useEffect, useRef, useState } from "react";

// 브랜드 스위처 — 지금은 운호컴퍼니 1개(본사). 멀티 브랜드 온보딩(Phase 3)이 열리면
// brands 배열에 테넌트가 늘어나고, 고르면 해당 브랜드 홈으로 전환하는 구조다.
export type BrandOption = { id: string; name: string; role?: string; current?: boolean };

export const DEFAULT_BRANDS: BrandOption[] = [{ id: "unho", name: "운호컴퍼니", role: "본사", current: true }];

function Chevron() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function Check() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m5 12.5 4.5 4.5L19 7" />
    </svg>
  );
}

export default function BrandSwitcher({
  brands = DEFAULT_BRANDS,
  variant = "page",
}: {
  brands?: BrandOption[];
  variant?: "page" | "topbar";
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const current = brands.find((b) => b.current) ?? brands[0];
  const initial = (current?.name ?? "운").trim().slice(0, 1) || "운";

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!current) return null;

  return (
    <div className={`uh-bs uh-bs-${variant}`} ref={wrapRef}>
      <button
        type="button"
        className="uh-bs-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`브랜드 선택: ${current.name}${current.role ? ` ${current.role}` : ""}`}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="uh-bs-mono" aria-hidden="true">{initial}</span>
        <span className="uh-bs-name">{current.name}</span>
        {current.role && <span className="uh-bs-role">{current.role}</span>}
        <span className="uh-bs-caret"><Chevron /></span>
      </button>

      {open && (
        <div className="uh-bs-menu" role="menu" aria-label="브랜드 전환">
          <div className="uh-bs-menu-h">브랜드</div>
          {brands.map((b) => (
            <button
              key={b.id}
              type="button"
              role="menuitemradio"
              aria-checked={!!b.current}
              className={`uh-bs-item${b.current ? " on" : ""}`}
              onClick={() => setOpen(false)}
            >
              <span className="uh-bs-item-mono" aria-hidden="true">{(b.name ?? "운").trim().slice(0, 1)}</span>
              <span className="uh-bs-item-txt">
                <b>{b.name}</b>
                {b.role && <small>{b.role}</small>}
              </span>
              {b.current && <span className="uh-bs-check"><Check /></span>}
            </button>
          ))}
          <div className="uh-bs-add" aria-disabled="true">
            <span className="uh-bs-plus" aria-hidden="true">+</span>
            <span>다른 브랜드사 연결</span>
            <small>준비 중</small>
          </div>
          <p className="uh-bs-note">지금은 운호컴퍼니 1개 브랜드입니다. 다른 브랜드사 전환은 멀티 브랜드 온보딩이 열리면 여기에서 고릅니다.</p>
        </div>
      )}
    </div>
  );
}
