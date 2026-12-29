"use client";

// 모바일(≤980px) 하단 4탭 + 가운데 원형 「사진 촬영(+)」 버튼, 그리고 나머지 화면으로 가는 「전체 메뉴」 시트.
// 하단 탭: 홈 · 마케팅 · [사진 촬영] · 매출분석 · 출퇴근. 매장 등록·관리와 직원·급여, 장부(대표 전용)를 포함한 나머지 메뉴는 상단 메뉴 버튼(≡)으로 연다.
// 2026-12-29 대표 지시로 하단 「장부」 탭을 「마케팅」(/tablehub/marketing/checklist, 모든 구성원)으로 바꿨다. 장부 페이지는 사이드바·전체 메뉴에 대표 전용으로 그대로 남는다.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { activeNavHref, NAV, mobileTabOn as isOn, navAllowed } from "../lib/nav";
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
  // 마케팅 — 확성기(megaphone). 모든 로그인 구성원(직원·매니저·대표·마스터)이 마케팅 체크리스트로 간다.
  mega: svg(<><path d="m3 11 15-6v14L3 13z" /><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" /></>),
  chart: svg(<><path d="M5 19V9.5M12 19V5M19 19v-6.5" /><path d="M3.5 19.5h17" /></>),
  // 출퇴근 — 시계에 체크(clock-check). 모든 권한(직원 포함)이 같은 출퇴근 체크 화면으로 갈 수 있다.
  punch: svg(<><path d="M12 6v6l4 2" /><path d="M22 12a10 10 0 1 0-11 9.95" /><path d="m22 16-5.5 5.5L14 19" /></>),
  plus: svg(<><path d="M12 5v14M5 12h14" /></>),
};

/** 하단 4탭 + 가운데 사진 촬영 버튼. 우측 끝 탭은 출퇴근(GPS·QR 출퇴근 체크 화면 /tablehub/attendance).
 * 2번째 「마케팅」 탭은 모든 로그인 구성원(직원·매니저·대표·마스터)에게 보이고 /tablehub/marketing/checklist 로 가며,
 * /tablehub/marketing 아래 경로(예: /tablehub/marketing)에서도 활성이다(2026-12-29 "하단 장부 마케팅으로 변경").
 * 매출분석 탭은 대표 권한(owner·master)만 보인다(2026-12-29 "테이블허브 장부는 대표 권한만 볼 수 있게").
 * 대표가 아니면 남는 탭(홈·마케팅·사진 촬영·출퇴근) 4칸을 고르게 펼쳐 보여 준다. */
export function MobileTabBar() {
  const path = usePathname();
  const th = useTh();
  const canLedger = th.can.ledger;
  const tabs: ({ href: string; label: string; icon: React.ReactNode; on: boolean } | null)[] = [
    { href: "/tablehub", label: "홈", icon: ICON.home, on: path === "/tablehub" },
    { href: "/tablehub/marketing/checklist", label: "마케팅", icon: ICON.mega, on: isOn(path, "/tablehub/marketing") },
    null,
    ...(canLedger ? [{ href: "/tablehub/analysis", label: "매출분석", icon: ICON.chart, on: isOn(path, "/tablehub/analysis") }] : []),
    { href: "/tablehub/attendance", label: "출퇴근", icon: ICON.punch, on: isOn(path, "/tablehub/attendance") },
  ];
  return (
    <nav className={`th-tabbar${tabs.length < 5 ? " th-tabbar-few" : ""}`} aria-label="주요 메뉴">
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
  const activeHref = activeNavHref(path, list);
  const groups = [...new Set(list.map((n) => n.group))];
  return (
    <Modal title="전체 메뉴" onClose={onClose}>
      <div className="th-mmenu">
        {groups.map((g) => (
          <section key={g}>
            <h3 className="th-mmenu-h">{GROUP_KO[g] ?? g}</h3>
            <div className="th-mmenu-grid">
              {list.filter((n) => n.group === g).map((n) => (
                <Link key={n.href} href={n.href} onClick={onClose} className={`th-mmenu-item${activeHref === n.href ? " on" : ""}`}>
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
