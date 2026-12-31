"use client";

import { useCallback, useEffect, useState } from "react";
import { useTh } from "@th/lib/store";
import { Empty, PageHead, Seg } from "@th/components/ui";
import { STORES, invitePath } from "@th/lib/stores";
import { ROLE_LABEL, type Member, type MemberRole, type StoreId } from "@th/lib/types";
import { thMemberUpdate, thMembers, type MemberPatch } from "@th/server/actions";
import { reviewAccounts } from "@th/lib/validate";

type Tab = "승인 대기" | "승인됨" | "반려";
const STATUS: Record<Tab, Member["status"]> = { "승인 대기": "pending", "승인됨": "approved", "반려": "rejected" };

export default function Members() {
  const th = useTh();
  const [list, setList] = useState<Member[] | null>(null);
  const [tab, setTab] = useState<Tab>("승인 대기");
  const load = useCallback(async () => { const r = await thMembers(); if (r.ok) setList(r.data); else { setList([]); th.toast(r.error, true); } }, [th]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (th.can.members) load(); }, [th.can.members]);

  if (!th.can.members) return <><PageHead eyebrow="ACCESS" title="가입 승인·권한" lead="직원 가입 신청을 승인하고 권한과 매장을 정합니다." /><div className="th-card"><Empty>{th.mode === "demo" ? "대표(마스터) 계정으로 로그인하면 가입 신청을 승인할 수 있습니다" : "마스터(대표) 전용 메뉴입니다"}</Empty></div></>;

  const rows = (list ?? []).filter((m) => m.status === STATUS[tab]);
  const count = (t: Tab) => (list ?? []).filter((m) => m.status === STATUS[t]).length;
  async function patch(m: Member, p: MemberPatch, msg: string) {
    const r = await thMemberUpdate(m.id, p);
    if (!r.ok) return th.toast(r.error, true);
    setList((prev) => (prev ?? []).flatMap((x) => (x.id !== m.id ? [x] : r.data ? [r.data] : [])));
    th.toast(msg);
  }
  return (
    <>
      <PageHead eyebrow="ACCESS" title="가입 승인·권한" lead="직원이 각자 이메일로 가입 신청하면 여기서 승인합니다. 권한과 매장은 언제든 바꿀 수 있고 바로 적용됩니다. 신청이 들어오면 설정의 대표 번호로 알림 문자가 갑니다." />
      <div className="th-card">
        <div className="th-cardhead"><Seg value={tab} options={(["승인 대기", "승인됨", "반려"] as Tab[]).map((t) => ({ v: t, l: `${t} ${count(t)}` }))} onChange={setTab} /><span className="th-small th-muted">가입은 매장별 초대 링크로</span></div>
        {list == null ? <Empty>불러오는 중입니다…</Empty> : rows.length === 0 ? <Empty>{tab === "승인 대기" ? "승인을 기다리는 신청이 없습니다" : "해당하는 계정이 없습니다"}</Empty> : (
          <div className="th-list">{rows.map((m) => <MemberRow key={m.id} m={m} onPatch={patch} />)}</div>
        )}
      </div>
      <AccountReview list={list ?? []} />
      <InviteLinks />
      <div className="th-card">
        <h2>권한 구분</h2>
        <p className="th-muted" style={{ margin: "8px 0 0" }}>직원: 매출·매입, 식자재, 예약, 체크리스트 입력과 본인 출퇴근. 매니저: 직원 권한에 직원·급여, 근무표, 근태 수정 추가. 대표: 매니저 권한에 매장 설정·위치·알림 추가. 가입 승인과 계정 관리는 마스터만 합니다. 모든 계정은 승인받은 매장의 기록만 봅니다.</p>
        <p className="th-muted" style={{ margin: "8px 0 0" }}>매니저에게는 <b>장부 권한</b>을 따로 켜서 장부(돈 들어온 것·나간 것)·손익·매출 분석 열람과 지출 입력을 맡길 수 있습니다. 장부 권한을 켜도 설정·가입 승인·매장 관리와 장부 기록 삭제는 열리지 않고, 승인받은 매장의 장부만 보입니다.</p>
      </div>
    </>
  );
}

function MemberRow({ m, onPatch }: { m: Member; onPatch: (m: Member, p: MemberPatch, msg: string) => Promise<void> }) {
  const [role, setRole] = useState<MemberRole>(m.role);
  const [stores, setStores] = useState<StoreId[]>(m.stores);
  // 장부 권한은 매니저 전용 — 매니저가 아니면 켜 둔 값도 쓰지 않는다.
  const [ledger, setLedger] = useState(role === "manager" && !!m.ledger);
  const ledgerOn = role === "manager" && ledger;
  const changed = role !== m.role || stores.join() !== m.stores.join() || ledgerOn !== (m.role === "manager" && !!m.ledger);
  const toggle = (id: StoreId) => setStores(stores.includes(id) ? stores.filter((s) => s !== id) : STORES.map((s) => s.id).filter((s) => s === id || stores.includes(s)));
  const patchWith = (p: MemberPatch) => onPatch(m, { ...p, ledger: ledgerOn }, `${m.name}님의 권한을 바꿨습니다.`);
  return (
    <div className="th-row" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
      <div className="grow" style={{ minWidth: 220 }}>
        <span className="th-strong">{m.name}</span> {m.google && <span className="th-tag">Google</span>} <span className="th-muted th-small">{m.email}{m.phone ? ` · ${m.phone}` : ""}</span>
        <div className="th-muted th-small">신청 {m.createdAt?.slice(0, 10)} · 신청 권한 {ROLE_LABEL[m.reqRole]}</div>
        <div className="th-actions" style={{ flexWrap: "wrap", marginTop: 8 }}>
          {STORES.map((s) => <label key={s.id} className={`th-btn sm${stores.includes(s.id) ? " pri" : ""}`} style={{ cursor: "pointer" }}><input type="checkbox" checked={stores.includes(s.id)} onChange={() => toggle(s.id)} style={{ marginRight: 6 }} />{s.name}</label>)}
        </div>
        {role === "manager" && (
          <div className="th-actions" style={{ flexWrap: "wrap", marginTop: 8 }}>
            <label className={`th-btn sm${ledgerOn ? " pri" : ""}`} style={{ cursor: "pointer" }} title="장부(돈 들어온 것·나간 것)·손익·매출 분석 열람과 지출 입력을 허용합니다. 삭제·설정 변경은 열리지 않습니다.">
              <input type="checkbox" checked={ledgerOn} onChange={() => setLedger((v) => !v)} style={{ marginRight: 6 }} />장부·지출입력 권한
            </label>
          </div>
        )}
      </div>
      <div className="th-actions" style={{ flexWrap: "wrap" }}>
        <select value={role} onChange={(e) => { const r = e.target.value as MemberRole; setRole(r); if (r !== "manager") setLedger(false); }} aria-label="권한">{(["staff", "manager", "owner"] as MemberRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
        {m.status !== "approved" && <button className="th-btn sm pri" disabled={!stores.length} onClick={() => onPatch(m, { status: "approved", role, stores, ledger: ledgerOn }, `${m.name}님을 ${ROLE_LABEL[role]} 권한으로 승인했습니다.`)}>승인</button>}
        {m.status === "approved" && changed && <button className="th-btn sm pri" disabled={!stores.length} onClick={() => patchWith({ role, stores })}>변경 저장</button>}
        {m.status === "pending" && <button className="th-btn sm" onClick={() => onPatch(m, { status: "rejected" }, "신청을 반려했습니다.")}>반려</button>}
        {m.status === "approved" && <button className="th-btn sm" onClick={() => { if (confirm(`${m.name}님의 접속을 막을까요? 다시 승인할 수 있습니다.`)) onPatch(m, { status: "rejected" }, "접속을 막았습니다."); }}>접속 차단</button>}
        {m.status === "approved" && <button className="th-btn sm ghost" onClick={() => { const pw = prompt(`${m.name}님의 새 비밀번호(8자 이상)`); if (pw) onPatch(m, { password: pw }, "비밀번호를 재설정했습니다. 본인에게 전달해 주세요."); }}>비밀번호 재설정</button>}
        {m.status !== "pending" && <button className="th-btn sm ghost danger" onClick={() => { if (confirm(`${m.name}님의 계정을 삭제할까요? 되돌릴 수 없습니다.`)) onPatch(m, { remove: true }, "계정을 삭제했습니다."); }}>삭제</button>}
      </div>
    </div>
  );
}

/** 매장별 초대 링크(마스터 전용). 그 매장 직원에게는 그 매장 링크만 보낸다. */
function InviteLinks() {
  const th = useTh();
  const [origin, setOrigin] = useState("https://unho.vercel.app");
  useEffect(() => { if (typeof window !== "undefined") setOrigin(window.location.origin); }, []);
  return (
    <div className="th-card">
      <div className="th-cardhead"><h2>매장별 초대 링크</h2><span className="th-small th-muted">링크 미리보기와 가입 화면에는 그 매장 이름만 표시됩니다</span></div>
      <div className="th-list">
        {STORES.map((s) => {
          const url = `${origin}${invitePath(s.id)}`;
          return (
            <div className="th-row" key={s.id}>
              <div className="grow"><b>{s.name}</b><div className="th-muted th-small" style={{ wordBreak: "break-all" }}>{url}</div></div>
              <button className="th-btn sm" onClick={() => navigator.clipboard.writeText(url).then(() => th.toast(`${s.name} 초대 링크를 복사했습니다.`)).catch(() => th.toast("복사하지 못했습니다.", true))}>복사</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 정리가 필요해 보이는 계정 안내. 자동으로 지우거나 막지 않고, 대표가 보고 판단하게 한다. */
function AccountReview({ list }: { list: Member[] }) {
  const flags = reviewAccounts(list);
  if (!flags.length) return null;
  const byId = new Map(list.map((m) => [m.id, m]));
  const ST: Record<string, string> = { pending: "승인 대기", approved: "승인됨", rejected: "반려" };
  return (
    <div className="th-card">
      <div className="th-cardhead"><h2>계정 정리 확인 {flags.length}건</h2><span className="th-small th-muted">자동으로 지우지 않습니다. 확인 후 위 목록에서 직접 처리하세요.</span></div>
      <div className="th-list">
        {flags.map((f) => { const m = byId.get(f.id)!; return (
          <div className="th-row" key={f.id} style={{ alignItems: "flex-start" }}>
            <div className="grow">
              <span className="th-strong">{m.name}</span> <span className="th-muted th-small">{m.email} · {ST[m.status] ?? m.status}</span>
              {f.reasons.map((r, i) => <div key={i} className="th-small" style={{ marginTop: 4 }}>· {r}</div>)}
            </div>
          </div>); })}
      </div>
    </div>
  );
}
