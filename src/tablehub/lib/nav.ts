import type { Can } from "./types";

export interface NavItem { href: string; label: string; group: string; short?: string; need?: keyof Can }
export const NAV: NavItem[] = [
  { href: "/tablehub", label: "통합 대시보드", short: "대시보드", group: "WORKSPACE" },
  { href: "/tablehub/ledger", label: "돈 들어온 것·나간 것", short: "장부", group: "WORKSPACE" },
  { href: "/tablehub/pnl", label: "손익·고정비", short: "손익", group: "WORKSPACE" },
  { href: "/tablehub/analysis", label: "매출 분석", short: "분석", group: "WORKSPACE" },
  { href: "/tablehub/reservations", label: "예약·고객", short: "예약", group: "WORKSPACE" },
  { href: "/tablehub/inventory", label: "식자재·원가", short: "식자재", group: "WORKSPACE" },
  { href: "/tablehub/closing", label: "오늘 마감", short: "마감", group: "TEAM & OPERATIONS" },
  { href: "/tablehub/schedule", label: "근무 스케줄", short: "스케줄", group: "TEAM & OPERATIONS" },
  { href: "/tablehub/attendance", label: "현장 근태", short: "근태", group: "TEAM & OPERATIONS" },
  { href: "/tablehub/staff", label: "직원·급여", short: "직원", group: "TEAM & OPERATIONS", need: "staff" },
  { href: "/tablehub/members", label: "가입 승인·권한", short: "승인", group: "TEAM & OPERATIONS", need: "members" },
  { href: "/tablehub/checklist", label: "업무 체크리스트", short: "체크", group: "TEAM & OPERATIONS" },
  { href: "/tablehub/marketing", label: "마케팅·리뷰", short: "마케팅", group: "GROWTH" },
  { href: "/tablehub/channels", label: "채널 허브", short: "채널", group: "GROWTH" },
  { href: "/tablehub/settings", label: "설정·알림", short: "설정", group: "GROWTH" },
  { href: "/tablehub/guide", label: "이용 가이드", short: "가이드", group: "GROWTH" },
];
