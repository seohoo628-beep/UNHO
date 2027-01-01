// POS 수신 API 공통 처리(서버 전용). /tablehub/api/pos 와 /tablehub/api/pos/sync 가 함께 쓴다.
import { NextResponse } from "next/server";
import { POS_SYNC_MAX, posSyncRequestOf, posSyncStoreAllowed, adaptPosMonthSyncList } from "../lib/posSync";
import { receivePosMonthly, receivePosSyncDaily, receivePosSyncHourly, receivePosSyncMenu } from "./pos";
import type { StoreId } from "../lib/types";

export const posJson = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Authorization: Bearer <토큰> (또는 X-Api-Key) 헤더에서 토큰을 꺼낸다. */
export function posTokenOf(req: Request): string {
  const auth = req.headers.get("authorization") ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return (req.headers.get("x-api-key") ?? "").trim();
}

/**
 * mode(daily·monthly·menu·hourly)가 있는 자동 동기화 본문을 처리한다.
 * storeId 는 토큰으로 이미 확정된 매장 — 본문에 다른 매장을 적으면 403 으로 거절한다(최소 권한).
 */
export async function handlePosSyncBody(storeId: StoreId, body: unknown, via: "env" | "poskey"): Promise<NextResponse> {
  const p = posSyncRequestOf(body);
  if (!p.mode) return posJson({ ok: false, error: p.errors[0] ?? "mode 가 필요합니다." }, 400);
  if (!posSyncStoreAllowed(p.store, storeId)) {
    return posJson({ ok: false, error: `이 토큰은 ${storeId} 매장 전용입니다. 다른 매장(${p.store})에는 보낼 수 없습니다.` }, 403);
  }
  if (p.errors.length) return posJson({ ok: false, mode: p.mode, error: p.errors[0] }, 400);
  const cap = POS_SYNC_MAX[p.mode];
  if (p.list.length > cap) return posJson({ ok: false, mode: p.mode, error: `한 번에 ${cap}건까지 보낼 수 있습니다. 나눠 보내 주세요.` }, 413);
  try {
    if (p.mode === "daily") {
      const r = await receivePosSyncDaily(storeId, p.list);
      return posJson({ ok: r.saved > 0 || !r.errors.length, mode: p.mode, store: storeId, via, ...r }, r.errors.length && !r.saved ? 400 : 200);
    }
    if (p.mode === "monthly") {
      const r = await receivePosMonthly(storeId, adaptPosMonthSyncList(p.list), { vendor: "firstpos" });
      return posJson({ ok: r.saved > 0 || !r.errors.length, mode: p.mode, store: storeId, via, saved: r.saved, failed: r.errors.length, errors: r.errors }, r.errors.length && !r.saved ? 400 : 200);
    }
    if (p.mode === "hourly") {
      const r = await receivePosSyncHourly(storeId, p.list);
      return posJson({ ok: r.saved > 0 || !r.errors.length, mode: p.mode, store: storeId, via, ...r }, r.errors.length && !r.saved ? 400 : 200);
    }
    const r = await receivePosSyncMenu(storeId, p.list, p.dates);
    return posJson({ ok: r.saved > 0 || !r.errors.length, mode: p.mode, store: storeId, via, ...r }, r.errors.length && !r.saved ? 400 : 200);
  } catch (e) {
    return posJson({ ok: false, mode: p.mode, error: (e as { message?: string })?.message ?? "저장하지 못했습니다." }, 400);
  }
}
