"use client";

// 프랜차이즈 본사 → 지점 초대 링크 카드.
// 지점명·권한(매니저/직원)·만료일을 골라 1회용 초대 링크를 만들고 복사한다.
// 링크로 들어온 사람은 새 지점 매장 하나에만 배정된다(다른 지점 데이터는 볼 수 없음).
import { useCallback, useEffect, useState } from "react";
import { useTh } from "@th/lib/store";
import { Field, Seg } from "@th/components/ui";
import {
  BRANCH_INVITE_ROLE_LABEL, BRANCH_INVITE_STATE_LABEL, BRANCH_INVITE_TTL_OPTIONS, branchNameProblems, formatInviteExpiry,
  inviteJoinPath, normalizeBranchName, normalizeInviteTtlDays, type BranchInviteRole, type BranchInviteView,
} from "@th/lib/branchInvite";
import type { StoreId } from "@th/lib/types";
import { thInviteCreate, thInviteList, thInviteRevoke } from "@th/server/actions";

const TTL_LABEL: Record<number, string> = { 1: "1일", 3: "3일", 7: "7일", 30: "30일" };

export function BranchInviteCard({ hqStoreId, brandName }: { hqStoreId: StoreId; brandName: string }) {
  const th = useTh();
  const live = th.mode === "live";
  const [branchName, setBranchName] = useState("");
  const [role, setRole] = useState<BranchInviteRole>("manager");
  const [days, setDays] = useState<number>(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [list, setList] = useState<BranchInviteView[] | null>(null);
  const [created, setCreated] = useState<{ url: string; branchName: string; role: BranchInviteRole; expiresAt: string } | null>(null);
  const [origin, setOrigin] = useState("https://unho.vercel.app");

  useEffect(() => { if (typeof window !== "undefined") setOrigin(window.location.origin); }, []);

  const load = useCallback(async () => {
    if (!live) { setList([]); return; }
    const r = await thInviteList(hqStoreId);
    if (r.ok) setList(r.data);
    else setList([]);
  }, [hqStoreId, live]);

  useEffect(() => { void load(); }, [load]);

  async function create() {
    if (busy) return;
    const clean = normalizeBranchName(branchName);
    const problems = branchNameProblems(clean);
    if (problems.length) { setError(problems[0]); return; }
    setError("");
    setBusy(true);
    const ttl = normalizeInviteTtlDays(days);
    if (!live) {
      // 체험 모드: 저장하지 않고 화면 예시 링크만 만든다(실제 초대 아님).
      const token = `thin_demo${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}`;
      const expiresAt = new Date(Date.now() + ttl * 86400000).toISOString();
      setCreated({ url: `${origin}${inviteJoinPath(token)}`, branchName: clean, role, expiresAt });
      setList((prev) => [{ id: `demo-${Date.now()}`, branchName: clean, role, state: "active", expiresAt, createdAt: new Date().toISOString(), tokenHint: `••••${token.slice(-4)}` }, ...(prev ?? [])]);
      setBranchName("");
      setBusy(false);
      th.toast("체험 화면용 예시 링크입니다. 실제 초대는 로그인 후 동작합니다.");
      return;
    }
    const r = await thInviteCreate({ hqStoreId, branchName: clean, role, expiresInDays: ttl });
    setBusy(false);
    if (!r.ok) { setError(r.error); th.toast(r.error, true); return; }
    setCreated({ url: `${origin}${r.data.path}`, branchName: r.data.branchName, role: r.data.role, expiresAt: r.data.expiresAt });
    setBranchName("");
    th.toast(`${r.data.branchName} 지점 초대 링크를 만들었습니다.`);
    await load();
  }

  async function copy(url: string, label: string) {
    try {
      await navigator.clipboard.writeText(url);
      th.toast(`${label} 초대 링크를 복사했습니다.`);
    } catch {
      th.toast("복사하지 못했습니다. 링크를 길게 눌러 복사해 주세요.", true);
    }
  }

  async function revoke(inv: BranchInviteView) {
    if (!confirm(`${inv.branchName} 지점 초대 링크를 취소할까요? 링크를 받은 사람은 더 이상 쓸 수 없습니다.`)) return;
    if (!live) {
      setList((prev) => (prev ?? []).map((x) => (x.id === inv.id ? { ...x, state: "revoked" } : x)));
      return;
    }
    const r = await thInviteRevoke(inv.id);
    if (!r.ok) { th.toast(r.error, true); return; }
    th.toast("초대 링크를 취소했습니다.");
    await load();
  }

  return (
    <div className="th-binv">
      <div className="th-binv-head">
        <b>{brandName} 지점 초대 링크</b>
        <span className="th-small th-muted">1회용 · 만료일 있음 · 링크로 들어온 사람은 그 지점에만 연결됩니다</span>
      </div>
      {!live && (
        <p className="th-bc-demo"><span>체험 화면에서는 예시 링크만 만들어집니다. 실제 초대는 로그인한 본사 계정에서 동작합니다.</span></p>
      )}
      <div className="th-binv-form">
        <Field label="지점명" wide>
          <input className="th-input" value={branchName} maxLength={40} placeholder="예: 한옥식당 홍대점" onChange={(e) => { setBranchName(e.target.value); setError(""); }} />
        </Field>
        <Field label="초대 권한">
          <Seg value={role} options={([{ v: "manager", l: "매니저" }, { v: "staff", l: "직원" }] as { v: BranchInviteRole; l: string }[])} onChange={(v) => setRole(v)} />
        </Field>
        <Field label="링크 만료">
          <Seg value={String(days)} options={BRANCH_INVITE_TTL_OPTIONS.map((d) => ({ v: String(d), l: TTL_LABEL[d] ?? `${d}일` }))} onChange={(v) => setDays(normalizeInviteTtlDays(v))} />
        </Field>
      </div>
      {error && <p className="th-banner bad th-binv-err" role="alert">{error}</p>}
      <div className="th-binv-actions">
        <button type="button" className="th-btn pri" disabled={busy} onClick={create}>{busy ? "만드는 중…" : "지점 초대 링크 만들기"}</button>
        <span className="th-small th-muted">권한은 매니저·직원만 고를 수 있습니다.</span>
      </div>

      {created && (
        <div className="th-binv-created" role="status">
          <div className="hd">
            <b>{created.branchName} · {BRANCH_INVITE_ROLE_LABEL[created.role]} 초대 링크</b>
            <span className="th-tag good">1회용</span>
          </div>
          <code className="th-binv-url">{created.url}</code>
          <div className="ft">
            <span className="th-small th-muted">이 링크는 지금 한 번만 보입니다. {formatInviteExpiry(created.expiresAt)}까지 유효합니다.</span>
            <button type="button" className="th-btn sm pri" onClick={() => copy(created.url, created.branchName)}>링크 복사</button>
          </div>
        </div>
      )}

      <div className="th-binv-list">
        <div className="th-binv-listhead"><b>만든 초대 링크</b><span className="th-small th-muted">{list?.length ?? 0}개</span></div>
        {list == null ? (
          <p className="th-small th-muted">불러오는 중입니다…</p>
        ) : list.length === 0 ? (
          <p className="th-small th-muted">아직 만든 초대 링크가 없습니다. 지점명을 넣고 링크를 만들어 복사해 전달하세요.</p>
        ) : (
          <div className="th-list">
            {list.map((inv) => (
              <div className="th-row th-binv-row" key={inv.id}>
                <div className="grow">
                  <span className="th-strong">{inv.branchName}</span>{" "}
                  <span className="th-tag">{BRANCH_INVITE_ROLE_LABEL[inv.role]}</span>{" "}
                  <span className={`th-tag ${inv.state === "active" ? "good" : inv.state === "expired" ? "warn" : inv.state === "revoked" ? "bad" : ""}`}>{BRANCH_INVITE_STATE_LABEL[inv.state]}</span>
                  <div className="th-muted th-small">
                    {formatInviteExpiry(inv.expiresAt)}까지{inv.tokenHint ? ` · ${inv.tokenHint}` : ""}
                    {inv.usedByName ? ` · ${inv.usedByName} 님이 사용` : ""}
                  </div>
                </div>
                {inv.state === "active" && (
                  <button type="button" className="th-btn sm ghost danger" onClick={() => revoke(inv)}>취소</button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
