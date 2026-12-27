/**
 * 메뉴 라벨 앞의 이모지(예: "🧭 대표 상황판")를 떼고 글자만 남긴다.
 * 카탈로그(FOLDER_GROUPS)의 원본 라벨·검색·라우팅은 그대로 두고, 화면 표시에만 쓴다.
 */
export function stripLeadingEmoji(label: string): string {
  const s = (label ?? "").replace(/^(?:[\p{Extended_Pictographic}\uFE0F\u200D\u{1F1E6}-\u{1F1FF}]+\s*)+/u, "").trim();
  return s || (label ?? "");
}
