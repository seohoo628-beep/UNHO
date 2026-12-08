"use client";

import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { useTh } from "@th/lib/store";
import { PageHead, StoreSelect, useDefaultStore } from "@th/components/ui";
import { storeName } from "@th/lib/stores";
import type { StoreId } from "@th/lib/types";
import { thQrToken } from "@th/server/actions";

// 매장 카운터 기기에 띄워 두는 출근 QR 화면. 30초마다 새 토큰으로 바뀐다.
export default function QrScreen() {
  const th = useTh();
  const [storeId, setStoreId] = useState<StoreId>(useDefaultStore());
  const [left, setLeft] = useState(0);
  const [err, setErr] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (th.mode !== "live") return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    async function tick() {
      const r = await thQrToken(storeId);
      if (!alive) return;
      if (!r.ok) { setErr(r.error); timer = setTimeout(tick, 5000); return; }
      setErr("");
      const url = `${location.origin}/tablehub/attendance?store=${storeId}&qr=${encodeURIComponent(r.data.token)}`;
      if (canvas.current) await QRCode.toCanvas(canvas.current, url, { width: 640, margin: 1 });
      setLeft(r.data.ttl);
      timer = setTimeout(tick, r.data.ttl * 1000 + 300);
    }
    tick();
    const sec = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    return () => { alive = false; clearTimeout(timer); clearInterval(sec); };
  }, [storeId, th.mode]);

  return (
    <>
      <PageHead eyebrow="CHECK-IN QR" title="출근 QR 화면" lead="매장 카운터 기기에 이 화면을 띄워 두세요. 직원이 휴대폰 카메라로 찍으면 출퇴근 화면이 열립니다.">
        <StoreSelect value={storeId} onChange={setStoreId} />
      </PageHead>
      <div className="th-card th-qr">
        {th.mode !== "live" ? <p className="th-muted">체험 모드에서는 QR을 만들지 않습니다. 로그인한 매장 기기에서 열어 주세요.</p> : (
          <>
            <h2>{storeName(storeId)}</h2>
            <canvas ref={canvas} />
            {err ? <p className="th-neg">{err}</p> : <p className="th-muted">{left}초 뒤 새 QR로 바뀝니다. 캡처한 QR은 쓸 수 없습니다.</p>}
          </>
        )}
      </div>
    </>
  );
}
