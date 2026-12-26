"use client";

import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { useTh } from "@th/lib/store";
import { PageHead, StoreSelect, useDefaultStore } from "@th/components/ui";
import { storeName } from "@th/lib/stores";
import type { StoreId } from "@th/lib/types";
import { thQrCard, thQrCardReissue, thQrToken } from "@th/server/actions";

type CardData = { token: string; path: string; issuedAt: string; version: number };

// 매장 카운터 기기에 띄워 두는 출근 QR 화면(30초마다 바뀜) + 인쇄해 붙여 두는 매장 고정 QR 카드.
export default function QrScreen() {
  const th = useTh();
  const [storeId, setStoreId] = useState<StoreId>(useDefaultStore());
  const [left, setLeft] = useState(0);
  const [err, setErr] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [awake, setAwake] = useState<"on" | "off" | "unsupported">("off");
  const [canFull, setCanFull] = useState(false);
  const retry = useRef<() => void>(() => undefined);
  const cardCanvas = useRef<HTMLCanvasElement>(null);
  const [card, setCard] = useState<CardData | null>(null);
  const [cardErr, setCardErr] = useState("");
  const [cardBusy, setCardBusy] = useState(false);

  // 카운터 기기 화면이 꺼지면 QR도 사라지므로, 이 화면이 열려 있는 동안 화면 꺼짐을 막는다.
  // 다른 앱으로 갔다 오면 브라우저가 잠금을 풀기 때문에 돌아올 때 다시 건다.
  useEffect(() => {
    if (th.mode !== "live") return;
    type Lock = { release: () => Promise<void>; addEventListener: (t: "release", f: () => void) => void };
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<Lock> } }).wakeLock;
    setCanFull(!!document.documentElement.requestFullscreen);
    if (!wl) { setAwake("unsupported"); return; }
    let lock: Lock | null = null, alive = true;
    const get = async () => {
      if (document.visibilityState !== "visible") return;
      try { lock = await wl.request("screen"); if (!alive) { void lock.release(); return; } setAwake("on"); lock.addEventListener("release", () => { if (alive) setAwake("off"); }); }
      catch { setAwake("off"); }
    };
    retry.current = () => void get();
    void get();
    document.addEventListener("visibilitychange", get);
    return () => { alive = false; document.removeEventListener("visibilitychange", get); void lock?.release().catch(() => undefined); };
  }, [th.mode]);
  useEffect(() => {
    if (awake !== "off" || th.mode !== "live") return;
    const again = () => retry.current();
    window.addEventListener("pointerdown", again, { once: true });
    return () => window.removeEventListener("pointerdown", again);
  }, [awake, th.mode]);
  const full = () => { void (box.current ?? document.documentElement).requestFullscreen?.().catch(() => undefined); };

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

  // 매장 고정 QR 카드(인쇄용). 매니저 이상만 발급·확인·재발급할 수 있다. 체험 모드에서는 실제 토큰 없이 미리보기만 그린다.
  useEffect(() => {
    if (!th.can.staff) return;
    let alive = true;
    async function draw(url: string) { if (alive && cardCanvas.current) await QRCode.toCanvas(cardCanvas.current, url, { width: 640, margin: 2 }); }
    async function load() {
      if (th.mode !== "live") {
        setCard(null); setCardErr("");
        await draw(`${location.origin}/tablehub/attendance?store=${storeId}`);
        return;
      }
      setCardBusy(true);
      const r = await thQrCard(storeId);
      if (!alive) return;
      setCardBusy(false);
      if (!r.ok) { setCardErr(r.error); return; }
      setCardErr("");
      setCard(r.data);
      await draw(`${location.origin}${r.data.path}`);
    }
    void load();
    return () => { alive = false; };
  }, [storeId, th.mode, th.can.staff]);

  async function reissue() {
    if (!confirm("고정 QR 카드를 재발급할까요?\n지금 매장에 붙어 있는 예전 카드는 바로 쓸 수 없게 됩니다.")) return;
    setCardBusy(true);
    const r = await thQrCardReissue(storeId);
    setCardBusy(false);
    if (!r.ok) { setCardErr(r.error); return th.toast(r.error, true); }
    setCardErr(""); setCard(r.data);
    if (cardCanvas.current) await QRCode.toCanvas(cardCanvas.current, `${location.origin}${r.data.path}`, { width: 640, margin: 2 });
    th.toast("고정 QR 카드를 재발급했습니다. 예전 카드는 무효가 됐습니다.");
  }
  function savePng() {
    const c = cardCanvas.current;
    if (!c) return;
    const a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = `테이블허브_출근QR_${storeName(storeId)}.png`;
    a.click();
  }

  return (
    <div className="th-qrpage">
      <PageHead eyebrow="CHECK-IN QR" title="출근 QR 화면" lead="매장 카운터 기기에 이 화면을 띄워 두세요. 직원이 휴대폰 카메라로 찍으면 출퇴근 화면이 열립니다. 인쇄용 고정 QR 카드도 여기서 뽑습니다.">
        <StoreSelect value={storeId} onChange={setStoreId} />
      </PageHead>
      <div className="th-card th-qr" ref={box}>
        {th.mode !== "live" ? <p className="th-muted">체험 모드에서는 30초마다 바뀌는 QR을 만들지 않습니다. 로그인한 매장 기기에서 열어 주세요.</p> : (
          <>
            <h2>{storeName(storeId)}</h2>
            <canvas ref={canvas} />
            {err ? <p className="th-neg">{err}</p> : <p className="th-muted">{left}초 뒤 새 QR로 바뀝니다. 캡처한 QR은 쓸 수 없습니다.</p>}
            <div className="th-qrfoot" data-nocapture="">
              <span className={`th-tag ${awake === "on" ? "good" : "warn"}`}>{awake === "on" ? "화면 꺼짐 방지 켜짐" : awake === "unsupported" ? "이 기기는 화면 꺼짐 방지를 지원하지 않습니다 · 기기 설정에서 자동 잠금을 꺼 주세요" : "화면 꺼짐 방지 꺼짐 · 화면을 한 번 눌러 주세요"}</span>
              {canFull && <button className="th-btn sm" onClick={full}>전체 화면</button>}
            </div>
          </>
        )}
      </div>

      {th.can.staff ? (
        <div className="th-card th-printcard">
          <div className="th-cardhead">
            <h2>매장 고정 QR 카드 (인쇄용)</h2>
            <div className="th-actions th-noprint">
              <button className="th-btn sm" onClick={() => window.print()}>카드 인쇄</button>
              {th.mode === "live" && <button className="th-btn sm ghost" onClick={savePng}>QR 이미지 저장</button>}
              {th.mode === "live" && <button className="th-btn sm ghost danger" disabled={cardBusy} onClick={reissue}>재발급</button>}
            </div>
          </div>
          <div className="th-qrcardbody">
            <div className="th-qrcardhead"><span>테이블허브 출퇴근</span><b>{storeName(storeId)}</b></div>
            <canvas ref={cardCanvas} aria-label={`${storeName(storeId)} 고정 출근 QR`} />
            <p className="th-qrcarddesc">휴대폰 카메라로 QR을 찍고 <b>출근</b> · <b>퇴근</b> 버튼을 누르세요.</p>
            <p className="th-qrcardfoot">{card ? `발급 ${card.issuedAt.slice(0, 10)} · ${card.version}차${th.mode === "live" ? "" : " · 미리보기"}` : th.mode === "live" ? "발급 중…" : "체험 미리보기"}</p>
          </div>
          {cardErr && <p className="th-neg th-small" style={{ marginTop: 8 }}>{cardErr}</p>}
          <p className="th-small th-muted th-noprint" style={{ marginTop: 10 }}>
            {th.mode === "live"
              ? "이 카드를 매장 출입구·카운터에 붙여 두면 직원이 QR로 출퇴근을 찍을 수 있습니다. 고정 QR은 사진으로 찍을 수 있어 GPS 반경 안일 때만 「검증됨」으로 남고, 위치 확인이 안 되면 사유와 함께 「부분 검증」으로 기록됩니다. 카드를 잃어버렸거나 외부에 알려졌다면 재발급하세요(예전 카드 무효)."
              : "체험 미리보기입니다. 로그인한 매니저·대표·마스터만 이 매장 전용 고정 토큰이 들어간 실제 QR 카드를 발급·재발급할 수 있습니다."}
          </p>
        </div>
      ) : (
        <p className="th-small th-muted" style={{ marginTop: 10 }}>매장 고정 QR 카드 발급·재발급은 매니저 이상 권한에서 할 수 있습니다.</p>
      )}
    </div>
  );
}
