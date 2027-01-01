import { NextResponse } from "next/server";
import { handlePosSyncBody, posJson, posTokenOf } from "@th/server/posApi";
import { storeOfSyncToken } from "@th/server/pos";

// POS 자동 동기화 수신 창구 (FirstPOS PC 예약 작업·scripts/firstpos-sync 용).
//   POST /tablehub/api/pos/sync   (별칭: /api/tablehub/pos/sync)
//   Authorization: Bearer <매장 동기화 토큰 — 설정에서 발급한 연동 키 또는 서버 환경변수 TABLEHUB_POS_SYNC_TOKEN_<매장>>
//   본문: { "mode": "daily" | "monthly" | "menu" | "hourly", "records": [ ... ] }
//   - daily   : { date, netSales, grossSales?, discount?, receipts?, card?, cash?, other?, channel? } → tx (id: firstpos-daily-<매장>-YYYY-MM-DD)
//   - monthly : { year, month, netSales, grossSales?, discount?, receipts?, ... } → posmonth (id: posmonth-<매장>-YYYY-MM)
//   - menu    : { date, menuName, qty, sales } → menusale (id: firstpos-menu-<매장>-YYYY-MM-DD-<해시>)  ※ 선택 dates: ["YYYY-MM-DD"] 를 함께 보내면 매출 0인 날의 옛 기록도 지운다
//   - hourly  : { date, hour(0~23), netSales, count?, grossSales?, discount? } → poshourly (id: firstpos-hourly-<매장>-YYYY-MM-DD-HH)
// 같은 날·같은 달·같은 메뉴·같은 날짜·시간대를 다시 보내면 덮어쓴다(중복 없음). 토큰의 매장 외에는 보낼 수 없다.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const token = posTokenOf(req);
  if (!token) return posJson({ ok: false, error: "토큰이 없습니다. Authorization: Bearer <토큰> 으로 보내 주세요." }, 401);
  const auth = await storeOfSyncToken(token);
  if (!auth) return posJson({ ok: false, error: "토큰이 올바르지 않습니다." }, 401);
  let body: unknown;
  try { body = await req.json(); } catch { return posJson({ ok: false, error: "본문이 JSON 형식이 아닙니다." }, 400); }
  return handlePosSyncBody(auth.storeId, body, auth.via);
}

/** 연결 확인용. 토큰이 맞으면 매장과 받을 수 있는 mode 를 알려 준다. */
export async function GET(req: Request) {
  const token = posTokenOf(req);
  if (!token) return NextResponse.json({ ok: false, error: "토큰이 없습니다." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const auth = await storeOfSyncToken(token);
  return auth
    ? posJson({ ok: true, store: auth.storeId, via: auth.via, modes: ["daily", "monthly", "menu", "hourly"] })
    : posJson({ ok: false, error: "토큰이 올바르지 않습니다." }, 401);
}
