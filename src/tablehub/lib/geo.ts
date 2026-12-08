// 거리 계산과 출근 QR 토큰(HMAC, 30초 창).
import { createHmac, timingSafeEqual } from "crypto";

export { distanceM } from "./distance";

export const QR_WINDOW_SEC = 30;
const slotOf = (nowMs: number) => Math.floor(nowMs / 1000 / QR_WINDOW_SEC);
const sign = (secret: string, storeId: string, slot: number) => createHmac("sha256", secret).update(`${storeId}:${slot}`).digest("hex").slice(0, 20);

export function makeQrToken(secret: string, storeId: string, nowMs = Date.now()): string {
  const slot = slotOf(nowMs);
  return `${storeId}.${slot}.${sign(secret, storeId, slot)}`;
}

/** 현재 창과 직전 창만 인정한다(최대 60초). 다른 매장 토큰·만료 토큰은 거부. */
export function verifyQrToken(secret: string, storeId: string, token: string, nowMs = Date.now()): boolean {
  const [sid, slotStr, sig] = String(token || "").split(".");
  if (sid !== storeId || !slotStr || !sig) return false;
  const slot = Number(slotStr);
  const cur = slotOf(nowMs);
  if (!Number.isInteger(slot) || slot > cur || slot < cur - 1) return false;
  const want = Buffer.from(sign(secret, storeId, slot));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}
