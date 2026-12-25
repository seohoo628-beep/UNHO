"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV as ALL_NAV } from "../lib/nav";
import { STORES } from "../lib/stores";
import { useTh } from "../lib/store";
import { ROLE_LABEL, type CheckItem } from "../lib/types";
import { thLogout } from "../server/actions";
import { InstallApp } from "./InstallApp";
import { HeaderTools } from "./HeaderTools";

/**
 * 옆으로 밀리는 줄(매장 탭·하단 메뉴 등)에 「더 있음」 흐림을 표시하고, 선택된 항목을 가운데로 가져온다.
 * 흐림은 data-more="l|r|lr" 로 CSS가 그린다. 하단 메뉴는 감싼 상자에 표시한다.
 */
function useScrollHints(key: string) {
  useEffect(() => {
    const SEL = ".th-seg, .th-mnav";
    const mark = (el: HTMLElement) => {
      const max = el.scrollWidth - el.clientWidth;
      const v = (max > 2 && el.scrollLeft > 2 ? "l" : "") + (max > 2 && el.scrollLeft < max - 2 ? "r" : "");
      const t = el.classList.contains("th-mnav") ? el.parentElement : el;
      if (t && t.dataset.more !== v) t.dataset.more = v;
    };
    const center = (el: HTMLElement) => {
      const a = el.querySelector<HTMLElement>("a.on, button.on");
      if (!a || el.scrollWidth <= el.clientWidth) return;
      const pr = el.getBoundingClientRect(), ar = a.getBoundingClientRect();
      if (ar.left >= pr.left && ar.right <= pr.right) return;
      el.scrollLeft += ar.left - pr.left - (pr.width - ar.width) / 2;
    };
    const all = () => document.querySelectorAll<HTMLElement>(SEL).forEach(mark);
    const id = requestAnimationFrame(() => { document.querySelectorAll<HTMLElement>(".th-mnav, .th-top .th-seg").forEach(center); all(); });
    const onScroll = (e: Event) => { const el = e.target; if (el instanceof HTMLElement && el.matches(SEL)) mark(el); };
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", all);
    return () => { cancelAnimationFrame(id); document.removeEventListener("scroll", onScroll, true); window.removeEventListener("resize", all); };
  }, [key]);
}

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const th = useTh();
  const on = (href: string) => (href === "/tablehub" ? path === href : path.startsWith(href));
  const todo = th.of<CheckItem>("checkItem").filter((c) => c.date === th.today && !c.done).length;
  const NAV = ALL_NAV.filter((n) => !n.need || th.can[n.need]);
  const groups = [...new Set(NAV.map((n) => n.group))];
  useScrollHints(`${path}|${th.ready}|${th.stores.join()}|${th.scope}`);
  return (
    <div className="th-shell">
      <aside className="th-side">
        <div className="th-brand"><b>TABLEHUB</b><span>F&amp;B OPERATIONS</span></div>
        <nav className="th-nav">
          {groups.map((g) => (
            <div key={g}>
              <div className="th-navgroup">{g}</div>
              {NAV.filter((n) => n.group === g).map((n) => (
                <Link key={n.href} href={n.href} className={on(n.href) ? "on" : ""}>
                  {n.label}
                  {n.href === "/tablehub/checklist" && todo > 0 && <span className="cnt">{todo}</span>}
                  {n.href === "/tablehub/members" && th.pending > 0 && <span className="cnt">{th.pending}</span>}
                </Link>
              ))}
            </div>
          ))}
        </nav>
      </aside>
      <div className="th-main">
        <InstallApp />
        <header className="th-top">
          <div className="th-seg" role="tablist" aria-label="매장 선택">
            {th.stores.length > 1 && <button className={th.scope === "all" ? "on" : ""} onClick={() => th.setScope("all")}>{th.stores.length === STORES.length ? "전체 매장" : "내 매장 전체"}</button>}
            {STORES.filter((s) => th.stores.includes(s.id)).map((s) => <button key={s.id} className={th.scope === s.id || th.stores.length === 1 ? "on" : ""} onClick={() => th.setScope(s.id)}><i className={`th-sdot sc-${s.id}`} />{s.name}</button>)}
          </div>
          <div className="who">
            {th.today && <span className="th-date">{th.today.replace(/-/g, ".")}</span>}
            <HeaderTools />
            {th.ready && (th.mode === "live"
              ? <><Link href="/tablehub/join" className="th-tag dark" title="내 계정·비밀번호 변경">{ROLE_LABEL[th.role]} · {th.userName}</Link>{th.member && <button className="th-btn sm ghost" onClick={async () => { await thLogout(); location.href = "/tablehub/join"; }}>로그아웃</button>}</>
              : <Link className="th-btn sm pri" href="/tablehub/join">로그인·가입</Link>)}
          </div>
        </header>
        <main className="th-content">
          {th.ready && th.mode === "demo" && (
            <div className="th-banner"><b>체험 모드</b> <span className="long">예시 데이터입니다. 실제 매장 현황이 아니며, 입력한 내용은 새로고침하면 사라집니다. <Link href="/tablehub/join" style={{ textDecoration: "underline" }}>가입 후 대표 승인</Link>을 받으면 실제 데이터로 저장됩니다.</span><span className="short">예시 데이터 · 저장되지 않습니다 <Link href="/tablehub/join" style={{ textDecoration: "underline" }}>가입하기</Link></span></div>
          )}
          {th.ready && th.mode === "live" && !th.dbReady && (
            <div className="th-banner bad"><b>저장소 준비 필요</b> 데이터베이스에 테이블허브 테이블이 아직 없습니다. 운영 플랫폼 설정의 DB 설정에서 0113 마이그레이션을 실행해 주세요. 그 전에는 저장되지 않습니다.</div>
          )}
          {th.ready ? children : <div className="th-empty">불러오는 중입니다…</div>}
        </main>
      </div>
      <div className="th-mnavw">
        <nav className="th-mnav" aria-label="메뉴">
          {NAV.map((n) => <Link key={n.href} href={n.href} className={on(n.href) ? "on" : ""}>{n.short ?? n.label}</Link>)}
        </nav>
      </div>
    </div>
  );
}
