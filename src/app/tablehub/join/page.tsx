"use client";

import { useState } from "react";
import { useTh } from "@th/lib/store";
import { Field, PageHead, Seg } from "@th/components/ui";
import { STORES } from "@th/lib/stores";
import { ROLE_LABEL, type MemberRole, type StoreId } from "@th/lib/types";
import { thChangePassword, thLogin, thLogout, thSignup } from "@th/server/actions";

type Tab = "로그인" | "가입 신청";
const ROLE_NOTE: Record<MemberRole, string> = {
  staff: "매출·매입, 식자재, 예약, 체크리스트 입력과 본인 출퇴근",
  manager: "직원 권한 + 직원·급여, 근무표, 근태 수정",
  owner: "매니저 권한 + 매장 설정·위치·알림",
};

export default function Join() {
  const th = useTh();
  const [tab, setTab] = useState<Tab>("로그인");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [login, setLogin] = useState({ email: "", password: "" });
  const [f, setF] = useState({ email: "", password: "", password2: "", name: "", phone: "", role: "staff" as MemberRole, stores: [] as StoreId[] });
  const toggle = (id: StoreId) => setF({ ...f, stores: f.stores.includes(id) ? f.stores.filter((s) => s !== id) : [...f.stores, id] });

  async function doLogin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await thLogin(login.email, login.password);
    setBusy(false);
    if (!r.ok) return th.toast(r.error, true);
    location.href = "/tablehub";
  }
  async function doSignup(e: React.FormEvent) {
    e.preventDefault();
    if (f.password !== f.password2) return th.toast("비밀번호 확인이 일치하지 않습니다.", true);
    if (!f.stores.length) return th.toast("근무 매장을 한 곳 이상 선택해 주세요.", true);
    setBusy(true);
    const r = await thSignup({ email: f.email, password: f.password, name: f.name, phone: f.phone, role: f.role, stores: f.stores });
    setBusy(false);
    if (!r.ok) return th.toast(r.error, true);
    setDone(r.data);
  }

  if (th.mode === "live") return (
    <>
      <PageHead eyebrow="ACCOUNT" title="내 계정" lead={`${ROLE_LABEL[th.role]} · ${th.userName}`} />
      <div className="th-card">
        <p style={{ margin: 0 }}>접근 가능한 매장: {STORES.filter((s) => th.stores.includes(s.id)).map((s) => s.name).join(", ")}</p>
        <div className="th-actions" style={{ marginTop: 14 }}>
          <a className="th-btn pri" href="/tablehub">대시보드로</a>
          {th.member && <button className="th-btn" onClick={async () => { await thLogout(); location.reload(); }}>로그아웃</button>}
        </div>
      </div>
      {th.member ? <ChangePassword /> : <div className="th-card"><p className="th-muted" style={{ margin: 0 }}>이 계정의 비밀번호는 운영 플랫폼에서 관리합니다.</p></div>}
    </>
  );

  return (
    <>
      <PageHead eyebrow="ACCOUNT" title="로그인·가입" lead="각자 이메일로 가입 신청을 하고, 대표가 승인하면 로그인할 수 있습니다." />
      <div className="th-card" style={{ maxWidth: 620 }}>
        <div style={{ marginBottom: 16 }}><Seg value={tab} options={["로그인", "가입 신청"] as const} onChange={(t) => { setTab(t); setDone(""); }} /></div>
        {tab === "로그인" && (
          <form onSubmit={doLogin}>
            <div className="th-form">
              <Field label="이메일" wide><input className="th-input" type="email" autoComplete="username" required value={login.email} onChange={(e) => setLogin({ ...login, email: e.target.value })} /></Field>
              <Field label="비밀번호" wide><input className="th-input" type="password" autoComplete="current-password" required value={login.password} onChange={(e) => setLogin({ ...login, password: e.target.value })} /></Field>
            </div>
            <div className="th-actions" style={{ marginTop: 14, justifyContent: "space-between" }}>
              <span className="th-small th-muted">비밀번호를 잊었으면 대표에게 재설정을 요청해 주세요. 대표(마스터)는 <a href="/login" style={{ textDecoration: "underline" }}>운영 플랫폼 로그인</a>을 씁니다.</span>
              <button className="th-btn pri" disabled={busy}>{busy ? "확인 중…" : "로그인"}</button>
            </div>
          </form>
        )}
        {tab === "가입 신청" && (done ? (
          <div><p className="th-strong" style={{ margin: 0 }}>{done}</p><p className="th-small th-muted" style={{ marginTop: 8 }}>승인 여부는 대표에게 확인해 주세요. 승인 뒤에는 「로그인」 탭에서 같은 이메일과 비밀번호로 들어옵니다.</p></div>
        ) : (
          <form onSubmit={doSignup}>
            <div className="th-form">
              <Field label="이름"><input className="th-input" required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
              <Field label="휴대폰 번호"><input className="th-input" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
              <Field label="이메일" wide><input className="th-input" type="email" autoComplete="username" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
              <Field label="비밀번호(8자 이상)"><input className="th-input" type="password" autoComplete="new-password" required minLength={8} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
              <Field label="비밀번호 확인"><input className="th-input" type="password" autoComplete="new-password" required minLength={8} value={f.password2} onChange={(e) => setF({ ...f, password2: e.target.value })} /></Field>
            </div>
            <div className="th-field" style={{ marginTop: 14 }}>근무 매장 (여러 곳 선택 가능)
              <div className="th-actions" style={{ flexWrap: "wrap" }}>
                {STORES.map((s) => <label key={s.id} className={`th-btn sm${f.stores.includes(s.id) ? " pri" : ""}`} style={{ cursor: "pointer" }}><input type="checkbox" checked={f.stores.includes(s.id)} onChange={() => toggle(s.id)} style={{ marginRight: 6 }} />{s.name}</label>)}
              </div>
            </div>
            <div className="th-field" style={{ marginTop: 14 }}>신청 권한
              <div className="th-list">
                {(["staff", "manager", "owner"] as MemberRole[]).map((r) => <label key={r} className="th-row" style={{ cursor: "pointer" }}><input type="radio" name="role" checked={f.role === r} onChange={() => setF({ ...f, role: r })} /><div className="grow"><span className="th-strong">{ROLE_LABEL[r]}</span><div className="th-muted th-small">{ROLE_NOTE[r]}</div></div></label>)}
              </div>
            </div>
            <div className="th-actions" style={{ marginTop: 14, justifyContent: "space-between" }}>
              <span className="th-small th-muted">권한과 매장은 대표가 승인하면서 바꿀 수 있습니다.</span>
              <button className="th-btn pri" disabled={busy}>{busy ? "접수 중…" : "가입 신청"}</button>
            </div>
          </form>
        ))}
      </div>
    </>
  );
}

function ChangePassword() {
  const th = useTh();
  const [f, setF] = useState({ current: "", next: "", next2: "" });
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (f.next !== f.next2) return th.toast("새 비밀번호 확인이 일치하지 않습니다.", true);
    setBusy(true);
    const r = await thChangePassword(f.current, f.next);
    setBusy(false);
    if (!r.ok) return th.toast(r.error, true);
    setF({ current: "", next: "", next2: "" });
    th.toast(r.data);
  }
  return (
    <form className="th-card" style={{ maxWidth: 620 }} onSubmit={submit}>
      <h2>비밀번호 변경</h2>
      <div className="th-form" style={{ marginTop: 12 }}>
        <Field label="현재 비밀번호" wide><input className="th-input" type="password" autoComplete="current-password" required value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>
        <Field label="새 비밀번호(8자 이상)"><input className="th-input" type="password" autoComplete="new-password" required minLength={8} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></Field>
        <Field label="새 비밀번호 확인"><input className="th-input" type="password" autoComplete="new-password" required minLength={8} value={f.next2} onChange={(e) => setF({ ...f, next2: e.target.value })} /></Field>
      </div>
      <div className="th-actions" style={{ marginTop: 14, justifyContent: "space-between" }}>
        <span className="th-small th-muted">현재 비밀번호를 잊었으면 대표에게 재설정을 요청해 주세요.</span>
        <button className="th-btn pri" disabled={busy}>{busy ? "바꾸는 중…" : "비밀번호 변경"}</button>
      </div>
    </form>
  );
}
