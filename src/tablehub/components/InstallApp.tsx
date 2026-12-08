"use client";

import { useEffect, useState } from "react";
import { Modal } from "./ui";

type InstallEvent = Event & { prompt: () => void; userChoice: Promise<unknown> };

/**
 * 「앱으로 설치」. 기본은 화면 맨 위 띠이고, compact 는 상단 바에 늘 남는 작은 버튼이다(띠를 닫아도 다시 설치할 수 있게).
 * 바로 설치를 지원하는 브라우저는 설치 창을 띄우고, 아니면 기기별 방법을 보여 준다. 이미 앱으로 열었으면 둘 다 숨긴다.
 */
export function InstallApp({ compact = false }: { compact?: boolean }) {
  const [ev, setEv] = useState<InstallEvent | null>(null);
  const [show, setShow] = useState(false);
  const [help, setHelp] = useState(false);
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/tablehub" }).catch(() => undefined);
    const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
    let closed = false;
    try { closed = localStorage.getItem("th-install-closed") === "1"; } catch { /* 무시 */ }
    setShow(!standalone && (compact || !closed));
    const onPrompt = (e: Event) => { e.preventDefault(); setEv(e as InstallEvent); };
    const onInstalled = () => { setEv(null); setShow(false); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, [compact]);
  if (!show) return null;
  async function install() {
    if (!ev) return setHelp(true);
    ev.prompt();
    await ev.userChoice.catch(() => undefined);
    setEv(null);
  }
  function close() { setShow(false); try { localStorage.setItem("th-install-closed", "1"); } catch { /* 무시 */ } }
  return (
    <>
    {compact ? <button className="th-btn sm th-install-btn" onClick={install} data-nocapture="">앱 설치</button> : (
    <div className="th-install" data-nocapture="">
      <span>홈 화면에 앱으로 설치</span>
      <span className="th-actions">
        <button className="th-btn sm" onClick={install}>앱으로 설치</button>
        <button className="th-btn sm ghost" onClick={close} aria-label="설치 안내 닫기">닫기</button>
      </span>
    </div>
    )}
      {help && (
        <Modal title="앱으로 설치하기" onClose={() => setHelp(false)}>
          <ul className="th-install-steps">
            <li><b>안드로이드(크롬)</b> 오른쪽 위 점 세 개 메뉴 → 「홈 화면에 추가」 또는 「앱 설치」</li>
            <li><b>삼성 인터넷</b> 아래쪽 줄 세 개 메뉴 → 「현재 페이지 추가」 → 「홈 화면」</li>
            <li><b>아이폰(사파리)</b> 아래쪽 공유 버튼(네모에 위쪽 화살표) → 「홈 화면에 추가」</li>
            <li><b>카카오톡에서 연 경우</b> 오른쪽 아래 메뉴에서 「다른 브라우저로 열기」를 누른 뒤 위 방법대로 설치합니다.</li>
          </ul>
        </Modal>
      )}
    </>
  );
}
