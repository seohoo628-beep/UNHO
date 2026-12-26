// 모바일 하단 고정 탭바 구성 — 화면(src/components/BottomTabs.tsx)과 테스트가 함께 쓴다.
// 대표: 홈 · CEO 투두 · 상황판 · 영업현황 · 테이블허브 5개로 고정하고
// 나머지(명함·업무투두·태국·계산서·계약서)는 '더보기'로 연다.

export type BottomTab = {
  href: string;
  label: string;
  ico: string;
  badge?: "approvals";
  owner?: boolean;
  ceo?: boolean;
  notCeo?: boolean;
  finance?: boolean;
};

export const BOTTOM_TABS: BottomTab[] = [
  { href: "/hub", label: "홈", ico: "🏠" },
  { href: "/ceo-todos", label: "CEO 투두", ico: "✅", ceo: true },
  { href: "/situation", label: "상황판", ico: "🧭", ceo: true },
  { href: "/meetings", label: "미팅", ico: "📝", notCeo: true },
  { href: "/todos", label: "투두", ico: "📋", notCeo: true },
  { href: "/sales", label: "영업현황", ico: "📊", finance: true }, // 구분별 판매처·판매(재무 권한자·대표)
  { href: "/tablehub", label: "테이블허브", ico: "🍽" }, // 매장 운영(대운목장·더블랙·새벽국밥·마티뇽) — 같은 도메인의 /tablehub로 이동
  { href: "/thai-content", label: "태국", ico: "🇹🇭", notCeo: true }, // 태국 숏폼 채널(직원)
  { href: "/payables", label: "미지급", ico: "💳", notCeo: true, finance: true },
  // 브리핑은 '더보기' 전체 메뉴(🌅 CEO 아침 브리핑)로 접근 — 하단탭에서는 제외.
];

// 게스트(파트너) 전용 탭.
export const GUEST_TABS: BottomTab[] = [
  { href: "/partner", label: "협업", ico: "🤝" },
  { href: "/assets", label: "자료", ico: "🖼" },
];

/** 역할에 따라 보이는 하단 탭(더보기 버튼 제외). */
export function visibleBottomTabs({ isOwner, isCeo = false, isFinance = false, isGuest = false }: { isOwner: boolean; isCeo?: boolean; isFinance?: boolean; isGuest?: boolean }): BottomTab[] {
  if (isGuest) return GUEST_TABS;
  return BOTTOM_TABS.filter((t) => (!t.owner || isOwner) && (!t.ceo || isCeo) && (!t.notCeo || !isCeo) && (!t.finance || isFinance));
}

/** 하단 탭바 전체 칸 수(게스트가 아니면 '더보기' 한 칸 포함). 8칸 이상이면 dense 스타일. */
export function bottomTabColumns(tabs: BottomTab[], isGuest: boolean): number {
  return tabs.length + (isGuest ? 0 : 1);
}
