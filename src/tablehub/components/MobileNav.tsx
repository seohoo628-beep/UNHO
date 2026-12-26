"use client";

// 모바일(≤980px) 하단 4탭 + 가운데 원형 「사진 촬영(+)」 버튼, 그리고 나머지 화면으로 가는 「전체 메뉴」 시트.
// 하단 탭: 홈 · 장부 · [사진 촬영] · 매출분석 · 매장/직원. 나머지 메뉴(손익·예약·식자재·마감 등)는 상단 메뉴 버튼으로 연다.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV, navAllowed } from "../lib/nav";
import { useTh } from "../lib/store";
import { Modal } from "./ui";
import { openPhotoSheet } from "./PhotoSheet";

const svg = (d: React.ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);
export const MENU_ICON = svg(<><path d="M4 7h16M4 12h16M4 17h16" /></>);
const ICON = {
  home: svg(<><path d="M4 10.5 12 4l8 6.5" /><path d="M6 9.5V19a1 1 0 0 0 1 1h3.2v-5h3.6v5H17a1 1 0 0 0 1-1V9.5" /></>),
  ledger: svg(<><rect x="5" y="3.5" width="14" height="17" rx="2.5" /><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4" /></>),
  chart: svg(<><path d="M5 19V9.5M12 19V5M19 19v-6.5" /><path d="M3.5 19.5h17" /></>),
  store: svg(<><path d="M4 10h16l-1.2-5H5.2Z" /><path d="M5.5 10v9h13v-9" /><path d="M10 19v-5h4v5" /></>),
  plus: svg(<><path d="M12 5v14M5 12h14" /></>),
};

const isOn = (path: string, href: string) => (href === "/tablehub" ? path === href : path === href || path.startsWith(`${href}/`));

/** 하단 4탭 + 가운데 사진 촬영 버튼. */
export function MobileTabBar() {
  const path = usePathname();
  const th = useTh();
  // 매장/직원: 직원 명부·급여 권한이 있으면 직원 화면, 없으면 매장 설정으로 보낸다.
  const staffHref = th.can.staff ? "/tablehub/staff" : "/tablehub/settings";
  const staffOn = isOn(path, "/tablehub/staff") || (!th.can.staff && isOn(path, "/tablehub/settings"));
  const tabs = [
    { href: "/tablehub", label: "홈", icon: ICON.home, on: path === "/tablehub" },
    { href: "/tablehub/ledger", label: "장부", icon: ICON.ledger, on: isOn(path, "/tablehub/ledger") },
    null,
    { href: "/tablehub/analysis", label: "매출분석", icon: ICON.chart, on: isOn(path, "/tablehub/analysis") },
    { href: staffHref, label: "매장/직원", icon: ICON.store, on: staffOn },
  ] as const;
  return (
    <nav className="th-tabbar" aria-label="주요 메뉴">
      {tabs.map((t, i) => (t === null ? (
        <div className="th-tabfabslot" key="shot">
          <button type="button" className="th-tabfab" onClick={openPhotoSheet} aria-label="사진 촬영"><span className="th-tabfab-ico">{ICON.plus}</span></button>
          <span className="th-tabfab-lbl">사진 촬영</span>
        </div>
      ) : (
        <Link key={i} href={t.href} className={`th-tabitem${t.on ? " on" : ""}`} aria-current={t.on ? "page" : undefined}>{t.icon}<span>{t.label}</span></Link>
      )))}
    </nav>
  );
}

const GROUP_KO: Record<string, string> = { "WORKSPACE": "매출·장부", "TEAM & OPERATIONS": "매장·팀 운영", "GROWTH": "성장·설정" };

/** 상단 「메뉴」 버튼으로 여는 전체 메뉴 시트. 데스크톱 왼쪽 사이드바와 같은 목록이다. */
export function MobileMenuSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const th = useTh();
  const path = usePathname();
  if (!open) return null;
  const list = NAV.filter((n) => navAllowed(n, th.role, th.stores, th.can));
  const groups = [...new Set(list.map((n) => n.group))];
  return (
    <Modal title="전체 메뉴" onClose={onClose}>
      <div className="th-mmenu">
        {groups.map((g) => (
          <section key={g}>
            <h3 className="th-mmenu-h">{GROUP_KO[g] ?? g}</h3>
            <div className="th-mmenu-grid">
              {list.filter((n) => n.group === g).map((n) => (
                <Link key={n.href} href={n.href} onClick={onClose} className={`th-mmenu-item${isOn(path, n.href) ? " on" : ""}`}>
                  {n.href === "/tablehub" ? "홈" : n.label}
                  {n.href === "/tablehub/members" && th.pending > 0 && <span className="cnt">{th.pending}</span>}
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Modal>
  );
}
