import type { SupabaseClient } from "@supabase/supabase-js";

// 노션 '대표 투두' → 플랫폼 ceo_todos 단방향 동기화(노션이 원본).
// 노션에서 가져온 행은 id 가 "notion_<페이지ID>" 이고 src 가 "notion" 이다.
// CEO 투두는 노션 대표 투두만 담는다(대표 지시 2026-11-29): 노션에서 오지 않은 행은
// 버전 기록(ceo_record_revisions)에 백업한 뒤 삭제한다. 플랫폼에서 직접 추가한 항목도
// 다음 동기화 때 같은 방식으로 정리되므로, 새 할 일은 노션·슬랙·대화로 추가한다.
// 노션 행의 체크리스트·상단 고정·수동 정렬처럼 플랫폼에만 있는 값은 덮어쓰지 않는다.

export const NOTION_SRC = "notion";
const DEFAULT_DATA_SOURCE_ID = "422d2aa8-e297-81c6-993d-000ba16c2415";

export type CeoPri = "당장실행" | "최우선" | "높음" | "중간" | "일반";

export interface NotionTodoRow {
  id: string;
  text: string;
  cat: string | null;
  pri: CeoPri;
  done: boolean;
  due_date: string | null;
  link: string | null;
  src: string;
}

type Prop = Record<string, any> | undefined;

function plain(prop: Prop): string {
  const arr = prop?.title ?? prop?.rich_text;
  if (!Array.isArray(arr)) return "";
  return arr.map((t: any) => String(t?.plain_text ?? "")).join("").trim();
}

function selectName(prop: Prop): string | null {
  const v = prop?.select?.name ?? prop?.status?.name;
  return v ? String(v) : null;
}

export function mapPri(notionPri: string | null): CeoPri {
  if (notionPri === "당장실행") return "당장실행";
  if (notionPri === "예정") return "높음";
  if (notionPri === "리마인드") return "중간";
  return "일반";
}

// 노션 페이지 1건을 ceo_todos 행으로 바꾼다. 가져오지 않을 행은 null.
//   제외: 제목 없음, 우선순위 '원칙', 반복 항목(매일·매주 등 — 플랫폼 리마인드와 겹친다).
export function mapNotionPage(page: any): NotionTodoRow | null {
  const p = page?.properties ?? {};
  const text = plain(p["할 일"]);
  if (!text) return null;
  const notionPri = selectName(p["우선순위"]);
  if (notionPri === "원칙") return null;
  const repeat = selectName(p["반복"]);
  if (repeat && repeat !== "없음") return null;

  const due = p["마감일"]?.date?.start;
  const pageId = String(page?.id ?? "").replace(/-/g, "");
  if (!/^[0-9a-f]{32}$/.test(pageId)) return null;

  return {
    id: `notion_${pageId}`,
    text,
    cat: selectName(p["분류"]),
    pri: mapPri(notionPri),
    done: p["완료"]?.checkbox === true || selectName(p["상태"]) === "완료",
    due_date: typeof due === "string" && /^\d{4}-\d{2}-\d{2}/.test(due) ? due.slice(0, 10) : null,
    link: typeof page?.url === "string" ? page.url : null,
    src: NOTION_SRC,
  };
}

async function queryAll(token: string, url: string, version: string): Promise<{ ok: true; pages: any[] } | { ok: false; status: number; body: string }> {
  const pages: any[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 20; i++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Notion-Version": version, "Content-Type": "application/json" },
      body: JSON.stringify({ page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) }),
      cache: "no-store",
    });
    if (!res.ok) return { ok: false, status: res.status, body: (await res.text()).slice(0, 300) };
    const json = await res.json();
    pages.push(...(Array.isArray(json.results) ? json.results : []));
    if (!json.has_more || !json.next_cursor) return { ok: true, pages };
    cursor = json.next_cursor;
  }
  return { ok: true, pages };
}

// 노션 API에서 대표 투두 전체를 읽는다. 데이터 소스 주소가 안 되면 데이터베이스 주소로 한 번 더 시도한다.
export async function fetchNotionCeoTodoPages(): Promise<{ ok: true; pages: any[] } | { ok: false; error: string }> {
  const token = process.env.NOTION_TOKEN;
  if (!token) return { ok: false, error: "NOTION_TOKEN 미설정" };
  const dsId = process.env.NOTION_CEO_TODO_DATA_SOURCE_ID || DEFAULT_DATA_SOURCE_ID;
  const first = await queryAll(token, `https://api.notion.com/v1/data_sources/${dsId}/query`, "2025-09-03");
  if (first.ok) return first;
  const dbId = process.env.NOTION_CEO_TODO_DATABASE_ID;
  if (dbId) {
    const second = await queryAll(token, `https://api.notion.com/v1/databases/${dbId}/query`, "2022-06-28");
    if (second.ok) return second;
    return { ok: false, error: `노션 조회 실패(${second.status}): ${second.body}` };
  }
  return { ok: false, error: `노션 조회 실패(${first.status}): ${first.body}` };
}

export interface NotionSyncResult {
  ok: boolean;
  error?: string;
  fetched?: number;
  upserted?: number;
  removed?: number;
  skipped?: number;
  purged?: number;
}

export const NOTION_ID_PREFIX = "notion_";

// 노션에서 오지 않은 행(플랫폼 기존 항목)을 골라낸다.
export function nonNotionIds(rows: { id: string }[]): string[] {
  return rows.map((r) => String(r.id)).filter((id) => !id.startsWith(NOTION_ID_PREFIX));
}

export async function syncNotionCeoTodos(svc: SupabaseClient): Promise<NotionSyncResult> {
  const got = await fetchNotionCeoTodoPages();
  if (!got.ok) return { ok: false, error: got.error };

  const rows = got.pages.map(mapNotionPage).filter((r): r is NotionTodoRow => r !== null);
  // 노션이 빈 결과를 돌려주면(권한 해제 등) 기존 행을 지우지 않고 멈춘다.
  if (rows.length === 0) return { ok: false, error: "노션에서 가져온 항목이 0건입니다. 통합(Integration)에 '대표 투두' 공유가 되어 있는지 확인하세요.", fetched: got.pages.length };

  const now = new Date().toISOString();
  const { error: upErr } = await svc
    .from("ceo_todos")
    .upsert(rows.map((r) => ({ ...r, updated_at: now })), { onConflict: "id" });
  if (upErr) return { ok: false, error: upErr.message, fetched: got.pages.length };

  // 노션에서 삭제됐거나 제외 대상이 된 행 정리(노션에서 온 행만).
  const keep = new Set(rows.map((r) => r.id));
  const { data: existing, error: selErr } = await svc.from("ceo_todos").select("id").eq("src", NOTION_SRC).limit(5000);
  if (selErr) return { ok: false, error: selErr.message, fetched: got.pages.length, upserted: rows.length };
  const stale = (existing ?? []).map((r: { id: string }) => r.id).filter((id) => !keep.has(id));
  if (stale.length) {
    const { error: delErr } = await svc.from("ceo_todos").delete().in("id", stale);
    if (delErr) return { ok: false, error: delErr.message, fetched: got.pages.length, upserted: rows.length };
  }

  // 노션에서 오지 않은 기존 행 정리: 전체 행을 버전 기록에 백업한 뒤에만 삭제한다.
  const { data: all, error: allErr } = await svc.from("ceo_todos").select("*").limit(5000);
  if (allErr) return { ok: false, error: allErr.message, fetched: got.pages.length, upserted: rows.length, removed: stale.length };
  const legacyIds = new Set(nonNotionIds((all ?? []) as { id: string }[]));
  const legacy = ((all ?? []) as Record<string, unknown>[]).filter((r) => legacyIds.has(String(r.id)));
  if (legacy.length) {
    const { error: bakErr } = await svc.from("ceo_record_revisions").insert(
      legacy.map((r) => ({ entity: "ceo_todos", record_id: String(r.id), snapshot: r, note: "노션 전환 삭제 전" }))
    );
    if (bakErr) return { ok: false, error: `백업 실패로 기존 항목 삭제를 중단: ${bakErr.message}`, fetched: got.pages.length, upserted: rows.length, removed: stale.length };
    const { error: purgeErr } = await svc.from("ceo_todos").delete().in("id", [...legacyIds]);
    if (purgeErr) return { ok: false, error: purgeErr.message, fetched: got.pages.length, upserted: rows.length, removed: stale.length };
  }

  return { ok: true, fetched: got.pages.length, upserted: rows.length, removed: stale.length, skipped: got.pages.length - rows.length, purged: legacy.length };
}
