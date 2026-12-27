"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { FOLDER_GROUPS, ARCHIVE_GROUP } from "@/lib/folders";
import { bottomTabColumns, visibleBottomTabs } from "@/lib/bottomTabs";
import { isLightChromeRoute, hidesFabOnMobile } from "@/lib/lightChrome";

// 하단 탭 아이콘 — 이모지 대신 테이블허브와 같은 24px 라인 SVG(1.8px). 라우팅·라벨은 그대로다.
const iconSvg = (children: React.ReactNode) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: "block" }}>
    {children}
  </svg>
);
const TAB_ICON: Record<string, React.ReactNode> = {
  "/hub": iconSvg(<><path d="M4 10.5 12 4l8 6.5" /><path d="M6 9.5V19a1 1 0 0 0 1 1h3.2v-5h3.6v5H17a1 1 0 0 0 1-1V9.5" /></>),
  "/ceo-todos": iconSvg(<><rect x="4" y="4" width="16" height="16" rx="3" /><path d="m8 12 2.6 2.6L16 9.2" /></>),
  "/situation": iconSvg(<><path d="M3.5 12h4l2.5-6 4 12 2.5-6h4" /></>),
  "/meetings": iconSvg(<><path d="M6 3.5h9l4 4V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z" /><path d="M15 3.5v4h4M8.5 11h7M8.5 14.5h7M8.5 18h4" /></>),
  "/todos": iconSvg(<><path d="M9 6h11M9 12h11M9 18h11" /><path d="m3.5 6 1.4 1.4L7.5 4.8M3.5 12l1.4 1.4 2.6-2.6M3.5 18l1.4 1.4 2.6-2.6" /></>),
  "/sales": iconSvg(<><path d="M5 19V9.5M12 19V5M19 19v-6.5" /><path d="M3.5 19.5h17" /></>),
  "/tablehub": iconSvg(<><path d="M4 10h16l-1.2-5H5.2Z" /><path d="M5.5 10v9h13v-9" /><path d="M10 19v-5h4v5" /></>),
  "/thai-content": iconSvg(<><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.4 3.8 5.2 3.8 8.5s-1.3 6.1-3.8 8.5c-2.5-2.4-3.8-5.2-3.8-8.5s1.3-6.1 3.8-8.5Z" /></>),
  "/payables": iconSvg(<><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="M3 10h18M7 15h4" /></>),
  "/partner": iconSvg(<><circle cx="9" cy="8" r="3" /><path d="M3.5 19.5c0-3 2.5-5 5.5-5s5.5 2 5.5 5" /><circle cx="17" cy="9" r="2.4" /><path d="M15.5 14.8c2.7.2 5 1.8 5 4.7" /></>),
  "/assets": iconSvg(<><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><circle cx="9" cy="10" r="1.6" /><path d="m4.5 17 4.7-4.4 3.3 3 2.6-2.2 4.4 3.8" /></>),
};
const MORE_ICON = iconSvg(<><path d="M4 7h16M4 12h16M4 17h16" /></>);

// 모바일 하단 고정 탭바. CEO 탭은 최운호 본인 계정만, 게스트는 협업·자료만.
// '더보기'로 전체 폴더 시트를 열어 모든 메뉴(브리핑 포함)에 접근한다.
export default function BottomTabs({ pendingCount, isOwner, isCeo = false, isFinance = false, isGuest = false }: { pendingCount: number; isOwner: boolean; isCeo?: boolean; isFinance?: boolean; isGuest?: boolean }) {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);
  const onHome = isLightChromeRoute(pathname);
  // 모바일에서 우하단 AI 플로팅 버튼을 숨기는 화면(CEO 투두·상황판·영업현황)은 「더보기」 안에서 AI 어시스턴트를 연다.
  const aiInMore = hidesFabOnMobile(pathname);
  const tabs = visibleBottomTabs({ isOwner, isCeo, isFinance, isGuest });

  // 시트에 노출할 전체 폴더(역할 필터는 홈과 동일 규칙).
  const groups = isGuest
    ? []
    : FOLDER_GROUPS.map((g) => ({
        title: g.title,
        items: g.items.filter((it) => (!it.owner || isOwner) && (!it.ceo || isCeo) && (!it.finance || isFinance)),
      })).filter((g) => g.items.length > 0);

  const cols = bottomTabColumns(tabs, isGuest);

  return (
    <>
      <nav className={`tabbar${cols >= 8 ? " dense" : ""}${onHome ? " tabbar-home" : ""}`} aria-label="빠른 이동" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
        {tabs.map((t) => {
          const on = pathname === t.href || pathname.startsWith(t.href + "/");
          const badge = t.badge === "approvals" ? pendingCount : 0;
          return (
            <Link key={t.href} href={t.href} className={on ? "on" : ""} onClick={() => setMoreOpen(false)}>
              <span className="ico">{TAB_ICON[t.href] ?? t.ico}</span>
              <span>{t.label}</span>
              {badge > 0 && <span className="tabbadge">{badge > 99 ? "99+" : badge}</span>}
            </Link>
          );
        })}
        {!isGuest && (
          <button type="button" className={moreOpen ? "on" : ""} onClick={() => setMoreOpen((v) => !v)} aria-expanded={moreOpen} aria-label="더보기">
            <span className="ico">{MORE_ICON}</span>
            <span>더보기</span>
          </button>
        )}
      </nav>

      {moreOpen && !isGuest && (
        <div
          onClick={() => setMoreOpen(false)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 1900, display: "flex", alignItems: "flex-end" }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`card${onHome ? " tabbar-sheet-light" : ""}`}
            style={{ width: "100%", maxHeight: "78vh", overflowY: "auto", borderRadius: "18px 18px 0 0", padding: "16px 16px 88px" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <div style={{ fontWeight: 800, fontSize: 16 }}>전체 메뉴</div>
              <button className="btn sm" onClick={() => setMoreOpen(false)}>닫기</button>
            </div>
            {aiInMore && (
              <button
                type="button"
                className="btn"
                style={{ width: "100%", marginBottom: 12, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
                onClick={() => {
                  setMoreOpen(false);
                  window.dispatchEvent(new Event("unho:ai-open"));
                }}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11.5a6.5 6.5 0 0 1-6.5 6.5H9l-4 2.5V15a6.5 6.5 0 0 1 6.5-6.5h2A6.5 6.5 0 0 1 20 11.5Z" /><path d="M9 11h6M9 14h4" /></svg>
                AI 어시스턴트
              </button>
            )}
            {groups.map((g) => (
              <details key={g.title} open={g.title !== ARCHIVE_GROUP} style={{ marginBottom: 14 }}>
                <summary className="muted" style={{ fontSize: 12, fontWeight: 700, marginBottom: 6, cursor: "pointer", listStyle: g.title === ARCHIVE_GROUP ? undefined : "none" }}>{g.title}{g.title === ARCHIVE_GROUP ? ` (${g.items.length})` : ""}</summary>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 8 }}>
                  {g.items.map((it) => {
                    const on = pathname === it.href || pathname.startsWith(it.href + "/");
                    return (
                      <Link
                        key={it.href}
                        href={it.href}
                        target={it.newTab ? "_blank" : undefined}
                        rel={it.newTab ? "noreferrer" : undefined}
                        onClick={() => setMoreOpen(false)}
                        className="card"
                        style={{ padding: "11px 12px", fontSize: 13.5, fontWeight: 600, textDecoration: "none", border: on ? "1.5px solid var(--accent, #6366f1)" : undefined }}
                      >
                        {it.label}
                      </Link>
                    );
                  })}
                </div>
              </details>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
