// 테이블허브 구독·결제 저장소(서버 전용, service_role). 0114_tablehub_billing.sql 의 세 테이블만 다룬다.
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import type { AccountDeletionRow, NewPaymentEvent, PaymentEventRow, SubscriptionRow } from "../lib/billing/types";

const SUB = "tablehub_subscriptions";
const EV = "tablehub_payment_events";
const DEL = "tablehub_account_deletions";

/** 0114 마이그레이션이 아직 안 돌았거나 Supabase 설정이 없을 때. 화면에는 "저장소 준비 필요"로 안내한다. */
export class BillingDbNotReadyError extends Error {
  constructor(message = "구독 저장소가 아직 준비되지 않았습니다. supabase/migrations/0114_tablehub_billing.sql 을 실행해 주세요.") {
    super(message);
    this.name = "BillingDbNotReadyError";
  }
}

interface PgError { code?: string; message?: string }

function raise(error: PgError | null | undefined): never {
  const msg = error?.message ?? "알 수 없는 저장소 오류";
  if (error?.code === "42P01" || /does not exist|schema cache|Could not find the table/i.test(msg)) throw new BillingDbNotReadyError();
  if (error?.code === "23505") throw new DuplicateRowError(msg);
  if (/SUPABASE_SERVICE_ROLE_KEY|NEXT_PUBLIC_SUPABASE_URL/.test(msg)) throw new BillingDbNotReadyError();
  throw new Error(msg);
}

export class DuplicateRowError extends Error {
  constructor(message: string) { super(message); this.name = "DuplicateRowError"; }
}

function svc() {
  try {
    return createSupabaseServiceClient();
  } catch (e) {
    throw new BillingDbNotReadyError((e as Error).message);
  }
}

export async function getSubscriptionByOrg(orgId: string): Promise<SubscriptionRow | null> {
  const { data, error } = await svc().from(SUB).select("*").eq("org_id", orgId).maybeSingle();
  if (error) raise(error);
  return (data as SubscriptionRow | null) ?? null;
}

export async function getSubscriptionById(id: string): Promise<SubscriptionRow | null> {
  const { data, error } = await svc().from(SUB).select("*").eq("id", id).maybeSingle();
  if (error) raise(error);
  return (data as SubscriptionRow | null) ?? null;
}

/** 체험 행을 한 번만 만든다(org_id unique + ignoreDuplicates). 실제로 새로 들어간 경우에만 created=true. */
export async function insertTrialSubscription(row: SubscriptionRow): Promise<{ row: SubscriptionRow; created: boolean }> {
  const { data, error } = await svc().from(SUB).upsert(row, { onConflict: "org_id", ignoreDuplicates: true }).select("*");
  if (error) raise(error);
  if (Array.isArray(data) && data.length > 0) return { row: data[0] as SubscriptionRow, created: true };
  const existing = await getSubscriptionByOrg(row.org_id);
  if (!existing) throw new Error("구독 행을 만들지 못했습니다.");
  return { row: existing, created: false };
}

/** 구독 행 전체를 저장한다(상태 전이 결과를 그대로 반영). */
export async function saveSubscription(next: SubscriptionRow): Promise<SubscriptionRow> {
  const { id: _id, ...fields } = next;
  const { data, error } = await svc().from(SUB).update({ ...fields, updated_at: next.updated_at || new Date().toISOString() }).eq("id", next.id).select("*").maybeSingle();
  if (error) raise(error);
  return (data as SubscriptionRow | null) ?? next;
}

/** 정기결제 대상: 체험/이용/연체 상태 · next_charge_at <= now · 빌링키 있음 · 해지 예약 아님. */
export async function listDueSubscriptions(nowIso: string, limit: number): Promise<SubscriptionRow[]> {
  const { data, error } = await svc()
    .from(SUB)
    .select("*")
    .in("status", ["trialing", "active", "past_due"])
    .not("billing_key_enc", "is", null)
    .eq("cancel_at_period_end", false)
    .lte("next_charge_at", nowIso)
    .order("next_charge_at", { ascending: true })
    .limit(limit);
  if (error) raise(error);
  return (data ?? []) as SubscriptionRow[];
}

/** 이벤트 추가. event_id unique 에 걸리면 duplicate(웹훅 재전송). */
export async function addPaymentEvent(e: NewPaymentEvent): Promise<"inserted" | "duplicate"> {
  const row = { created_at: e.created_at ?? new Date().toISOString(), ...e };
  const { error } = await svc().from(EV).insert(row);
  if (error) {
    if (error.code === "23505") return "duplicate";
    raise(error);
  }
  return "inserted";
}

export async function listPaymentEvents(orgId: string, limit = 20): Promise<PaymentEventRow[]> {
  const { data, error } = await svc().from(EV).select("*").eq("org_id", orgId).order("created_at", { ascending: false }).limit(limit);
  if (error) raise(error);
  return (data ?? []) as PaymentEventRow[];
}

export async function hasChargeSucceeded(orderId: string): Promise<boolean> {
  const { count, error } = await svc().from(EV).select("id", { count: "exact", head: true }).eq("order_id", orderId).eq("kind", "charge_succeeded");
  if (error) raise(error);
  return (count ?? 0) > 0;
}

/** 주문번호로 그 주문이 속한 구독을 찾는다(웹훅 교차 확인용). */
export async function findSubscriptionByOrderId(orderId: string): Promise<SubscriptionRow | null> {
  const { data, error } = await svc().from(EV).select("subscription_id").eq("order_id", orderId).not("subscription_id", "is", null).limit(1).maybeSingle();
  if (error) raise(error);
  const id = (data as { subscription_id?: string } | null)?.subscription_id;
  return id ? getSubscriptionById(id) : null;
}

export async function createDeletionRequest(row: Omit<AccountDeletionRow, "id" | "requested_at" | "processed_at" | "note"> & { note?: string | null }): Promise<AccountDeletionRow> {
  const { data, error } = await svc().from(DEL).insert({ ...row, note: row.note ?? null }).select("*").maybeSingle();
  if (error) raise(error);
  return data as AccountDeletionRow;
}

/** 같은 사람의 가장 최근 탈퇴 요청(접수 상태 안내용). */
export async function latestDeletionRequest(args: { userId?: string | null; memberId?: string | null; email?: string | null }): Promise<AccountDeletionRow | null> {
  const s = svc();
  let q = s.from(DEL).select("*").order("requested_at", { ascending: false }).limit(1);
  if (args.userId) q = q.eq("user_id", args.userId);
  else if (args.memberId) q = q.eq("member_id", args.memberId);
  else if (args.email) q = q.eq("email", args.email);
  else return null;
  const { data, error } = await q.maybeSingle();
  if (error) raise(error);
  return (data as AccountDeletionRow | null) ?? null;
}
