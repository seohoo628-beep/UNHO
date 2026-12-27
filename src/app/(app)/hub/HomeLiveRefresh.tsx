"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * 홈이 열려 있는 동안 1분마다 서버 값을 다시 읽는다(매출·주문·승인 건수).
 * 탭이 화면 뒤에 있으면 건너뛰어 함수 호출을 아낀다.
 */
export default function HomeLiveRefresh({ intervalMs = 60_000 }: { intervalMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const t = setInterval(tick, intervalMs);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router, intervalMs]);
  return null;
}
