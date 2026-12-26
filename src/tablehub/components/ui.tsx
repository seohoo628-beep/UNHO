"use client";

import React from "react";
import { createPortal } from "react-dom";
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

/** 카드 안의 작은 추이선. 값이 모두 0이면 그리지 않는다. */
export function Spark({ data, label }: { data: number[]; label: string }) {
  if (data.length < 2 || data.every((v) => v === 0)) return null;
  const min = Math.min(...data), max = Math.max(...data), rng = max - min || 1;
  const W = 100, H = 28;
  const pts = data.map((v, i) => [i * (W / (data.length - 1)), H - 3 - ((v - min) / rng) * (H - 6)]);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
  return (
    <div className="th-spark">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label}><path className="a" d={`${d} L${W} ${H} L0 ${H} Z`} /><path className="l" d={d} vectorEffect="non-scaling-stroke" /></svg>
      <span>최근 7일</span>
    </div>
  );
}

/** 직전 기간 대비 증감. up 이 나쁜 지표(비용)는 bad="up". */
export function Delta({ v, bad = "down" }: { v: number | null; bad?: "up" | "down" }) {
  if (v == null) return <span>직전 기간 자료 없음</span>;
  const good = bad === "down" ? v >= 0 : v <= 0;
  // 음수는 유니코드 마이너스(−)로 적고, ▼ 와 부호가 겹치지 않게 한 번만 붙인다.
  return <span className={good ? "th-pos" : "th-neg"}>직전 대비 {v > 0 ? "▲ +" : v < 0 ? "▼ −" : ""}{Math.abs(Math.round(v * 10) / 10)}%</span>;
}

export function Kpi({ label, badge, value, unit, sub, tone, icon, lead, spark }: { label: string; badge?: React.ReactNode; value: string; unit?: string; sub?: React.ReactNode; tone?: "pos" | "neg"; icon?: React.ReactNode; lead?: boolean; spark?: number[] }) {
  return (
    <div className={`th-card th-kpi${lead ? " lead" : ""}`}>
      {icon && <span className="ico" aria-hidden="true">{icon}</span>}
      <div className="lbl">{label}{badge && <span className="th-kpibadge">{badge}</span>}</div>
      <div className={`val${tone ? ` th-${tone}` : ""}`}>{value}{unit && <small>{unit}</small>}</div>
      {sub && <div className="sub">{sub}</div>}
      {spark && <Spark data={spark} label={`${label} 최근 7일 추이`} />}
    </div>
  );
}

/** 최근 며칠의 매출(실선)과 매입·지출(점선) 선 그래프. */
/** 월별 매출 막대. 막대 위에 금액(만 원), 아래에 월과 전월 대비 증감률을 적는다. */
export function MonthBars({ data, current }: { data: { month: string; sales: number; diff: number | null }[]; current?: string }) {
  const peak = Math.max(1, ...data.map((d) => d.sales));
  const man = (v: number) => (v >= 10000 ? `${Math.round(v / 10000).toLocaleString("ko-KR")}만` : v ? v.toLocaleString("ko-KR") : "-");
  return (
    <div className="th-mbars" role="img" aria-label="월별 매출 추이">
      {data.map((d) => (
        <div className={`col ${d.month === current ? "now" : ""}`} key={d.month} title={`${d.month} 매출 ${d.sales.toLocaleString("ko-KR")}원`}>
          <span className="v">{man(d.sales)}</span>
          <div className="track"><i style={{ height: `${Math.max(d.sales ? 3 : 0, (d.sales / peak) * 100)}%` }} /></div>
          <span className="m">{Number(d.month.slice(5))}월</span>
          {d.month === current ? <span className="d">진행 중</span> : <span className={`d ${d.diff == null ? "" : d.diff >= 0 ? "th-pos" : "th-neg"}`}>{d.diff == null ? "\u00a0" : `${d.diff >= 0 ? "+" : ""}${d.diff}%`}</span>}
        </div>
      ))}
    </div>
  );
}

export function LineChart({ data }: { data: { date: string; sales: number; expense: number }[] }) {
  const W = 640, H = 220, L = 44, R = 10, T = 12, B = 26;
  const raw = Math.max(1, ...data.map((d) => Math.max(d.sales, d.expense)));
  const step = Math.pow(10, Math.floor(Math.log10(raw)));
  const peak = Math.ceil(raw / step) * step;
  const x = (i: number) => L + (data.length <= 1 ? 0 : (i * (W - L - R)) / (data.length - 1));
  const y = (v: number) => T + (1 - v / peak) * (H - T - B);
  const path = (k: "sales" | "expense") => data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(d[k]).toFixed(1)}`).join(" ");
  const fmt = (v: number) => (v >= 10000 ? `${Math.round(v / 10000).toLocaleString("ko-KR")}만` : v.toLocaleString("ko-KR"));
  return (
    <svg className="th-line" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="최근 매출과 지출 추이">
      {[0, 0.25, 0.5, 0.75, 1].map((r) => (
        <g key={r}><line className="grid" x1={L} x2={W - R} y1={y(peak * r)} y2={y(peak * r)} /><text x={L - 8} y={y(peak * r) + 4} textAnchor="end">{fmt(peak * r)}</text></g>
      ))}
      {data.length > 0 && <path className="area" d={`${path("sales")} L${x(data.length - 1).toFixed(1)} ${y(0)} L${x(0).toFixed(1)} ${y(0)} Z`} />}
      <path className="e" d={path("expense")} />
      <path className="s" d={path("sales")} />
      {data.map((d, i) => (
        <g key={d.date}>
          <circle className="pt" cx={x(i)} cy={y(d.sales)} r={2.6}><title>{`${d.date} 매출 ${d.sales.toLocaleString("ko-KR")}원 / 지출 ${d.expense.toLocaleString("ko-KR")}원`}</title></circle>
          <text x={x(i)} y={H - 6} textAnchor={i === 0 ? "start" : i === data.length - 1 ? "end" : "middle"}>{d.date.slice(5).replace("-", ".")}</text>
        </g>
      ))}
    </svg>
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

/** 화면 전체를 덮는 창. 상단 바 안에서 열어도 잘리지 않게 .th 바로 아래에 그린다. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const [host, setHost] = React.useState<Element | null>(null);
  React.useEffect(() => { setHost(document.querySelector(".th") ?? document.body); }, []);
  if (!host) return null;
  return createPortal(
    <div className="th-modal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label={title}>
        <div className="th-cardhead"><h2>{title}</h2><button className="th-btn sm ghost" onClick={onClose}>닫기</button></div>
        {children}
      </div>
    </div>,
    host,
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

/** PDF 같은 파일을 그대로 data URL로 읽는다. */
export function readFileDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result ?? ""));
    r.onerror = () => reject(new Error("파일을 읽지 못했습니다."));
    r.readAsDataURL(file);
  });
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
