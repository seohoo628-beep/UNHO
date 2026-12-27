"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Nav from "@/components/Nav";
import LogoutButton from "@/components/LogoutButton";
import ThemeToggle from "@/components/ThemeToggle";
import BottomTabs from "@/components/BottomTabs";
import BrandSwitcher from "@/components/BrandSwitcher";
import Toaster from "@/components/Toaster";
import NotificationBell from "@/components/NotificationBell";
import RealtimeRefresh from "@/components/RealtimeRefresh";
import { isLightChromeRoute } from "@/lib/lightChrome";
// StartupBriefing(오늘의 브리핑 팝업)은 대표 요청으로 표시하지 않는다(2026-08).
// 브리핑 내용은 /briefing 페이지에서 그대로 볼 수 있다. 되살리려면 아래 마운트 복원.

export default function AppSidebar({
  pendingCount,
  isOwner,
  isCeo = false,
  isFinance = false,
  isGuest = false,
  userLabel,
  counts,
  folderOrder = [],
  folderGroups = {},
}: {
  pendingCount: number;
  isOwner: boolean;
  isCeo?: boolean;
  isFinance?: boolean;
  isGuest?: boolean;
  userLabel: string;
  counts?: Record<string, number>;
  folderOrder?: string[];
  folderGroups?: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  // 홈(/hub)·채널 매출(/channel-sales)은 테이블허브와 같은 라이트 상단바 + 브랜드 스위처를 쓴다.
  const onHome = isLightChromeRoute(pathname);

  // 페이지 이동 시 모바일 드로어 닫기.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // 드로어 열렸을 때 배경 스크롤 잠금.
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <>
      {/* 모바일 상단 바 — 홈에서는 브랜드 스위처가 「운호컴퍼니」 자리를 대신한다 */}
      <header className={`topbar${onHome ? " topbar-home" : ""}`}>
        <button
          className="hamburger"
          aria-label="메뉴 열기"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <span />
          <span />
          <span />
        </button>
        {onHome ? <BrandSwitcher variant="topbar" /> : <div className="topbar-brand">운호컴퍼니</div>}
        <div style={{ marginLeft: "auto" }}>
          <NotificationBell />
        </div>
      </header>

      {open && <div className="backdrop" onClick={() => setOpen(false)} />}

      <aside className={`sidebar${open ? " open" : ""}`}>
        <div className="brand" style={{ textAlign: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/unho-logo.svg" alt="(주)운호컴퍼니 UNHO COMPANY" style={{ display: "block", width: "100%", maxWidth: 240, margin: "4px auto 6px" }} />
          <small>운영 플랫폼</small>
        </div>
        <Nav pendingCount={pendingCount} isOwner={isOwner} isCeo={isCeo} isFinance={isFinance} isGuest={isGuest} counts={counts} folderOrder={folderOrder} folderGroups={folderGroups} />
        <div className="foot">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
            <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{userLabel}</span>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <NotificationBell />
              <ThemeToggle />
            </div>
          </div>
          <LogoutButton />
        </div>
      </aside>

      <BottomTabs pendingCount={pendingCount} isOwner={isOwner} isCeo={isCeo} isFinance={isFinance} isGuest={isGuest} />
      <Toaster />
      <RealtimeRefresh />
    </>
  );
}
