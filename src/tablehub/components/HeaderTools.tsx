"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTh } from "../lib/store";
import { addDays, detectAlerts } from "../lib/finance";
import { expiringSoon } from "../lib/inventory";
import { STORES } from "../lib/stores";
import type { CheckItem, Ingredient, Notice, Reservation, Tx } from "../lib/types";
import { thNoticeRead, thNotices, thResvResend, thPushInfo, thPushPrefs, thPushSubscribe, thPushUnsubscribe } from "../server/actions";
import { InstallApp } from "./InstallApp";
import { Modal } from "./ui";

const I = {
  share: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 15V3" /><path d="m7.5 7.5 4.5-4.5 4.5 4.5" /><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" /></svg>,
  bell: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z" /><path d="M10 20a2.2 2.2 0 0 0 4 0" /></svg>,
  moon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" /></svg>,
  sun: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2.5M12 19.5V22M4.2 4.2 6 6M18 18l1.8 1.8M2 12h2.5M19.5 12H22M4.2 19.8 6 18M18 6l1.8-1.8" /></svg>,
};

/** 가입 주소를 다른 사람에게 보낸다. 공유 창이 없는 브라우저에서는 주소를 복사한다. */
function ShareApp() {
  const th = useTh();
  async function share() {
    const url = `${location.origin}/tablehub/join`;
    const data = { title: "테이블허브", text: "테이블허브 — 매장 매출·예약·근태를 한곳에서. 아래 주소에서 가입해 주세요.", url };
    try {
      if (navigator.share) { await navigator.share(data); return; }
      await navigator.clipboard.writeText(url);
      th.toast("가입 주소를 복사했습니다. 메신저에 붙여 넣어 보내 주세요.");
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") th.toast(`가입 주소: ${url}`);
    }
  }
  return <button className="th-icon" onClick={share} title="앱 공유하기" aria-label="앱 공유하기">{I.share}</button>;
}

/** 다크·라이트 전환. 기기별로 기억한다. */
function ThemeToggle() {
  const [dark, setDark] = useState(true);
  useEffect(() => { setDark(document.querySelector(".th")?.getAttribute("data-theme") !== "light"); }, []);
  function toggle() {
    const next = !dark;
    setDark(next);
    document.querySelector(".th")?.setAttribute("data-theme", next ? "dark" : "light");
    try { localStorage.setItem("th-theme", next ? "dark" : "light"); } catch { /* 무시 */ }
  }
  return <button className="th-icon th-themetoggle" onClick={toggle} title={dark ? "밝은 화면으로" : "어두운 화면으로"} aria-label={dark ? "밝은 화면으로 바꾸기" : "어두운 화면으로 바꾸기"}>{dark ? I.sun : I.moon}</button>;
}

function b64(buf: ArrayBuffer | null) { return buf ? btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : ""; }
function keyBytes(key: string) {
  const s = atob((key + "=".repeat((4 - (key.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

/** 이 기기로 알림 받기(웹푸시). */
function PushSwitch() {
  const th = useTh();
  const [state, setState] = useState<"loading" | "off" | "on" | "unsupported" | "nokey" | "denied">("loading");
  const [busy, setBusy] = useState(false);
  const [prefs, setPrefs] = useState<{ resv: boolean; entry: boolean; punch: boolean } | null>(null);
  const [ep, setEp] = useState("");
  async function loadPrefs(endpoint: string) { setEp(endpoint); const r = await thPushPrefs(endpoint); if (r.ok) setPrefs(r.data); }
  async function setPref(k: "resv" | "entry" | "punch", v: boolean) {
    setPrefs((p) => (p ? { ...p, [k]: v } : p));
    const r = await thPushPrefs(ep, { [k]: v });
    if (!r.ok) th.toast(r.error, true);
  }
  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setState("unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const info = await thPushInfo();
      if (!info.ok || !info.data.key) return setState("nokey");
      const reg = await navigator.serviceWorker.getRegistration("/tablehub");
      const sub = await reg?.pushManager.getSubscription();
      setState(sub ? "on" : "off");
      if (sub) await loadPrefs(sub.endpoint);
    })().catch(() => setState("unsupported"));
  }, []);
  async function turnOn() {
    setBusy(true);
    try {
      const info = await thPushInfo();
      if (!info.ok || !info.data.key) return setState("nokey");
      if ((await Notification.requestPermission()) !== "granted") return setState(Notification.permission === "denied" ? "denied" : "off");
      const reg = (await navigator.serviceWorker.getRegistration("/tablehub")) ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/tablehub" }));
      await navigator.serviceWorker.ready.catch(() => undefined);
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(info.data.key) }));
      const res = await thPushSubscribe({ endpoint: sub.endpoint, p256dh: b64(sub.getKey("p256dh")), auth: b64(sub.getKey("auth")) });
      if (!res.ok) { await sub.unsubscribe().catch(() => undefined); return th.toast(res.error, true); }
      setState("on"); th.toast(res.data); await loadPrefs(sub.endpoint);
    } catch (e) { th.toast(`알림을 켜지 못했습니다: ${(e as Error).message}`, true); } finally { setBusy(false); }
  }
  async function turnOff() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/tablehub");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) { await thPushUnsubscribe(sub.endpoint); await sub.unsubscribe(); }
      setState("off"); th.toast("이 기기의 알림을 껐습니다.");
    } catch (e) { th.toast((e as Error).message, true); } finally { setBusy(false); }
  }
  const text: Record<typeof state, string> = {
    loading: "알림 상태를 확인하는 중입니다.",
    off: "켜 두면 앱을 닫아도 예약 접수와 가입 신청을 이 기기로 알려 드립니다.",
    on: "이 기기로 알림을 받는 중입니다. 받을 종류를 아래에서 고르세요. 가입 신청은 대표 기기로 항상 갑니다.",
    unsupported: "이 브라우저는 기기 알림을 지원하지 않습니다. 아이폰은 홈 화면에 앱으로 설치한 뒤 그 앱에서 켤 수 있습니다.",
    nokey: "서버에 알림 발송 키가 아직 없어 기기 알림을 켤 수 없습니다. 알림함은 그대로 쓸 수 있습니다.",
    denied: "이 브라우저에서 알림이 차단돼 있습니다. 브라우저 설정의 사이트 알림에서 허용으로 바꿔 주세요.",
  };
  return (
    <div className="th-pushbox">
      <div><div className="th-strong">이 기기로 알림 받기</div><div className="th-muted th-small">{th.mode !== "live" ? "로그인하면 켤 수 있습니다." : text[state]}</div></div>
      {th.mode === "live" && state === "off" && <button className="th-btn pri" disabled={busy} onClick={turnOn}>알림 켜기</button>}
      {th.mode === "live" && state === "on" && prefs && (
        <div className="th-prefs">
          <label><input type="checkbox" className="th-check" checked={prefs.resv} onChange={(e) => setPref("resv", e.target.checked)} />예약 접수</label>
          {th.can.staff && <label><input type="checkbox" className="th-check" checked={prefs.entry} onChange={(e) => setPref("entry", e.target.checked)} />직원 입력(장부·식자재 등)</label>}
          {th.can.staff && <label><input type="checkbox" className="th-check" checked={prefs.punch} onChange={(e) => setPref("punch", e.target.checked)} />출퇴근</label>}
        </div>
      )}
      {th.mode === "live" && state === "on" && <button className="th-btn" disabled={busy} onClick={turnOff}>알림 끄기</button>}
    </div>
  );
}

const when = (iso: string) => new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** 알림함. 오늘 확인할 것과 직원 입력 내역(매니저 이상)을 모아 보여 준다. */
function NotifyBell() {
  const th = useTh();
  const [open, setOpen] = useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);
  const inbox = th.mode === "live" && th.can.staff;

  // 새 알림 확인: 기본 30초. 실패하거나 응답이 3초를 넘으면 간격을 두 배씩 늘려 최대 5분까지 쉬고,
  // 정상으로 돌아오면 30초로 되돌린다. 탭이 보이지 않으면 멈췄다가 다시 보일 때 한 번 확인한다. 요청은 한 번에 하나만.
  const busy = useRef(false);
  const load = useCallback(async (): Promise<boolean> => {
    if (!inbox || document.hidden || busy.current) return true;
    busy.current = true;
    const t0 = Date.now();
    try {
      const res = await thNotices();
      if (res.ok) setNotices(res.data);
      return res.ok && Date.now() - t0 < 3000;
    } catch { return false; } finally { busy.current = false; }
  }, [inbox]);
  useEffect(() => {
    if (!inbox || !th.ready) return;
    let delay = 30000, timer: ReturnType<typeof setTimeout> | undefined, alive = true;
    const tick = async () => {
      const ok = await load();
      delay = ok ? 30000 : Math.min(delay * 2, 300000);
      if (alive && !document.hidden) timer = setTimeout(tick, delay);
    };
    const onVis = () => { clearTimeout(timer); if (!document.hidden) void tick(); };
    void tick();
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; clearTimeout(timer); document.removeEventListener("visibilitychange", onVis); };
  }, [inbox, th.ready, load]);

  const names = Object.fromEntries(STORES.map((s) => [s.id, s.name]));
  const today: { text: string; href: string; warn?: boolean }[] = [];
  if (th.ready) {
    if (th.pending > 0) today.push({ text: `가입 승인 대기 ${th.pending}명`, href: "/tablehub/members", warn: true });
    const resv = th.of<Reservation>("reservation").filter((r) => r.date === th.today && r.status === "확정");
    if (resv.length) today.push({ text: `오늘 예약 ${resv.length}건 · ${resv.reduce((a, r) => a + r.party, 0)}명`, href: "/tablehub/reservations" });
    const todo = th.of<CheckItem>("checkItem").filter((c) => c.date === th.today && !c.done).length;
    if (todo) today.push({ text: `오늘 할 일 ${todo}건 남음`, href: "/tablehub/checklist" });
    const ing = th.of<Ingredient>("ingredient");
    const low = ing.filter((i) => i.stock < i.safety);
    if (low.length) today.push({ text: `안전재고 미만 ${low.length}개 품목`, href: "/tablehub/inventory", warn: true });
    const exp = expiringSoon(ing, th.today);
    if (exp.length) today.push({ text: `소비기한 3일 이내 ${exp.length}개 품목`, href: "/tablehub/inventory", warn: true });
    for (const a of detectAlerts(th.all<Tx>("tx"), th.storeIds.map(th.settings), addDays(th.today, -1), names).slice(0, 4)) today.push({ text: a.text, href: "/tablehub", warn: true });
  }
  const unread = notices.filter((n) => !n.read).length;
  const count = unread + today.filter((t) => t.warn).length;

  async function resend(n: Notice) {
    if (!confirm("예약 접수 문자를 다시 보낼까요? 문자 비용이 발생합니다.")) return;
    const res = await thResvResend(n.id);
    if (!res.ok) return th.toast(res.error, true);
    setNotices((list) => list.map((x) => (x.id === n.id ? { ...x, sms: res.data } : x)));
    th.toast(res.data.status === "sent" ? "발송 서비스에 접수했습니다." : res.data.error ?? "보내지 못했습니다.", res.data.status !== "sent");
  }
  async function read(ids?: string[]) {
    setNotices((list) => list.map((n) => (!ids || ids.includes(n.id) ? { ...n, read: true } : n)));
    const res = await thNoticeRead(ids);
    if (!res.ok) th.toast(res.error, true);
  }

  return (
    <>
      <button className="th-icon" onClick={() => { setOpen(true); load(); }} title="알림" aria-label={`알림${count ? ` ${count}건` : ""}`}>
        {I.bell}{count > 0 && <span className="dot">{count > 99 ? "99+" : count}</span>}
      </button>
      {open && (
        <Modal title="알림함" onClose={() => setOpen(false)}>
          <h3 style={{ marginBottom: 8 }}>오늘 확인할 것</h3>
          <div className="th-notes">
            {today.length === 0 ? <div className="th-muted th-small">지금 확인할 항목이 없습니다.</div> : today.map((t, i) => (
              <Link key={i} href={t.href} className={`th-note${t.warn ? " warn" : ""}`} onClick={() => setOpen(false)}><span>{t.text}</span><span>보기</span></Link>
            ))}
          </div>
          {inbox && (
            <>
              <div className="th-cardhead" style={{ marginBottom: 8 }}>
                <div><h3>승인 요청 · 직원 입력</h3><div className="th-muted th-small">미확인 {unread}건 · 최근 100건 표시</div></div>
                <span className="th-actions"><button className="th-btn sm" disabled={!unread} onClick={() => read()}>모두 읽음</button><button className="th-btn sm" onClick={() => void load()}>새로고침</button></span>
              </div>
              <div className="th-notes">
                {notices.length === 0 ? <div className="th-muted th-small">아직 기록이 없습니다. 직원이 장부·예약·출퇴근을 입력하면 여기에 쌓입니다.</div> : notices.map((n) => (
                  <div key={n.id} className={`th-noticeitem${n.read ? " read" : ""}`}>
                    <div className="grow">
                      <div className="th-strong">{n.title}</div>
                      <div>{n.body}</div>
                      {n.sms && (
                        <div className="th-sms">
                          <div><span className={`th-tag ${n.sms.status === "sent" ? "good" : n.sms.status === "failed" ? "bad" : "warn"}`}>{n.sms.status === "sent" ? "문자 발송 접수" : n.sms.status === "failed" ? "문자 발송 실패" : "문자 미발송"}</span>{n.sms.to && <span className="th-muted th-small"> {n.sms.to}</span>}</div>
                          {n.sms.error && <div className={`th-smserr${n.sms.status === "failed" ? " bad" : ""}`}>{n.sms.error}</div>}
                          {n.sms.status !== "sent" && n.sms.resvId && <button className="th-btn sm" onClick={() => resend(n)}>문자 재발송</button>}
                        </div>
                      )}
                      <div className="th-muted th-small">{when(n.at)}{n.link && <> · <Link href={n.link} onClick={() => setOpen(false)} style={{ textDecoration: "underline" }}>바로 가기</Link></>}</div>
                    </div>
                    {!n.read && <button className="th-btn sm" onClick={() => read([n.id])}>확인</button>}
                  </div>
                ))}
              </div>
              <div className="th-muted th-small" style={{ marginBottom: 14 }}>앱을 열어 둔 동안 30초마다 새 알림을 확인합니다(화면을 내리면 멈추고, 응답이 느리면 간격을 늘립니다). 「문자 발송 접수」는 발송 서비스가 접수했다는 뜻이며 휴대폰 수신 완료와는 다릅니다.</div>
            </>
          )}
          <PushSwitch />
        </Modal>
      )}
    </>
  );
}

/** 상단 바 도구 묶음: 앱 설치 · 공유 · 알림 · 다크 모드. */
export function HeaderTools() {
  return (
    <span className="th-tools" data-nocapture="">
      <InstallApp compact />
      <ShareApp />
      <NotifyBell />
      <ThemeToggle />
    </span>
  );
}
