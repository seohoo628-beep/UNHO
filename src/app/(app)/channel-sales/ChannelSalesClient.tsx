"use client";

import { useState, useTransition } from "react";
import { clearChannelKeys, saveChannelKeys, syncNow } from "./actions";

type Status = {
  channel: string; label: string; configured: boolean; fromEnv: boolean; linked: boolean;
  fields: { key: string; label: string; secret: boolean; saved: boolean }[];
  last: { ran_at: string; ok: boolean; message: string | null } | null;
};

const HELP: Record<string, string> = {
  smartstore: "네이버 커머스API센터에서 애플리케이션을 등록하고 ID와 시크릿을 넣습니다. 호출 IP 등록이 필요합니다.",
  cafe24: "카페24 개발자센터에서 앱을 만들고 Client ID·Secret을 넣은 뒤 ‘카페24 연결’을 눌러 쇼핑몰 관리자 계정으로 승인합니다.",
  coupang: "쿠팡 Wing → 판매자 정보 → 추가 판매 정보에서 OPEN API 키를 발급받아 넣습니다. 호출 IP 등록이 필요합니다.",
};

export function SyncAllButton() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  return (
    <div style={{ display: "grid", gap: 6, justifyItems: "end" }}>
      <button className="btn primary" disabled={pending} onClick={() => start(async () => setMsg((await syncNow("", 3)).message))}>{pending ? "가져오는 중…" : "전체 지금 가져오기"}</button>
      {msg && <div style={{ fontSize: 12, whiteSpace: "pre-wrap", textAlign: "right" }}>{msg}</div>}
    </div>
  );
}

export function ChannelCard({ s, isOwner }: { s: Status; isOwner: boolean }) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; message: string }>) => start(async () => { const r = await fn(); setMsg({ ok: r.ok, text: r.message }); });
  const ready = s.configured && s.linked;
  return (
    <div className="card" style={{ margin: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <b style={{ fontSize: 15 }}>{s.label}</b>
        <span className={`badge ${ready ? "ok" : "warn"}`}>{ready ? `연결됨${s.fromEnv ? " · 환경변수" : ""}` : s.configured ? "승인 필요" : "미설정"}</span>
      </div>
      <p className="muted" style={{ fontSize: 12, margin: "6px 0 8px" }}>{HELP[s.channel]}</p>
      {s.fromEnv ? (
        <p className="muted" style={{ fontSize: 12 }}>Vercel 환경 변수로 설정돼 있어 여기서 바꿀 수 없습니다.</p>
      ) : isOwner ? (
        <div style={{ display: "grid", gap: 6 }}>
          {s.fields.map((f) => (
            <input key={f.key} id={`ck-${f.key}`} type={f.secret ? "password" : "text"} autoComplete="off" aria-label={f.label}
              placeholder={f.saved ? `${f.label} 저장됨 · 바꿀 때만 입력` : f.label} value={vals[f.key] ?? ""} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />
          ))}
        </div>
      ) : (
        <p className="muted" style={{ fontSize: 12 }}>키 저장은 대표 계정만 할 수 있습니다.</p>
      )}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
        {isOwner && !s.fromEnv && <button className="btn sm primary" disabled={pending} onClick={() => run(async () => { const r = await saveChannelKeys(s.channel, vals); setVals({}); return r; })}>저장</button>}
        {s.channel === "cafe24" && s.configured && isOwner && <a className="btn sm" href="/api/cafe24/start">{s.linked ? "카페24 다시 연결" : "카페24 연결"}</a>}
        {ready && <button className="btn sm" disabled={pending} onClick={() => run(() => syncNow(s.channel, 3))}>{pending ? "가져오는 중…" : "지금 가져오기"}</button>}
        {ready && <button className="btn sm" disabled={pending} onClick={() => run(() => syncNow(s.channel, 30))}>최근 30일</button>}
        {isOwner && !s.fromEnv && s.configured && <button className="btn sm" disabled={pending} onClick={() => { if (confirm(`${s.label} 키를 지울까요?`)) run(() => clearChannelKeys(s.channel)); }}>지우기</button>}
      </div>
      {s.last && (
        <p style={{ fontSize: 12, margin: "8px 0 0", color: s.last.ok ? "var(--ink-2)" : "var(--owner)" }}>
          마지막 실행 {new Date(s.last.ran_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} · {s.last.ok ? s.last.message : `실패 — ${s.last.message}`}
        </p>
      )}
      {msg && <p style={{ fontSize: 12, margin: "6px 0 0", whiteSpace: "pre-wrap", color: msg.ok ? "var(--ok)" : "var(--owner)" }}>{msg.text}</p>}
    </div>
  );
}
