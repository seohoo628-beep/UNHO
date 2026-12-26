// 상단 매장 선택 — 검색 가능한 드롭다운의 검색·표시 규칙(순수 함수).
// 매장명 · 영문명 · 업종(키워드) · 지역(주소) 부분 일치와 초성 검색(예: "ㄷㅇㅁ" → 대운목장)을 지원한다.
// 매장이 10개·50개·200개로 늘어도 같은 규칙으로 걸러지도록 목록과 검색을 분리해 둔다.

const CHOSUNG = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ".split("");

/** 한글 글자를 초성으로 바꾼다("대운목장" → "ㄷㅇㅁㅈ"). 한글이 아닌 글자는 그대로 둔다. */
export function chosungOf(text: string): string {
  let out = "";
  for (const ch of String(text ?? "")) {
    const c = ch.charCodeAt(0);
    if (c >= 0xac00 && c <= 0xd7a3) out += CHOSUNG[Math.floor((c - 0xac00) / 588)];
    else out += ch;
  }
  return out;
}

/** 검색어 비교용: 소문자로 바꾸고 공백을 뺀다("대운 목장" → "대운목장"). */
export const normStoreQuery = (s: string) => String(s ?? "").toLowerCase().replace(/\s+/g, "");

export interface SearchableStore {
  id: string;
  name: string;
  en?: string;
  concept?: string; // 업종·키워드("고기 · 치킨")
  address?: string; // 지역
}

/** 검색어가 비었으면 모두 통과. 매장명·영문명·업종·지역 부분 일치 또는 매장명 초성 일치. */
export function matchStore(s: SearchableStore, query: string): boolean {
  const q = normStoreQuery(query);
  if (!q) return true;
  const hay = [s.name, s.en ?? "", s.concept ?? "", s.address ?? ""].map(normStoreQuery);
  if (hay.some((h) => h.includes(q))) return true;
  return chosungOf(normStoreQuery(s.name)).includes(q);
}

/** 검색어로 매장 목록을 거른다(입력 순서 유지). */
export function filterStores<T extends SearchableStore>(items: readonly T[], query: string): T[] {
  return items.filter((s) => matchStore(s, query));
}

/**
 * 상단 선택 버튼에 보여 줄 글자와 색 점.
 * 전체면 「전체 매장 (4개)」, 매장 하나면 그 매장 이름.
 */
export function storeButtonLabel(scope: string, stores: readonly { id: string; name: string }[], allLabel: string | null): { text: string; dotId: string | null } {
  const mine = stores.find((s) => s.id === scope);
  if (scope === "all" || !mine) {
    const base = allLabel ?? (stores.length > 1 ? "전체 매장" : stores[0]?.name ?? "");
    return { text: stores.length > 1 ? `${base} (${stores.length}개)` : base, dotId: null };
  }
  return { text: mine.name, dotId: mine.id };
}
