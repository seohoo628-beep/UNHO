"use client";

import React from "react";
import { STORES } from "../lib/stores";
import type { StoreId } from "../lib/types";
import { useTh } from "../lib/store";

export function PageHead({ eyebrow, title, lead, children }: { eyebrow: string; title: string; lead: string; children?: React.ReactNode }) {
  return (
    <div className="th-head">
      <div><div className="th-eyebrow">{eyebrow}</div><h1>{title}</h1><p className="th-lead">{lead}</p></div>
      {children && <div className="th-actions">{children}</div>}
    </div>
  );
}

export function Kpi({ label, value, unit, sub, tone }: { label: string; value: string; unit?: string; sub?: React.ReactNode; tone?: "pos" | "neg" }) {
  return (
    <div className="th-card th-kpi">
      <div className="lbl">{label}</div>
      <div className={`val${tone ? ` th-${tone}` : ""}`}>{value}{unit && <small>{unit}</small>}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: readonly T[] | { v: T; l: string }[]; onChange: (v: T) => void }) {
  const opts = (options as (T | { v: T; l: string })[]).map((o) => (typeof o === "string" ? { v: o, l: o } : o));
  return <div className="th-seg">{opts.map((o) => <button key={o.v} className={value === o.v ? "on" : ""} onClick={() => onChange(o.v)}>{o.l}</button>)}</div>;
}

export function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return <label className="th-field" style={wide ? { gridColumn: "1 / -1" } : undefined}>{label}{children}</label>;
}

/** 매장 선택. 상단에서 한 매장을 골랐으면 그 매장이 기본값. */
export function StoreSelect({ value, onChange }: { value: StoreId; onChange: (s: StoreId) => void }) {
  const th = useTh();
  return <select value={value} onChange={(e) => onChange(e.target.value as StoreId)}>{STORES.filter((s) => th.stores.includes(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>;
}
export function useDefaultStore(): StoreId {
  const th = useTh();
  return th.scope === "all" || !th.stores.includes(th.scope) ? (th.stores[0] ?? STORES[0].id) : th.scope;
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="th-modal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label={title}>
        <div className="th-cardhead"><h2>{title}</h2><button className="th-btn sm ghost" onClick={onClose}>닫기</button></div>
        {children}
      </div>
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) { return <div className="th-empty">{children}</div>; }

export function download(name: string, text: string, type = "text/csv;charset=utf-8") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** 사진을 긴 변 1280px JPEG로 줄여 data URL로 돌려준다. */
export function shrinkImage(file: File, max = 1280, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("사진을 열지 못했습니다.")); };
    img.src = url;
  });
}
