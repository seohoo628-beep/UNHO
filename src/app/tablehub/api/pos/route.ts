import { NextResponse } from "next/server";
import { posSalesOf } from "@th/lib/pos";
import { receivePosSales, storeOfPosKey } from "@th/server/pos";

// 포스(POS) 매출 수신 창구. 매장별 연동 키(Authorization: Bearer thp_...)로 인증한다.
// 보낸 판매는 장부의 「매출」로 저장되고, 같은 영수증 번호를 다시 보내면 덮어쓴다(중복 없음).
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  const key = auth.startsWith("Bearer ") ? auth.slice(7).trim() : (req.headers.get("x-api-key") ?? "").trim();
  if (!key) return json({ ok: false, error: "연동 키가 없습니다. Authorization: Bearer <키> 로 보내 주세요." }, 401);
  const storeId = await storeOfPosKey(key);
  if (!storeId) return json({ ok: false, error: "연동 키가 올바르지 않습니다." }, 401);
  let body: unknown;
  try { body = await req.json(); } catch { return json({ ok: false, error: "본문이 JSON 형식이 아닙니다." }, 400); }
  const sales = posSalesOf(body);
  if (!sales.length) return json({ ok: false, error: "판매 내역이 없습니다. { \"sales\": [ ... ] } 형식으로 보내 주세요." }, 400);
  try {
    const r = await receivePosSales(storeId, sales);
    return json({ ok: true, store: storeId, ...r }, r.errors.length && !r.saved && !r.canceled ? 400 : 200);
  } catch (e) {
    return json({ ok: false, error: (e as { message?: string })?.message ?? "저장하지 못했습니다." }, 400);
  }
}

/** 연결 확인용. 키가 맞으면 매장만 알려 준다. */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  const key = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const storeId = key ? await storeOfPosKey(key) : null;
  return storeId ? json({ ok: true, store: storeId }) : json({ ok: false, error: "연동 키가 올바르지 않습니다." }, 401);
}
