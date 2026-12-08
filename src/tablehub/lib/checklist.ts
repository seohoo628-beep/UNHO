// 체크리스트 반복 생성(순수 함수).
import type { CheckItem, CheckTemplate } from "./types";

/** 해당 날짜에 템플릿에서 만들어야 할 항목(이미 있는 것은 제외). days: 0=일 … 6=토 */
export function itemsToGenerate(templates: CheckTemplate[], existing: CheckItem[], date: string): CheckItem[] {
  const dow = new Date(date + "T00:00:00Z").getUTCDay();
  const have = new Set(existing.filter((e) => e.date === date).map((e) => e.templateId));
  return templates.filter((t) => t.days.includes(dow) && !have.has(t.id)).map((t) => ({
    id: `ci-${t.id}-${date}`, kind: "checkItem" as const, storeId: t.storeId, date, title: `[${t.phase}] ${t.title}`,
    done: false, photoRequired: t.photoRequired, priority: t.priority, templateId: t.id, dedupKey: `checkItem:${t.id}:${date}`,
  }));
}

export function completion(items: CheckItem[]): { done: number; total: number; rate: number } {
  const done = items.filter((i) => i.done).length;
  return { done, total: items.length, rate: items.length ? Math.round((done / items.length) * 100) : 0 };
}

/** 사진 필수 항목은 사진 없이 완료할 수 없다. */
export function canComplete(item: Pick<CheckItem, "photoRequired" | "photo">): boolean {
  return !item.photoRequired || !!item.photo;
}
