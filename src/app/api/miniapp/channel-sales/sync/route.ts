import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { parseChannelSalesIngest, toDailyUpsertRows } from "@/lib/channelSalesIngest";
import {
  MINIAPP_CHANNEL_SALES_KEY_SETTING,
  verifyMiniappKey,
} from "@/lib/miniappChannelSales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * 채널 매출(channel_sales_daily) 쓰기 — 운호 ERP 실주문 동기화용.
 * 스마트스토어·쿠팡은 API 키·호출 IP 문제로 UNHO 가 직접 읽지 못하므로,
 * 워크스페이스 스크립트(work/unho-erp/bin/sync_channel_sales.py)가 ERP 구글시트의 주문을
 * 하루 단위로 합쳐 이 주소로 보낸다.
 *
 * 인증: x-api-key = app_settings.miniapp_channel_sales_key (읽기 API 와 같은 키).
 * 받는 채널: smartstore | coupang | groupbuy 만. cafe24 는 OAuth 동기화가 직접 갱신하므로 거부한다(덮어쓰기 방지).
 * groupbuy 는 공구 발주서(.xlsx)를 일자별로 합쳐 보낸다(워크스페이스 스크립트 work/gonggu/bin/sync_groupbuy_invoice.py).
 * 본문: { source?: "erp" | "invoice", channel, days?, rows: [{ sale_date, orders, qty, revenue, canceled, top_items }] }
 * upsert 키: (channel, sale_date). 개인정보 없음.
 */
async function readSetting(key: string): Promise<{ value: string | null }> {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const svcKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !svcKey) return { value: null };
  try {
    const res = await fetch(
      `${base}/rest/v1/app_settings?select=value&key=eq.${encodeURIComponent(key)}&limit=1`,
      {
        headers: { apikey: svcKey, authorization: `Bearer ${svcKey}`, accept: "application/json" },
        cache: "no-store",
      }
    );
    if (!res.ok) return { value: null };
    const arr = (await res.json()) as { value?: string | null }[];
    return { value: (Array.isArray(arr) ? arr[0]?.value : null) ?? null };
  } catch {
    return { value: null };
  }
}

export async function POST(req: Request) {
  let expected = (process.env.MINIAPP_CHANNEL_SALES_KEY ?? "").trim();
  if (!expected) {
    const r = await readSetting(MINIAPP_CHANNEL_SALES_KEY_SETTING);
    expected = (r.value ?? "").trim();
  }
  if (!expected) {
    return NextResponse.json({ ok: false, error: "미니앱 연동 키가 아직 발급되지 않았습니다" }, { status: 503 });
  }
  const given = (req.headers.get("x-api-key") ?? "").trim();
  if (!verifyMiniappKey(given, expected)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "JSON 본문이 필요합니다" }, { status: 400 });
  }
  let parsed;
  try {
    parsed = parseChannelSalesIngest(body);
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "본문이 올바르지 않습니다" }, { status: 400 });
  }
  if (!parsed.rows.length) {
    return NextResponse.json({ ok: false, error: "rows 가 비어 있습니다" }, { status: 400 });
  }

  const nowIso = new Date().toISOString();
  const upsertRows = toDailyUpsertRows(parsed.channel, parsed.rows, nowIso);
  const orderSum = parsed.rows.reduce((a, r) => a + r.orders, 0);
  const revenueSum = parsed.rows.reduce((a, r) => a + r.revenue, 0);

  try {
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, cache: "no-store" }) },
    });
    const { error } = await db.from("channel_sales_daily").upsert(upsertRows, { onConflict: "channel,sale_date" });
    if (error) {
      return NextResponse.json({ ok: false, error: `channel_sales_daily 저장 실패: ${String(error.message ?? "").slice(0, 160)}` }, { status: 500 });
    }
    try {
      await db.from("channel_sync_log").insert({
        channel: parsed.channel,
        ok: true,
        days: parsed.days,
        orders: orderSum,
        message: parsed.channel === "groupbuy"
          ? `공구 발주서 반영 · ${parsed.days}일치 · 주문 ${orderSum}건 · ${revenueSum.toLocaleString("ko-KR")}원`
          : `운호 ERP 동기화 · ${parsed.days}일치 · 주문 ${orderSum}건`,
      });
    } catch {
      /* 실행 기록 실패는 무시 */
    }
    return NextResponse.json(
      { ok: true, channel: parsed.channel, rows: parsed.rows.length, days: parsed.days, orders: orderSum, revenue: revenueSum },
      { headers: { "cache-control": "no-store, max-age=0" } }
    );
  } catch (e) {
    const msg = (e instanceof Error ? e.message : "저장 실패").slice(0, 200);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
