import { NextResponse } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { getSettingDetail } from "@/lib/settings";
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

/**
 * 미니앱(운호 마케팅보드)이 읽어 가는 채널 매출 요약 — 읽기 전용.
 * 인증: x-api-key 헤더 = app_settings.miniapp_channel_sales_key
 *       (환경변수 MINIAPP_CHANNEL_SALES_KEY 가 있으면 그쪽이 우선).
 * 키는 /channel-sales/miniapp-key 화면(대표 전용)에서 발급한다.
 * channel_sales_daily · channel_sync_log 의 합계만 내려주며 주문자 정보는 없다.
 */
export async function GET(req: Request) {
  let expected = (process.env.MINIAPP_CHANNEL_SALES_KEY ?? "").trim();
  const diag: Record<string, unknown> = { envSet: !!expected };
  if (!expected) {
    try {
      const det = await getSettingDetail(MINIAPP_CHANNEL_SALES_KEY_SETTING);
      expected = (det.value ?? "").trim();
      diag.setting = det.error ? `err:${det.error}` : det.value ? `row:${det.value.length}` : "no-row";
    } catch (e) {
      diag.setting = `throw:${(e instanceof Error ? e.message : "?").slice(0, 120)}`;
    }
  }
  if (!expected) {
    return NextResponse.json({ ok: false, error: "미니앱 연동 키가 아직 발급되지 않았습니다", diag }, { status: 503 });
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
    const db = createSupabaseServiceClient();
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
