"use client";

// 장부(회계) 화면 공통 가드 — 대표(owner·master) 또는 대표가 장부 권한을 켜 준 매니저만 내용을 그린다.
// 권한이 없으면(장부 권한 없는 매니저·직원 등) 직접 URL 로 들어와도 「대표 권한만 열람할 수 있습니다」 안내만 보여 주고 화면(장부 데이터)을 그리지 않는다.
// 서버 쪽도 thBootstrap(visibleRecordsFor/hiddenKindsFor)에서 장부 기록을 내려보내지 않고 thSave·thImport·thUpdateTx·thRemove 를 막는다.
import Link from "next/link";
import { useTh } from "../lib/store";
import { LEDGER_DENIED_MSG, LEDGER_DENIED_SUB, canViewLedger } from "../lib/ledgerAccess";

/** 장부 전용 화면을 감싸는 가드. 허용된 계정(또는 체험 모드)에서만 children 을 그린다. */
export function LedgerOnly({ children }: { children: React.ReactNode }) {
  const th = useTh();
  if (!th.ready) return null;
  if (!canViewLedger(th.role, th.mode, th.can.ledger)) return <LedgerLocked />;
  return <>{children}</>;
}

/** 대표 권한이 아닐 때 보여 주는 안내 카드. showHome=false 면 홈(/tablehub)에서 쓰는 안내라 홈 버튼을 뺐다. */
export function LedgerLocked({ note, showHome = true }: { note?: string; showHome?: boolean }) {
  return (
    <div className="th-card th-ledger-lock" role="alert" data-ledger-locked="1">
      <div className="th-ledger-lock-ico" aria-hidden="true">🔒</div>
      <h2>대표 권한만 열람할 수 있습니다</h2>
      <p className="th-muted">{note ?? LEDGER_DENIED_SUB}</p>
      {showHome && (
        <div className="th-actions" style={{ justifyContent: "center" }}>
          <Link className="th-btn pri" href="/tablehub">홈으로 돌아가기</Link>
        </div>
      )}
      <p className="th-small th-muted" aria-live="polite">{LEDGER_DENIED_MSG}</p>
    </div>
  );
}
