/**
 * 앱 상단바·하단탭을 테이블허브와 같은 라이트 톤으로 쓰는 화면.
 * 홈(/hub, PR #259)과 같은 라이트 디자인 시스템으로 바꾼 화면을 여기에 추가한다.
 * (이 화면들에서는 AppSidebar 가 topbar-home + 브랜드 스위처, BottomTabs 가 tabbar-home 을 적용한다.)
 */
export const LIGHT_CHROME_ROUTES = ["/hub", "/channel-sales"] as const;

/** pathname 이 라이트 상단바·하단탭을 쓰는 화면인지(하위 경로 포함). */
export function isLightChromeRoute(pathname: string): boolean {
  const p = String(pathname ?? "");
  return (LIGHT_CHROME_ROUTES as readonly string[]).some((r) => p === r || p.startsWith(r + "/"));
}
