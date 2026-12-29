import { canOf, type Can, type Role } from "./types";
import { hqBoardAccess } from "./hqBoard";

export interface NavItem { href: string; label: string; group: string; short?: string; need?: keyof Can; /** 프랜차이즈 본사·다점포 대표(마스터 포함) 전용 화면 */ hq?: boolean }
export const NAV: NavItem[] = [
  { href: "/tablehub", label: "통합 대시보드", short: "대시보드", group: "WORKSPACE" },
  { href: "/tablehub/hq", label: "전 매장 신호등·랭킹", short: "본사 보드", group: "WORKSPACE", hq: true },
  { href: "/tablehub/ledger", label: "돈 들어온 것·나간 것", short: "장부", group: "WORKSPACE", need: "ledger" },
  { href: "/tablehub/pnl", label: "손익·고정비", short: "손익", group: "WORKSPACE", need: "ledger" },
  { href: "/tablehub/analysis", label: "매출 분석", short: "분석", group: "WORKSPACE", need: "ledger" },
  { href: "/tablehub/delivery", label: "배달 정산", short: "배달정산", group: "WORKSPACE", need: "staff" },
  { href: "/tablehub/reservations", label: "예약·고객", short: "예약", group: "WORKSPACE" },
  { href: "/tablehub/inventory", label: "식자재·원가", short: "식자재", group: "WORKSPACE" },
  { href: "/tablehub/closing", label: "오늘 마감", short: "마감", group: "TEAM & OPERATIONS" },
  { href: "/tablehub/schedule", label: "근무 스케줄", short: "스케줄", group: "TEAM & OPERATIONS" },
  { href: "/tablehub/attendance", label: "현장 근태", short: "근태", group: "TEAM & OPERATIONS" },
  { href: "/tablehub/compliance", label: "서류 만료 관리", short: "서류", group: "TEAM & OPERATIONS", need: "staff" },
  { href: "/tablehub/stores", label: "매장 등록·관리", short: "매장", group: "TEAM & OPERATIONS", need: "settings" },
  { href: "/tablehub/staff", label: "직원·급여", short: "직원", group: "TEAM & OPERATIONS", need: "staff" },
  { href: "/tablehub/members", label: "가입 승인·권한", short: "승인", group: "TEAM & OPERATIONS", need: "members" },
  { href: "/tablehub/checklist", label: "업무 체크리스트", short: "체크", group: "TEAM & OPERATIONS" },
  { href: "/tablehub/marketing", label: "마케팅·리뷰", short: "마케팅", group: "GROWTH" },
  { href: "/tablehub/marketing/checklist", label: "마케팅 체크리스트", short: "채널체크", group: "GROWTH" },
  { href: "/tablehub/channels", label: "채널 허브", short: "채널", group: "GROWTH" },
  { href: "/tablehub/billing", label: "구독·결제", short: "구독", group: "GROWTH" },
  { href: "/tablehub/settings", label: "설정·알림", short: "설정", group: "GROWTH" },
  { href: "/tablehub/guide", label: "이용 가이드", short: "가이드", group: "GROWTH" },
];

/** 플랫폼 대표(테이블허브 role "master" = 플랫폼 로그인 role "owner")인지. 기존 권한표(canOf)의 마스터 기준을 그대로 쓴다. */
export function isTablehubMaster(role: Role | string | null | undefined): boolean {
  return canOf((role || "guest") as Role).members;
}

/** 메뉴 한 줄을 이 계정에 보여 줄지. 권한(need)과 본사 보드(hq: master·매장 2곳 이상 대표만)를 함께 본다. */
export function navAllowed(n: NavItem, role: Role | string | null | undefined, stores: readonly string[] | null | undefined, can: Can): boolean {
  if (n.need && !can[n.need]) return false;
  if (n.hq && !hqBoardAccess(role, stores).allowed) return false;
  return true;
}

/**
 * 지금 경로가 속한 사이드바·전체 메뉴 항목 하나(가장 긴 경로 우선).
 * 중첩 경로(/tablehub/marketing/checklist)에서 부모 메뉴(/tablehub/marketing)까지 함께 켜지지 않게 한다.
 */
export function activeNavHref(path: string, items: readonly NavItem[] = NAV): string | null {
  const hit = items
    .filter((n) => (n.href === "/tablehub" ? path === n.href : path === n.href || path.startsWith(`${n.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return hit ? hit.href : null;
}

/**
 * 모바일 하단 탭(홈 · 장부 · [사진 촬영] · 매출분석 · 출퇴근)의 활성 판정.
 * 2026-12-28 대표 지시로 우측 끝 「매장/직원」 탭을 「출퇴근」(/tablehub/attendance)으로 교체했다.
 * 매장 등록·관리와 직원·급여는 상단 메뉴(≡)의 전체 메뉴 시트(NAV)에서 그대로 연다.
 * 홈은 정확히 /tablehub일 때만, 나머지는 자기 경로와 그 하위 경로(예: /tablehub/attendance/qr)까지 활성이다.
 */
export function mobileTabOn(path: string, href: string): boolean {
  return href === "/tablehub" ? path === href : path === href || path.startsWith(`${href}/`);
}

/**
 * 「운호컴퍼니」 운영 플랫폼 홈(/hub)으로 돌아가는 바로가기.
 * 대표(마스터) 계정에만 보여 준다. 매장 대표·매니저·직원·게스트에서는 null이라 화면과 DOM에 /hub 링크가 생기지 않는다.
 */
export function unhoHubLink(role: Role | string | null | undefined): { href: "/hub"; label: "운호컴퍼니" } | null {
  return isTablehubMaster(role) ? { href: "/hub", label: "운호컴퍼니" } : null;
}
