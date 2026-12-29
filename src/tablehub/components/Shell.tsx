"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { activeNavHref, NAV as ALL_NAV, navAllowed } from "../lib/nav";
import { STORES, invitePath, storeTabs } from "../lib/stores";
import { useTh } from "../lib/store";
import { ROLE_LABEL, type CheckItem } from "../lib/types";
import { thLogout } from "../server/actions";
import { InstallApp } from "./InstallApp";
import { HeaderTools } from "./HeaderTools";
import { MENU_ICON, MobileMenuSheet, MobileTabBar } from "./MobileNav";
import { PhotoSheetHost } from "./PhotoSheet";
import { StorePicker } from "./StorePicker";
import { ReceiptProfitToastHost } from "./ReceiptProfitToast";
import { UnhoHubChip } from "./UnhoHubChip";

/**
 * 옆으로 밀리는 줄(매장 탭·하단 메뉴 등)에 「더 있음」 흐림을 표시하고, 선택된 항목을 가운데로 가져온다.
 * 흐림은 data-more="l|r|lr" 로 CSS가 그린다. 하단 메뉴는 감싼 상자에 표시한다.
 */
function useScrollHints(key: string) {
  useEffect(() => {
    const SEL = ".th-seg";
    const mark = (el: HTMLElement) => {
      const max = el.scrollWidth - el.clientWidth;
      const v = (max > 2 && el.scrollLeft > 2 ? "l" : "") + (max > 2 && el.scrollLeft < max - 2 ? "r" : "");
      if (el.dataset.more !== v) el.dataset.more = v;
    };
    const center = (el: HTMLElement) => {
      const a = el.querySelector<HTMLElement>("a.on, button.on");
      if (!a || el.scrollWidth <= el.clientWidth) return;
      const pr = el.getBoundingClientRect(), ar = a.getBoundingClientRect();
      if (ar.left >= pr.left && ar.right <= pr.right) return;
      el.scrollLeft += ar.left - pr.left - (pr.width - ar.width) / 2;
    };
    const all = () => document.querySelectorAll<HTMLElement>(SEL).forEach(mark);
    const id = requestAnimationFrame(() => { document.querySelectorAll<HTMLElement>(".th-top .th-seg").forEach(center); all(); });
    const onScroll = (e: Event) => { const el = e.target; if (el instanceof HTMLElement && el.matches(SEL)) mark(el); };
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", all);
    return () => { cancelAnimationFrame(id); document.removeEventListener("scroll", onScroll, true); window.removeEventListener("resize", all); };
  }, [key]);
}

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const th = useTh();
  const todo = th.of<CheckItem>("checkItem").filter((c) => c.date === th.today && !c.done).length;
  const NAV = ALL_NAV.filter((n) => navAllowed(n, th.role, th.stores, th.can));
  // 중첩 경로(/tablehub/marketing/checklist)에서는 가장 긴 메뉴 하나만 켠다.
  const activeHref = activeNavHref(path, NAV);
  const on = (href: string) => href === activeHref;
  const groups = [...new Set(NAV.map((n) => n.group))];
  // 매장별 초대 링크로 들어온 체험(로그인 전) 화면은 그 매장 하나만 쓴다.
  const invite = th.mode === "demo" && th.stores.length === 1 ? th.stores[0] : null;
  const joinHref = invite ? invitePath(invite) : "/tablehub/join";
  // 로그인 전에 매장 맥락(초대 링크)도, 로그인도 없으면 매장명을 하나도 보여 주지 않고 안내만 띄운다.
  const onJoin = path.startsWith("/tablehub/join");
  // 매장 등록(/tablehub/stores)은 매장이 하나도 없는 처음 방문자도 열 수 있는 시작 화면이다.
  // 구독·결제(/tablehub/billing)는 로그인 전에도 요금제·법무 안내를 볼 수 있어야 해서(공개 상품 페이지) 막지 않는다.
  const onStores = path.startsWith("/tablehub/stores");
  const onBilling = path.startsWith("/tablehub/billing");
  // 본사 보드(/tablehub/hq)도 로그인 전에는 자체 안내 카드를 보여 준다(중립 카드로 가리지 않는다).
  const onHq = path.startsWith("/tablehub/hq");
  const neutral = th.ready && th.mode === "demo" && th.stores.length === 0 && !onJoin && !onStores && !onBilling && !onHq;
  // 상단 매장 바: 마스터(플랫폼 대표)만 전체 매장 + 4개 매장 전환. 그 외 계정은 배정된 매장만 보인다.
  const tabs = storeTabs(th.role, th.stores);
  const myStores = STORES.filter((s) => tabs.stores.includes(s.id));
  const [menuOpen, setMenuOpen] = useState(false);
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
          <Link href="/tablehub" className="th-mbrand" aria-label="테이블허브 홈">테이블허브</Link>
          {/* 대표(마스터)에게만: 운호컴퍼니 운영 플랫폼(/hub)으로 돌아가는 칩. 다른 역할에는 그리지 않는다. */}
          <UnhoHubChip role={th.role} />
          {/* 상단 매장 선택: 가로 스크롤 칩 대신 검색 가능한 컴팩트 드롭다운(모바일은 바텀시트). */}
          {th.ready && <StorePicker myStores={myStores} canSwitch={tabs.canSwitch} allLabel={tabs.allLabel} scope={th.scope} onSelect={th.setScope} />}
          <div className="who">
            {th.today && <span className="th-date">{th.today.replace(/-/g, ".")}</span>}
            <button type="button" className="th-icon th-mmenubtn" onClick={() => setMenuOpen(true)} aria-label="전체 메뉴" title="전체 메뉴">{MENU_ICON}</button>
            <HeaderTools />
            {th.ready && (th.mode === "live"
              ? <><Link href="/tablehub/join" className="th-tag dark" title="내 계정·비밀번호 변경">{ROLE_LABEL[th.role]} · {th.userName}</Link>{th.member && <button className="th-btn sm ghost" onClick={async () => { await thLogout(); location.href = "/tablehub/join"; }}>로그아웃</button>}</>
              : <Link className="th-btn sm pri" href={joinHref}>로그인·가입</Link>)}
          </div>
        </header>
        <main className="th-content">
          {th.ready && th.mode === "demo" && !neutral && (
            <div className="th-banner"><b>체험 모드</b> <span className="long">예시 데이터입니다. 실제 매장 현황이 아니며, 입력한 내용은 새로고침하면 사라집니다. <Link href={joinHref} style={{ textDecoration: "underline" }}>가입 후 대표 승인</Link>을 받으면 실제 데이터로 저장됩니다.</span><span className="short">예시 데이터 · 저장되지 않습니다 <Link href={joinHref} style={{ textDecoration: "underline" }}>가입하기</Link></span></div>
          )}
          {th.ready && th.mode === "live" && !th.dbReady && (
            <div className="th-banner bad"><b>저장소 준비 필요</b> 데이터베이스에 테이블허브 테이블이 아직 없습니다. 운영 플랫폼 설정의 DB 설정에서 0113 마이그레이션을 실행해 주세요. 그 전에는 저장되지 않습니다.</div>
          )}
          {neutral
            ? (
              <div className="th-card">
                <h2>매장 초대 링크로 들어와 주세요</h2>
                <p className="th-muted" style={{ marginTop: 8 }}>테이블허브는 매장별 초대 링크로 가입·이용합니다. 매장에서 받은 링크로 접속하거나 로그인해 주세요.</p>
                <div className="th-actions" style={{ marginTop: 14 }}><Link className="th-btn pri" href="/tablehub/join">로그인</Link></div>
              </div>
            )
            : (th.ready ? children : <div className="th-empty">불러오는 중입니다…</div>)}
        </main>
      </div>
      <MobileTabBar />
      <MobileMenuSheet open={menuOpen} onClose={() => setMenuOpen(false)} />
      <PhotoSheetHost />
      <ReceiptProfitToastHost />
    </div>
  );
}
