"use client";

import { useEffect, useState } from "react";
import { useTh } from "@th/lib/store";
import { Field, PageHead, Seg } from "@th/components/ui";
import { STORES } from "@th/lib/stores";
import { BRANCH_INVITE_ROLE_LABEL, formatInviteExpiry, type BranchInvitePreview } from "@th/lib/branchInvite";
import { ROLE_LABEL, type MemberRole, type StoreId } from "@th/lib/types";
import { thAuthOptions, thChangePassword, thInviteAccept, thInvitePreview, thLogin, thLogout, thSignup } from "@th/server/actions";
import { emailTypo } from "@th/lib/validate";

type Tab = "로그인" | "가입 신청";
const ROLE_NOTE: Record<MemberRole, string> = {
  staff: "매출·매입, 식자재, 예약, 체크리스트 입력과 본인 출퇴근",
  manager: "직원 권한 + 직원·급여, 근무표, 근태 수정",
  owner: "매니저 권한 + 매장 설정·위치·알림",
};

/** /tablehub/join 화면. storeId는 주소의 ?store= 매장(초대 링크)에서만 온다. 없으면 매장명을 하나도 보여 주지 않는다.
 *  inviteToken 은 프랜차이즈 본사가 만든 지점 초대 링크(?invite=thin_...)의 토큰이다. */
export default function JoinClient({ storeId, inviteToken }: { storeId: StoreId | null; inviteToken?: string | null }) {
  const th = useTh();
  const invite = storeId ? STORES.find((s) => s.id === storeId) ?? null : null;
  const [tab, setTab] = useState<Tab>("로그인");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [login, setLogin] = useState({ email: "", password: "" });
  const [f, setF] = useState({ email: "", password: "", password2: "", name: "", phone: "", role: "staff" as MemberRole, stores: [] as StoreId[] });
  const [opt, setOpt] = useState<{ google: boolean; signup?: { email: string; name: string } }>({ google: false });
  const [gMsg, setGMsg] = useState("");
  const gs = opt.signup;
  useEffect(() => {
    thAuthOptions().then((o) => {
      setOpt(o);
      const q = new URLSearchParams(window.location.search);
      const g = q.get("g");
      if (g === "signup" && o.signup) { setTab("가입 신청"); setF((x) => ({ ...x, name: x.name || o.signup!.name })); }
      setGMsg(({ pending: "구글 계정은 확인됐지만 아직 대표 승인 전입니다. 승인되면 「Google로 로그인」으로 들어올 수 있습니다.", rejected: "승인되지 않았거나 접속이 막힌 계정입니다. 대표에게 문의해 주세요.", cancel: "구글 로그인을 취소했습니다.", off: "구글 로그인이 아직 설정되지 않았습니다. 이메일로 로그인해 주세요.", error: q.get("m") || "구글 로그인에 실패했습니다.", signup: o.signup ? "처음 오신 구글 계정입니다. 이름·권한을 골라 가입 신청을 마쳐 주세요. 비밀번호는 필요 없습니다." : "구글 인증이 만료되었습니다. 다시 눌러 주세요." } as Record<string, string>)[g ?? ""] ?? "");
    }).catch(() => undefined);
  }, []);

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
    if (!invite) return th.toast("매장에서 받은 초대 링크로 접속해 주세요.", true);
    if (!gs && f.password !== f.password2) return th.toast("비밀번호 확인이 일치하지 않습니다.", true);
    if (!gs && emailTypo(f.email)) return th.toast(`이메일 도메인을 확인해 주세요. ${emailTypo(f.email)}`, true);
    setBusy(true);
    const r = await thSignup({ email: gs?.email ?? f.email, password: gs ? "" : f.password, name: f.name, phone: f.phone, role: f.role, stores: [invite.id], google: !!gs });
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

  if (inviteToken) return <InviteAccept token={inviteToken} />;

  const googleHref = invite ? `/tablehub/api/auth/google?store=${invite.id}` : "/tablehub/api/auth/google";

  return (
    <>
      <PageHead
        eyebrow="ACCOUNT"
        title={invite ? `${invite.name} 가입·로그인` : "로그인·가입"}
        lead={invite
          ? `${invite.name} 매장 계정입니다. 각자 이메일로 가입 신청을 하고, 대표가 승인하면 로그인할 수 있습니다.`
          : "매장 계정으로 로그인합니다. 가입 신청은 매장에서 받은 초대 링크로 들어와 주세요."}
      />
      <div className="th-card" style={{ maxWidth: 620 }}>
        {gMsg && <p className="th-banner" style={{ marginTop: 0 }}>{gMsg}</p>}
        {opt.google && !gs && (
          <>
            <a className="th-btn th-google" href={googleHref} style={{ width: "100%", justifyContent: "center", marginBottom: 12 }}>
              <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
              <span style={{ marginLeft: 8 }}>Google로 로그인</span>
            </a>
            <div className="th-small th-muted" style={{ textAlign: "center", marginBottom: 12 }}>처음이면 구글 인증 뒤 가입 신청으로 이어집니다. 대표 승인 후 사용할 수 있습니다.</div>
          </>
        )}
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
            <div className="th-loginstart">
              <span>처음이신가요?</span>
              <a href="/tablehub/stores">사업자등록증으로 3초 매장 등록 →</a>
            </div>
          </form>
        )}
        {tab === "가입 신청" && !invite && (
          <div>
            <p className="th-strong" style={{ margin: 0 }}>가입 신청은 매장 초대 링크로 들어와야 열립니다.</p>
            <p className="th-small th-muted" style={{ marginTop: 8 }}>매장에서 받은 링크를 다시 열어 주세요. 이미 계정이 있으면 「로그인」 탭에서 들어올 수 있습니다.</p>
          </div>
        )}
        {tab === "가입 신청" && invite && (done ? (
          <div><p className="th-strong" style={{ margin: 0 }}>{done}</p><p className="th-small th-muted" style={{ marginTop: 8 }}>승인 여부는 대표에게 확인해 주세요. 승인 뒤에는 「로그인」 탭에서 같은 이메일과 비밀번호로 들어옵니다.</p></div>
        ) : (
          <form onSubmit={doSignup}>
            <div className="th-form">
              <Field label="이름"><input className="th-input" required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
              <Field label="휴대폰 번호"><input className="th-input" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
              {gs ? <Field label="이메일(구글 인증됨)" wide><input className="th-input" value={gs.email} readOnly /></Field> : (
                <>
                  <Field label="이메일" wide><input className="th-input" type="email" autoComplete="username" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />{emailTypo(f.email) && <span className="th-small" style={{ color: "var(--warn, #c77700)" }}>{emailTypo(f.email)}</span>}</Field>
                  <Field label="비밀번호(8자 이상)"><input className="th-input" type="password" autoComplete="new-password" required minLength={8} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
                  <Field label="비밀번호 확인"><input className="th-input" type="password" autoComplete="new-password" required minLength={8} value={f.password2} onChange={(e) => setF({ ...f, password2: e.target.value })} /></Field>
                </>
              )}
            </div>
            <div className="th-field" style={{ marginTop: 14 }}>근무 매장
              <div className="th-actions"><span className="th-btn sm pri" style={{ cursor: "default" }}>{invite.name}</span></div>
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

/** 프랜차이즈 본사 지점 초대 링크(?invite=thin_...) 수락 화면. 이 지점 매장 하나에만 연결된다. */
function InviteAccept({ token }: { token: string }) {
  const th = useTh();
  const [preview, setPreview] = useState<BranchInvitePreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [f, setF] = useState({ name: "", phone: "", email: "", password: "", password2: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");

  useEffect(() => {
    let alive = true;
    thInvitePreview(token).then((p) => { if (alive) { setPreview(p); setLoading(false); } }).catch(() => {
      if (alive) { setPreview({ state: "invalid", message: "초대 링크를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요." }); setLoading(false); }
    });
    return () => { alive = false; };
  }, [token]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (f.password !== f.password2) { setErr("비밀번호 확인이 일치하지 않습니다."); return; }
    const typo = emailTypo(f.email);
    if (typo) { setErr(`이메일 도메인을 확인해 주세요. ${typo}`); return; }
    setErr("");
    setBusy(true);
    const r = await thInviteAccept(token, { name: f.name, phone: f.phone, email: f.email, password: f.password });
    setBusy(false);
    if (!r.ok) { setErr(r.error); th.toast(r.error, true); return; }
    setDone(`${r.data.branchName} 지점으로 시작합니다.`);
    th.toast(`${r.data.branchName} 지점에 연결되었습니다.`);
    location.href = "/tablehub";
  }

  const active = preview?.state === "active";
  return (
    <>
      <PageHead
        eyebrow="INVITE"
        title={active ? `${preview!.branchName} 지점 초대` : "지점 초대"}
        lead={active ? `초대 링크로 들어왔습니다. 계정을 만들면 ${preview!.branchName} 지점에만 연결됩니다.` : "초대 링크를 확인하고 있습니다."}
      />
      <div className="th-card th-invjoin" style={{ maxWidth: 620 }}>
        {loading ? <p className="th-muted" style={{ margin: 0 }}>초대 링크를 확인하고 있습니다…</p> : !active ? (
          <>
            <p className="th-banner bad" style={{ marginTop: 0 }}>{preview?.message ?? "초대 링크를 확인하지 못했습니다."}</p>
            <div className="th-actions" style={{ marginTop: 14 }}>
              <a className="th-btn" href="/tablehub/join">로그인 화면으로</a>
            </div>
          </>
        ) : done ? (
          <div>
            <p className="th-strong" style={{ margin: 0 }}>{done}</p>
            <p className="th-small th-muted" style={{ marginTop: 8 }}>이동하지 않으면 <a href="/tablehub">대시보드로</a> 눌러 주세요.</p>
          </div>
        ) : (
          <>
            <div className="th-invmeta">
              <span className="th-tag dark">{preview!.role ? BRANCH_INVITE_ROLE_LABEL[preview!.role] : "직원"}</span>
              <span className="th-tag good">1회용 초대</span>
              {preview!.expiresAt && <span className="th-tag">{formatInviteExpiry(preview!.expiresAt)}까지</span>}
              {preview!.brandName && <span className="th-tag">{preview!.brandName}</span>}
            </div>
            <p className="th-small th-muted" style={{ margin: "10px 0 0" }}>이 초대는 {preview!.branchName} 지점 매장에만 연결됩니다. 다른 지점의 매출·장부·직원 정보는 볼 수 없습니다.</p>
            <form onSubmit={submit} style={{ marginTop: 14 }}>
              <div className="th-form">
                <Field label="이름"><input className="th-input" required minLength={2} maxLength={30} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
                <Field label="휴대폰 번호"><input className="th-input" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
                <Field label="이메일" wide><input className="th-input" type="email" autoComplete="username" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
                <Field label="비밀번호(8자 이상)"><input className="th-input" type="password" autoComplete="new-password" required minLength={8} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
                <Field label="비밀번호 확인"><input className="th-input" type="password" autoComplete="new-password" required minLength={8} value={f.password2} onChange={(e) => setF({ ...f, password2: e.target.value })} /></Field>
              </div>
              {err && <p className="th-banner bad" role="alert" style={{ marginTop: 12 }}>{err}</p>}
              <div className="th-actions" style={{ marginTop: 14, justifyContent: "space-between" }}>
                <span className="th-small th-muted">수락하면 바로 로그인되어 이 지점으로 들어갑니다.</span>
                <button className="th-btn pri" disabled={busy}>{busy ? "연결하는 중…" : "초대 수락하고 시작하기"}</button>
              </div>
            </form>
          </>
        )}
      </div>
    </>
  );
}
