"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { syncNow } from "@/app/(app)/channel-sales/actions";

/** 홈에서 채널 매출을 바로 다시 가져온다(기존 채널 매출 연동 서버 액션 재사용). */
export default function HomeSyncButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const run = () => {
    start(async () => {
      try {
        const r = await syncNow("", 3);
        setMsg({ ok: r.ok, text: r.message });
      } catch (e) {
        setMsg({ ok: false, text: e instanceof Error ? e.message : "동기화에 실패했습니다." });
      }
      router.refresh();
    });
  };

  return (
    <div className="uh-sync">
      <button type="button" className="uh-btn sm" onClick={run} disabled={pending}>
        {pending ? "동기화 중…" : "지금 동기화"}
      </button>
      {msg && (
        <p className={`uh-sync-msg${msg.ok ? "" : " bad"}`} role="status">
          {msg.text}
        </p>
      )}
    </div>
  );
}
