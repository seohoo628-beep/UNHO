"use client";

import { useEffect, useState } from "react";
import { Modal } from "./ui";

type InstallEvent = Event & { prompt: () => void; userChoice: Promise<unknown> };

/**
 * 「앱으로 설치」. 기본은 화면 맨 위 띠이고, compact 는 상단 바에 늘 남는 작은 버튼이다(띠를 닫아도 다시 설치할 수 있게).
 * 바로 설치를 지원하는 브라우저는 설치 창을 띄우고, 아니면 기기별 방법을 보여 준다.
 * 앱 화면(주소창 없는 창)에서는 띠만 숨기고 버튼은 남긴다: 회사 앱 안에서 연 경우 테이블허브가 따로 설치되지 않았을 수 있어서다.
 */
export function InstallApp({ compact = false }: { compact?: boolean }) {
  const [ev, setEv] = useState<InstallEvent | null>(null);
  const [show, setShow] = useState(false);
  const [help, setHelp] = useState(false);
  const [inApp, setInApp] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/tablehub" }).catch(() => undefined);
    const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
    let closed = false;
    try { closed = localStorage.getItem("th-install-closed") === "1"; } catch { /* 무시 */ }
    setInApp(standalone);
    setShow(compact || (!standalone && !closed));
    const onPrompt = (e: Event) => { e.preventDefault(); setEv(e as InstallEvent); };
    const onInstalled = () => { setEv(null); if (!compact) setShow(false); };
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
  const url = typeof window === "undefined" ? "" : `${window.location.origin}/tablehub`;
  const android = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); } catch { window.prompt("주소를 복사하세요", url); }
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
          {inApp && (
            <div className="th-install-inapp">
              <p>지금 앱 화면으로 열려 있습니다. 홈 화면에 <b>테이블허브</b> 아이콘이 따로 없다면, 아래 주소를 브라우저에서 열어 설치합니다.</p>
              <p className="th-actions">
                <button className="th-btn sm" onClick={copy}>{copied ? "복사했습니다" : "주소 복사"}</button>
                {android && <a className="th-btn sm ghost" href={`intent://${window.location.host}/tablehub#Intent;scheme=https;package=com.android.chrome;end`}>크롬에서 열기</a>}
              </p>
            </div>
          )}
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
