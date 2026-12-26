"use client";

// 계정 탈퇴 요청 카드(Apple/Google 심사 필수 흐름). 설정 화면 맨 아래에 둔다.
// 안전장치: 누르면 바로 지우지 않는다 — 확인 문구(DELETE)를 입력해야 접수되고,
// 운영 데이터는 소프트 접수만 남긴 채 담당자 확인 절차로 처리한다. 구독이 살아 있으면 추가 결제를 멈춘다.
import { useCallback, useEffect, useState } from "react";
import { useTh } from "../lib/store";
import { Modal } from "./ui";

interface DeletionState {
  id: string;
  status: string;
  requestedAt: string;
}

const STATUS_LABEL: Record<string, string> = { requested: "접수됨", processing: "처리 중", completed: "처리 완료", withdrawn: "요청 철회" };

export function AccountDeleteCard() {
  const th = useTh();
  const live = th.ready && th.mode === "live";
  const [open, setOpen] = useState(false);
  const [agree, setAgree] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [latest, setLatest] = useState<DeletionState | null>(null);
  const [flash, setFlash] = useState<{ text: string; bad: boolean } | null>(null);

  const loadLatest = useCallback(async () => {
    try {
      const res = await fetch("/api/tablehub/account/delete", { cache: "no-store" });
      const j = await res.json().catch(() => null);
      if (res.ok && j?.ok) setLatest(j.data.deletion as DeletionState | null);
    } catch { /* 무시 */ }
  }, []);

  useEffect(() => { if (live) void loadLatest(); }, [live, loadLatest]);

  async function submit() {
    if (!agree || busy) return;
    setBusy(true); setFlash(null);
    try {
      const res = await fetch("/api/tablehub/account/delete", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirm: "DELETE", reason }),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) {
        setFlash({ text: j?.error ?? "탈퇴 요청을 접수하지 못했습니다.", bad: true });
        return;
      }
      setLatest({ id: j.data.requestId as string, status: j.data.status as string, requestedAt: j.data.requestedAt as string });
      setOpen(false); setAgree(false); setReason("");
      setFlash({ text: j.data.message as string, bad: false });
    } catch {
      setFlash({ text: "탈퇴 요청을 접수하지 못했습니다. 네트워크를 확인해 주세요.", bad: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="th-card" id="account-delete">
      <div className="th-cardhead">
        <div>
          <h2>계정 탈퇴</h2>
          <div className="th-muted th-small">테이블허브 계정과 구독을 정리합니다.</div>
        </div>
        <span className="th-tag">앱 심사 필수</span>
      </div>
      {flash && <div className={`th-banner${flash.bad ? " bad" : ""}`} style={{ marginBottom: 12 }} role="status">{flash.text}</div>}
      {latest ? (
        <div className="th-note" style={{ marginBottom: 10 }}>
          <span>탈퇴 요청 상태: <b>{STATUS_LABEL[latest.status] ?? latest.status}</b> · {new Date(latest.requestedAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" })} 접수</span>
        </div>
      ) : null}
      <p className="th-muted" style={{ margin: "0 0 12px", lineHeight: 1.7 }}>
        탈퇴를 요청하면 담당자 확인 절차를 거쳐 처리됩니다. <b>요청 즉시 운영 데이터가 지워지지는 않으며</b>, 처리 전까지 매장 데이터는 그대로 보관됩니다.
        진행 중인 구독이 있으면 추가 결제가 되지 않도록 해지됩니다.
      </p>
      {!live
        ? <div className="th-banner" style={{ marginBottom: 0 }}>체험 모드에서는 탈퇴 요청을 접수할 수 없습니다. 로그인 후 이용해 주세요.</div>
        : <div className="th-actions"><button type="button" className="th-btn ghost danger" onClick={() => { setFlash(null); setOpen(true); }}>계정 탈퇴 요청</button></div>}

      {open && (
        <Modal title="계정 탈퇴" onClose={() => setOpen(false)}>
          <div className="th-banner bad" style={{ marginBottom: 12 }}>
            탈퇴 요청을 접수하면 담당자 확인 후 계정과 매장 데이터가 삭제됩니다. 삭제 후에는 복구할 수 없습니다.
          </div>
          <label className="th-field" style={{ marginBottom: 12 }}>
            탈퇴 사유(선택)
            <textarea className="th-input" rows={3} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="서비스를 쓰지 않게 된 이유를 알려 주시면 도움이 됩니다." />
          </label>
          <label className="th-check" style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: 14, fontSize: 13 }}>
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ marginTop: 3 }} />
            <span>탈퇴 시 구독이 해지되고, 접수 후 담당자 확인 절차를 거쳐 계정과 데이터가 삭제되는 것에 동의합니다.</span>
          </label>
          <div className="th-actions" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="th-btn" onClick={() => setOpen(false)}>취소</button>
            <button type="button" className="th-btn pri" style={{ background: "var(--bad)", borderColor: "var(--bad)" }} disabled={!agree || busy} onClick={() => void submit()}>{busy ? "접수 중…" : "탈퇴 요청하기"}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
