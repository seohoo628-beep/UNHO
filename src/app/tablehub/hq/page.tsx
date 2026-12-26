"use client";

// 전 매장 신호등·랭킹 보드 (/tablehub/hq) — 프랜차이즈 본사·다점포 대표 전용.
// · 브라우저에서도 권한을 먼저 확인하고(hqBoardAccess), 실제 숫자는 서버 액션 thHqBoard()가
//   서버에서 역할·매장을 다시 확인한 뒤 집계한 값만 받는다(서버·클라이언트 이중 가드).
// · 직원(staff)·매니저(manager)·매장 1곳 대표에게는 숫자를 하나도 그리지 않는다.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useTh } from "@th/lib/store";
import { PageHead } from "@th/components/ui";
import { HqBoardView } from "@th/components/HqBoard";
import { hqBoardAccess, type HqBoard, type HqSortKey } from "@th/lib/hqBoard";
import type { StoreId } from "@th/lib/types";
import { thHqBoard } from "@th/server/hq";
import "./hq.css";

export default function HqBoardPage() {
  const th = useTh();
  const router = useRouter();
  const [sort, setSort] = useState<HqSortKey>("sales");
  const [board, setBoard] = useState<HqBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const access = hqBoardAccess(th.role, th.stores);
  const live = th.ready && th.mode === "live";

  useEffect(() => {
    if (!live || !access.allowed) { setBoard(null); return; }
    let alive = true;
    setError(null);
    thHqBoard()
      .then((res) => {
        if (!alive) return;
        if (res.ok) setBoard(res.data);
        else setError(res.error || "전 매장 보드를 불러오지 못했습니다.");
      })
      .catch((e) => { if (alive) setError((e as { message?: string })?.message ?? "전 매장 보드를 불러오지 못했습니다."); });
    return () => { alive = false; };
  }, [live, access.allowed, th.today, th.stores.join(",")]);

  const openStore = useCallback((storeId: StoreId) => {
    th.setScope(storeId);
    router.push("/tablehub");
  }, [th, router]);

  if (!th.ready) return null;

  if (!live) {
    return (
      <>
        <PageHead eyebrow="FRANCHISE HQ" title="전 매장 신호등·랭킹" lead="프랜차이즈 본사·다점포 대표 계정에서 전 매장 실적을 한 화면으로 비교합니다." />
        <div className="th-card th-hqb-gate" role="note">
          <h2>대표(본사) 계정으로 로그인하면 열립니다</h2>
          <p className="th-muted" style={{ margin: "8px 0 14px", lineHeight: 1.7 }}>
            전 매장 신호등·랭킹 보드는 로그인한 프랜차이즈 본사·다점포 대표 계정에서만 볼 수 있습니다. 체험 모드에서는 예시 데이터로 열리지 않습니다.
          </p>
          <div className="th-actions"><Link className="th-btn pri" href="/tablehub/join">로그인·가입</Link></div>
        </div>
      </>
    );
  }

  if (!access.allowed) {
    return (
      <>
        <PageHead eyebrow="FRANCHISE HQ" title="전 매장 신호등·랭킹" lead="프랜차이즈 본사·다점포 대표 계정에서 전 매장 실적을 한 화면으로 비교합니다." />
        <div className="th-card th-hqb-gate" role="note">
          <h2>이 계정에서는 볼 수 없습니다</h2>
          <p className="th-muted" style={{ margin: "8px 0 0", lineHeight: 1.7 }}>{access.reason}</p>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHead
        eyebrow="FRANCHISE HQ"
        title="전 매장 신호등·랭킹"
        lead="전 매장의 이번 달 실적을 한 화면에서 비교합니다. 빨간불 매장부터 점검하세요."
      />
      {error && <div className="th-banner bad" role="status">{error}</div>}
      {board ? (
        <HqBoardView board={board} sort={sort} onSort={setSort} onOpenStore={openStore} />
      ) : (
        <div className="th-card"><div className="th-empty">{error ? "불러오지 못했습니다." : "전 매장 실적을 불러오는 중입니다…"}</div></div>
      )}
    </>
  );
}
