"use client";

import { useState, useTransition } from "react";
import { saveSmsKeys, testSms, checkSmsEgress } from "@/app/(app)/settings/sms-actions";

type Msg = { ok: boolean; text: string } | null;

const inputStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 180,
  padding: "8px 11px",
  border: "1px solid var(--line)",
  borderRadius: 10,
  background: "var(--surface-2)",
  color: "var(--ink)",
  fontSize: 13,
};

/**
 * 문자 발송(솔라피) 키·발신번호. 대량 문자, 할 일 마감 알림, 테이블허브 예약 접수·확인 문자와 아침 리포트가 이 설정을 쓴다.
 */
export default function SmsSettings({ configured, fromEnv, fromHint }: { configured: boolean; fromEnv: boolean; fromHint: string }) {
  const [key, setKey] = useState("");
  const [secret, setSecret] = useState("");
  const [from, setFrom] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();

  // 빈 칸은 "건드리지 않음"으로 보낸다. 지우기는 따로 버튼을 둔다.
  const save = () =>
    start(async () => {
      if (!key.trim() && !secret.trim() && !from.trim()) {
        setMsg({ ok: false, text: "입력한 값이 없습니다. 저장된 값을 없애려면 ‘지우기’를 누르세요." });
        return;
      }
      const r = await saveSmsKeys({ key: key.trim() || undefined, secret: secret.trim() || undefined, from: from.trim() || undefined });
      setMsg({ ok: r.ok, text: r.message ?? "" });
      if (r.ok) { setKey(""); setSecret(""); setFrom(""); }
    });
  const clear = () =>
    start(async () => {
      if (!confirm("저장된 문자 발송 키와 발신번호를 지울까요?")) return;
      const r = await saveSmsKeys({ key: "", secret: "", from: "" });
      setMsg({ ok: r.ok, text: r.ok ? "저장된 값을 지웠습니다." : (r.message ?? "") });
    });
  const test = () =>
    start(async () => {
      setMsg({ ok: true, text: "연결 확인 중…" });
      const r = await testSms();
      setMsg({ ok: r.ok, text: r.message ?? "" });
    });

  const egress = () =>
    start(async () => {
      setMsg({ ok: true, text: "고정 IP 확인 중…" });
      const r = await checkSmsEgress();
      setMsg({ ok: r.ok, text: r.message ?? "" });
    });

  return (
    <div className="card">
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
        <span className={`badge ${configured ? "ok" : "owner"}`}>{configured ? "연결됨" : "미연결"}</span>
        <b style={{ fontSize: 13 }}>솔라피(Solapi)</b>
        <span className="muted" style={{ fontSize: 12 }}>
          {fromEnv ? "환경변수로 연결됨" : configured && fromHint ? `발신번호 ${fromHint}` : "대량 문자·마감 알림·테이블허브 예약 문자에 쓰입니다"}
        </span>
      </div>
      <p className="muted" style={{ fontSize: 12, margin: "0 0 8px", lineHeight: 1.6 }}>
        console.solapi.com → <b>개발/연동 → API Key 관리</b>에서 API Key 와 API Secret 을 만들고, <b>발신번호 관리</b>에 등록(통신사
        인증)된 번호를 넣습니다. 솔라피는 발송 키에 <b>서버 고정 IP 등록</b>을 요구합니다. 이 플랫폼 서버는 IP 가 바뀌므로 고정 IP
        프록시(Vercel 마켓플레이스의 Fixie·QuotaGuard 등)를 프로젝트에 연결한 뒤, 「고정 IP 확인」에 나온 IP 를 솔라피 허용 IP 에 등록해야 발송됩니다. 등록되지 않은 번호로는 발송되지 않습니다. 연결 테스트는 문자를 보내지 않고 키만 확인합니다(잔액은 조회 권한이 있는 키에서만 표시).
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="API Key" autoComplete="off" style={inputStyle} />
        <input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="API Secret" autoComplete="off" style={inputStyle} />
        <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="발신번호 (숫자만)" inputMode="tel" autoComplete="off" style={{ ...inputStyle, minWidth: 140, flex: "0 0 170px" }} />
        <button className="btn" onClick={save} disabled={pending}>저장</button>
        <button className="btn ghost" onClick={test} disabled={pending}>연결 테스트</button>
        <button className="btn ghost" onClick={egress} disabled={pending}>고정 IP 확인</button>
        {configured && !fromEnv && <button className="btn ghost" onClick={clear} disabled={pending}>지우기</button>}
      </div>
      {msg && <p className="muted" style={{ fontSize: 12.5, marginTop: 8, marginBottom: 0, color: msg.ok ? "var(--ok)" : "var(--danger)", overflowWrap: "anywhere", lineHeight: 1.6 }}>{msg.text}</p>}
    </div>
  );
}
