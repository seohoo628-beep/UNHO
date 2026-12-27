import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { kstDate, lastDays } from "@/lib/channelSales";
import {
  MINIAPP_CHANNEL_SALES_KEY_SETTING,
  summarizeChannelSales,
  verifyMiniappKey,
  type ChannelSalesDailyRow,
  type ChannelSyncLogRow,
} from "@/lib/miniappChannelSales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * 미니앱(운호 마케팅보드)이 읽어 가는 채널 매출 요약 — 읽기 전용.
 * 인증: x-api-key 헤더 = app_settings.miniapp_channel_sales_key
 *       (환경변수 MINIAPP_CHANNEL_SALES_KEY 가 있으면 그쪽이 우선).
 * 키는 /channel-sales/miniapp-key 화면(대표 전용)에서 발급한다.
 * channel_sales_daily · channel_sync_log 의 합계만 내려주며 주문자 정보는 없다.
 */

/** app_settings 한 키를 REST 로 직접 읽는다 — Next fetch 캐시를 거치지 않도록 cache: "no-store". */
async function readSetting(key: string): Promise<{ value: string | null; error: string }> {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const svcKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !svcKey) return { value: null, error: "env-missing" };
  try {
    const res = await fetch(
      `${base}/rest/v1/app_settings?select=value&key=eq.${encodeURIComponent(key)}&limit=1`,
      {
        headers: { apikey: svcKey, authorization: `Bearer ${svcKey}`, accept: "application/json" },
        cache: "no-store",
      }
    );
    const text = await res.text();
    if (!res.ok) return { value: null, error: `http ${res.status}: ${text.slice(0, 100)}` };
    const arr = JSON.parse(text) as { value?: string | null }[];
    const value = (Array.isArray(arr) ? arr[0]?.value : null) ?? null;
    return { value, error: "" };
  } catch (e) {
    return { value: null, error: (e instanceof Error ? e.message : "fetch error").slice(0, 100) };
  }
}

export async function GET(req: Request) {
  let expected = (process.env.MINIAPP_CHANNEL_SALES_KEY ?? "").trim();
  const diag: Record<string, unknown> = { envSet: !!expected };
  if (!expected) {
    const r = await readSetting(MINIAPP_CHANNEL_SALES_KEY_SETTING);
    expected = (r.value ?? "").trim();
    diag.setting = r.error ? `err:${r.error}` : r.value ? `row:${r.value.length}` : "no-row";
  }
  if (!expected) {
    return NextResponse.json(
      { ok: false, error: "미니앱 연동 키가 아직 발급되지 않았습니다", diag },
      { status: 503 }
    );
  }
  const given = (req.headers.get("x-api-key") ?? "").trim();
  if (!verifyMiniappKey(given, expected)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const rawDays = Number(url.searchParams.get("days"));
  const days = Number.isFinite(rawDays) && rawDays > 0 ? Math.min(90, Math.max(7, Math.floor(rawDays))) : 45;
  const today = kstDate(new Date());
  const from = lastDays(today, days)[0];

  let salesRes: { data: unknown; error: unknown };
  let logRes: { data: unknown; error: unknown };
  try {
    // supabase-js 의 GET 도 Next fetch 캐시를 거치지 않도록 cache: "no-store" 를 붙인 서비스 클라이언트
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, cache: "no-store" }) },
    });
    [salesRes, logRes] = await Promise.all([
      db
        .from("channel_sales_daily")
        .select("channel, sale_date, orders, qty, revenue, canceled, top_items")
        .gte("sale_date", from)
        .lte("sale_date", today)
        .order("sale_date", { ascending: true })
        .limit(1000),
      db.from("channel_sync_log").select("channel, ran_at, ok, message, orders, days").order("ran_at", { ascending: false }).limit(60),
    ]);
  } catch {
    return NextResponse.json({ ok: false, error: "채널 매출을 조회하지 못했습니다" }, { status: 500 });
  }
  if (salesRes.error) {
    return NextResponse.json({ ok: false, error: "channel_sales_daily 조회에 실패했습니다" }, { status: 500 });
  }

  const summary = summarizeChannelSales(
    (salesRes.data ?? []) as ChannelSalesDailyRow[],
    logRes.error ? [] : ((logRes.data ?? []) as ChannelSyncLogRow[]),
    today,
    days
  );
  return NextResponse.json(summary, { headers: { "cache-control": "no-store, max-age=0" } });
}
