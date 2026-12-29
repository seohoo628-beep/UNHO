// 알림함 기록(서버 전용). 직원이 입력한 내용을 th_records(kind=notice)에 남겨 매니저 이상이 확인한다.
import "server-only";
import { randomUUID } from "node:crypto";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import type { AnyRecord, Notice, NoticeSms, StoreId, Tx } from "../lib/types";
import { storeName } from "../lib/stores";
import { pushToStore, type PushType } from "./push";

const LABEL: Record<string, string> = {
  tx: "장부", reservation: "예약", ingredient: "식자재", recipe: "레시피", stockcount: "재고 실사", menusale: "메뉴 판매", vendor: "거래처",
  fixed: "고정비", staff: "직원", shift: "근무표", attendance: "근태", checkTemplate: "체크리스트 양식", content: "콘텐츠", review: "리뷰", table: "테이블", settings: "매장 설정", template: "가져오기 양식", cashcount: "현금 시재",
  compliance: "위생·보건 서류", menucost: "메뉴 원가", dlvsettle: "배달 정산",
};
const SKIP = new Set(["checkItem", "batch", "mktChannel"]); // 마케팅 체크리스트 항목은 체크할 때마다 알림함에 쌓지 않는다
const LINK: Record<string, string> = { tx: "/tablehub/ledger", cashcount: "/tablehub/ledger", reservation: "/tablehub/reservations", ingredient: "/tablehub/inventory", stockcount: "/tablehub/inventory", attendance: "/tablehub/attendance", review: "/tablehub/reviews", compliance: "/tablehub/compliance", menucost: "/tablehub/analysis?tab=menu&view=cost", dlvsettle: "/tablehub/delivery" };

/** 알림함에 한 줄 남기고, push 종류를 주면 매니저 이상 기기에도 알린다. 실패해도 호출부 흐름을 막지 않는다. */
export async function addNotice(storeId: StoreId, title: string, body: string, by: string, link?: string, push?: PushType, sms?: NoticeSms): Promise<void> {
  try {
    await createSupabaseServiceClient().from("th_records").insert({ id: `notice-${randomUUID()}`, kind: "notice", store_id: storeId, data: { title: `[${storeName(storeId)}] ${title}`, body, by, link: link ?? null, read: false, ...(sms ? { sms } : {}) }, created_by: by, updated_at: new Date().toISOString() });
  } catch { /* 알림 기록 실패는 무시 */ }
  if (push) await pushToStore(storeId, { title: `${title} · ${storeName(storeId)}`, body, link: link ?? "/tablehub" }, push, by);
}

/** 저장한 기록 묶음을 매장·종류별로 요약해 알림함에 남긴다. */
export async function noticeForSave(records: AnyRecord[], by: string): Promise<void> {
  const groups = new Map<string, AnyRecord[]>();
  for (const r of records) { if (SKIP.has(r.kind)) continue; const k = `${r.storeId}|${r.kind}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
  for (const [k, list] of [...groups].slice(0, 8)) {
    const [storeId, kind] = k.split("|") as [StoreId, string];
    const label = LABEL[kind] ?? "기록";
    let body = `${by} 님이 ${label} ${list.length}건을 저장했습니다.`;
    if (kind === "tx" && list.length === 1) { const t = list[0] as Tx; body = `${by} 님이 ${t.type} ${Number(t.amount || 0).toLocaleString("ko-KR")}원 기록을 등록했습니다.`; }
    if (kind === "cashcount" && list.length === 1) { const c = list[0] as unknown as { date: string; diff: number; counted: number }; body = `${by} 님이 ${c.date.slice(5)} 현금 시재 ${Number(c.counted).toLocaleString("ko-KR")}원을 기록했습니다. ${c.diff === 0 ? "차액 없음" : `차액 ${c.diff > 0 ? "+" : ""}${Number(c.diff).toLocaleString("ko-KR")}원`}`; }
    if (kind === "reservation" && list.length === 1) { const r = list[0] as unknown as { date: string; time: string; name: string; party: number }; body = `${by} 님이 ${r.date} ${r.time} ${r.name} ${r.party}명 예약을 등록했습니다.`; }
    await addNotice(storeId, `${label} 등록`, body, by, LINK[kind], kind === "reservation" ? undefined : "entry");
  }
}

export async function listNotices(stores: StoreId[]): Promise<Notice[]> {
  const { data, error } = await createSupabaseServiceClient().from("th_records").select("id,store_id,data,created_at").eq("kind", "notice").in("store_id", stores).order("created_at", { ascending: false }).limit(100);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string; store_id: StoreId; data: Omit<Notice, "id" | "storeId" | "at">; created_at: string }[]).map((r) => ({ ...r.data, id: r.id, storeId: r.store_id, at: r.created_at }));
}

export async function markNoticesRead(stores: StoreId[], ids?: string[]): Promise<number> {
  const svc = createSupabaseServiceClient();
  let q = svc.from("th_records").select("id,data").eq("kind", "notice").in("store_id", stores).eq("data->>read", "false").limit(200);
  if (ids?.length) q = q.in("id", ids.slice(0, 200));
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { id: string; data: Record<string, unknown> }[];
  await Promise.all(rows.map((r) => svc.from("th_records").update({ data: { ...r.data, read: true } }).eq("id", r.id).eq("kind", "notice")));
  return rows.length;
}
