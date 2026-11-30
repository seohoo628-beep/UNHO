"use client";

import { useState, useTransition } from "react";
import { addSeed, captureNow, removeSeed } from "./actions";

type Seed = { keyword: string; brand: string | null };

export function KeywordControls({ seeds, brands }: { seeds: Seed[]; brands: string[] }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message: string }>) =>
    start(async () => {
      const r = await fn();
      setMsg({ ok: r.ok, text: r.message });
    });

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
        <div style={{ fontWeight: 600 }}>기준 키워드 {seeds.length}개</div>
        <button className="btn primary sm" disabled={pending} onClick={() => run(captureNow)}>
          {pending ? "처리 중…" : "지금 수집"}
        </button>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
        {seeds.map((s) => (
          <span key={s.keyword} className="badge" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
            {s.keyword}
            {s.brand ? <span className="muted">· {s.brand}</span> : null}
            <button
              aria-label={`${s.keyword} 삭제`}
              disabled={pending}
              onClick={() => run(() => removeSeed(s.keyword))}
              style={{ border: 0, background: "none", cursor: "pointer", padding: 0, color: "inherit" }}
            >
              ×
            </button>
          </span>
        ))}
        {!seeds.length && <span className="muted">기준 키워드가 없습니다. 아래에서 추가하세요.</span>}
      </div>
      <form
        action={(fd) => run(() => addSeed(fd))}
        style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}
      >
        <input name="keyword" placeholder="추가할 키워드 (예: 숙취해소음료)" required style={{ flex: "1 1 180px", minWidth: 0 }} />
        <input name="brand" placeholder="브랜드" list="kw-brands" style={{ flex: "0 1 130px", minWidth: 0 }} />
        <datalist id="kw-brands">
          {brands.map((b) => (
            <option key={b} value={b} />
          ))}
        </datalist>
        <button className="btn sm" disabled={pending}>
          추가
        </button>
      </form>
      {msg && (
        <p style={{ margin: "10px 0 0", fontSize: 12.5, color: msg.ok ? "var(--ok, #2f8a57)" : "var(--warn, #b4432f)" }}>{msg.text}</p>
      )}
    </div>
  );
}
