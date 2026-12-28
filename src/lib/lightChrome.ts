/**
 * 앱 상단바·하단탭을 테이블허브와 같은 라이트 톤으로 쓰는 화면.
 * 홈(/hub, PR #259)과 같은 라이트 디자인 시스템으로 바꾼 화면을 여기에 추가한다.
 * (이 화면들에서는 AppSidebar 가 topbar-home + 브랜드 스위처, BottomTabs 가 tabbar-home 을 적용한다.)
 */
export const LIGHT_CHROME_ROUTES = ["/hub", "/channel-sales", "/ceo-todos", "/situation", "/sales", "/approvals"] as const;

/**
 * 모바일(≤820px)에서 우하단 AI 플로팅 버튼을 숨기는 화면.
 * 플로팅 버튼이 카드 위에 겹치는 문제를 없애고, AI 어시스턴트는 하단 탭 「더보기」 안에서 연다.
 */
export const MOBILE_NO_FAB_ROUTES = ["/ceo-todos", "/situation", "/sales"] as const;

function matchRoutes(pathname: string, routes: readonly string[]): boolean {
  const p = String(pathname ?? "");
  return routes.some((r) => p === r || p.startsWith(r + "/"));
}

/** pathname 이 라이트 상단바·하단탭을 쓰는 화면인지(하위 경로 포함). */
export function isLightChromeRoute(pathname: string): boolean {
  return matchRoutes(pathname, LIGHT_CHROME_ROUTES);
}

/** 모바일에서 우하단 AI 플로팅 버튼을 숨기는 화면인지(하위 경로 포함). */
export function hidesFabOnMobile(pathname: string): boolean {
  return matchRoutes(pathname, MOBILE_NO_FAB_ROUTES);
}
