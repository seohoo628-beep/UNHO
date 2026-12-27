import { NextResponse } from "next/server";
import { kstDate, lastDays } from "@/lib/channelSales";
import { fetchCafe24OrdersRaw } from "@/lib/channels/cafe24";
import { mapCafe24OrdersToErp } from "@/lib/erpChannelOrders";
import {
  MINIAPP_CHANNEL_SALES_KEY_SETTING,
  verifyMiniappKey,
} from "@/lib/miniappChannelSales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * 미니앱/워크스페이스 동기화용 — 운호 ERP 주문 적재에 필요한 주문 목록(읽기 전용).
 * 지금은 카페24만 지원한다. 카페24 OAuth 토큰(app_settings)으로 Admin API 주문 목록(품목·수령인·주문자 embed)을
 * 읽어 work/unho-erp 공통 스키마로 돌려준다. 스마트스토어·쿠팡은 각자 수집 경로(ERP 시트 / Wing)로 들어간다.
 * 인증: x-api-key = app_settings.miniapp_channel_sales_key (GET /api/miniapp/channel-sales 와 같은 키).
 * 응답에는 수령인·연락처·주소가 있으므로 cache-control: no-store, 서버 로그에 남기지 않는다.
 */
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

  const url = new URL(req.url);
  const channel = (url.searchParams.get("channel") ?? "cafe24").trim().toLowerCase();
  if (channel !== "cafe24") {
    return NextResponse.json({ ok: false, error: "channel=cafe24 만 지원합니다" }, { status: 400 });
  }
  const rawDays = Number(url.searchParams.get("days"));
  const days = Number.isFinite(rawDays) && rawDays > 0 ? Math.min(90, Math.max(1, Math.floor(rawDays))) : 14;
  const today = kstDate(new Date());
  const range = lastDays(today, days);
  const from = range[0];
  const to = range[range.length - 1];

  try {
    const raw = await fetchCafe24OrdersRaw(from, to);
    const orders = mapCafe24OrdersToErp(raw, "cafe24");
    return NextResponse.json(
      {
        ok: true,
        channel: "cafe24",
        mall: "주당의비결",
        from,
        to,
        days,
        fetched_at: new Date().toISOString(),
        count: orders.length,
        orders,
      },
      { headers: { "cache-control": "no-store, max-age=0" } }
    );
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String((e as { message?: string })?.message ?? "카페24 주문 조회 실패")).slice(0, 200);
    return NextResponse.json({ ok: false, error: msg }, { status: 502, headers: { "cache-control": "no-store, max-age=0" } });
  }
}
