"use client";

import { useEffect, useState } from "react";

type InstallEvent = Event & { prompt: () => void; userChoice: Promise<unknown> };

/** 설치 가능한 브라우저(안드로이드 크롬 등)에서만 보이는 「앱 설치」 버튼. 아이폰은 이용 가이드의 안내를 따른다. */
export function InstallApp() {
  const [ev, setEv] = useState<InstallEvent | null>(null);
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/tablehub" }).catch(() => undefined);
    const onPrompt = (e: Event) => { e.preventDefault(); setEv(e as InstallEvent); };
    const onInstalled = () => setEv(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);
  if (!ev) return null;
  return <button className="th-btn sm" onClick={async () => { ev.prompt(); await ev.userChoice.catch(() => undefined); setEv(null); }}>앱 설치</button>;
}
