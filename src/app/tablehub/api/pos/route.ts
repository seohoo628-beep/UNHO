import { NextResponse } from "next/server";
import { posSalesFromGrid, posSalesOf, posVendorOf, parseCsv, POS_MAX } from "@th/lib/pos";
import { receivePosMonthly, receivePosSales, storeOfSyncToken } from "@th/server/pos";
import { handlePosSyncBody } from "@th/server/posApi";

// 포스(POS) 매출 수신 창구. 매장별 연동 키(Authorization: Bearer thp_...)로 인증한다.
// 보낸 판매는 장부의 「매출」로 저장되고, 같은 영수증 번호를 다시 보내면 덮어쓴다(중복 없음).
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  const hdr = req.headers.get("authorization") ?? "";
  const key = hdr.toLowerCase().startsWith("bearer ") ? hdr.slice(7).trim() : (req.headers.get("x-api-key") ?? "").trim();
  if (!key) return json({ ok: false, error: "연동 키가 없습니다. Authorization: Bearer <키> 로 보내 주세요." }, 401);
  const auth = await storeOfSyncToken(key);
  if (!auth) return json({ ok: false, error: "연동 키가 올바르지 않습니다." }, 401);
  const storeId = auth.storeId;
  const type = req.headers.get("content-type") ?? "";
  const url = new URL(req.url);
  let vendor = posVendorOf(req.headers.get("x-pos-vendor") ?? url.searchParams.get("vendor"));
  let sales: ReturnType<typeof posSalesOf> = [];
  let skipped = 0;
  let monthly: unknown[] | null = null;
  const format: "json" | "csv" = /text\/csv|text\/plain/.test(type) ? "csv" : "json";
  if (format === "csv") {
    // 포스 백오피스에서 내려받은 일마감·영수증별 CSV를 그대로 보낼 수 있다(중계 프로그램·예약 작업용).
    const text = await req.text();
    if (text.length > 3_000_000) return json({ ok: false, error: "CSV가 너무 큽니다. 3MB 이하로 나눠 보내 주세요." }, 413);
    const r = posSalesFromGrid(parseCsv(text), storeId, new Date().getFullYear());
    sales = r.sales; skipped = r.skipped;
    if (sales.length > POS_MAX) return json({ ok: false, error: `한 번에 ${POS_MAX}건(영수증)까지 보낼 수 있습니다. 날짜별로 나눠 보내 주세요.` }, 413);
  } else {
    let body: unknown;
    try { body = await req.json(); } catch { return json({ ok: false, error: "본문이 JSON 형식이 아닙니다." }, 400); }
    // mode(daily·monthly·menu) 자동 동기화 본문은 /tablehub/api/pos/sync 와 같은 처리기로 넘긴다.
    if (body && typeof body === "object" && !Array.isArray(body) && typeof (body as { mode?: unknown }).mode === "string") {
      return handlePosSyncBody(storeId, body, auth.via);
    }
    if (body && typeof body === "object" && Array.isArray((body as { monthly?: unknown }).monthly)) monthly = (body as { monthly: unknown[] }).monthly;
    if (!monthly) sales = posSalesOf(body);
    if (body && typeof body === "object" && "vendor" in (body as object)) vendor = posVendorOf((body as { vendor?: unknown }).vendor);
  }
  // POS 월별 종합(FirstPOS '월별종합' 등): { "monthly": [...] } — 일별 매출(tx)과 따로 posmonth 로 저장한다.
  if (monthly) {
    if (monthly.length > 36) return json({ ok: false, error: "한 번에 36개월까지 보낼 수 있습니다." }, 413);
    try {
      const r = await receivePosMonthly(storeId, monthly, { vendor });
      return json({ ok: true, store: storeId, vendor, format: "json", ...r }, r.errors.length && !r.saved ? 400 : 200);
    } catch (e) {
      return json({ ok: false, error: (e as { message?: string })?.message ?? "저장하지 못했습니다." }, 400);
    }
  }
  if (!sales.length) return json({ ok: false, error: format === "csv" ? "CSV에서 매출 줄을 찾지 못했습니다. 일자·금액 열이 있는지 확인해 주세요." : "판매 내역이 없습니다. { \"sales\": [ ... ] } 형식으로 보내 주세요." }, 400);
  try {
    const r = await receivePosSales(storeId, sales, { vendor, format });
    return json({ ok: true, store: storeId, vendor, format, skippedRows: skipped, ...r }, r.errors.length && !r.saved && !r.canceled ? 400 : 200);
  } catch (e) {
    return json({ ok: false, error: (e as { message?: string })?.message ?? "저장하지 못했습니다." }, 400);
  }
}

/** 연결 확인용. 키가 맞으면 매장만 알려 준다. */
export async function GET(req: Request) {
  const hdr = req.headers.get("authorization") ?? "";
  const key = hdr.toLowerCase().startsWith("bearer ") ? hdr.slice(7).trim() : (req.headers.get("x-api-key") ?? "").trim();
  const auth = key ? await storeOfSyncToken(key) : null;
  return auth ? json({ ok: true, store: auth.storeId }) : json({ ok: false, error: "연동 키가 올바르지 않습니다." }, 401);
}
